import type { GatewayEventChannel, GatewayRequest } from "@iotabox-plugin-cecilia/shared"
import type { Context, WsCloseInfo } from "@iotabox/types"
import type { AddAccountInput, ChatMessage, ControlStateSnapshot, Conversation, GatewaySession, GatewayStatusPayload, MessagePage, OutgoingContentSegment, Peer, SettingsInput, SettingsView } from "./types"
import { decodeBytes, encodeBytes } from "@iotabox-plugin-cecilia/shared"

const CALL_TIMEOUT_MS = 30_000

export class GatewayError extends Error {
  readonly code: string
  readonly data: unknown

  constructor(code: string, message: string, data?: unknown) {
    super(message)
    this.name = "GatewayError"
    this.code = code
    this.data = data
  }
}

export type GatewayEventSink = (channel: GatewayEventChannel, frame: unknown) => void

interface PendingCall {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export interface ConnectGatewayOptions {
  onEvent: GatewayEventSink
  onClose?: (info: WsCloseInfo) => void
}

export class GatewayClient {
  private readonly connection: Awaited<ReturnType<Context["net"]["ws"]["connect"]>>
  private readonly handlers: ConnectGatewayOptions
  private readonly pending = new Map<number, PendingCall>()
  private nextId = 1
  private closed = false

  constructor(connection: Awaited<ReturnType<Context["net"]["ws"]["connect"]>>, handlers: ConnectGatewayOptions) {
    this.connection = connection
    this.handlers = handlers
  }

  close(): void {
    if (this.closed)
      return
    this.closed = true
    for (const [id, call] of this.pending) {
      clearTimeout(call.timer)
      call.reject(new GatewayError("EUNAVAILABLE", "gateway connection closed"))
      this.pending.delete(id)
    }
    void this.connection.close(1000, "bye").catch(() => undefined)
  }

  status(): Promise<GatewayStatusPayload> {
    return this.call({ target: "gateway", path: "gateway.status" })
  }

  controlState(): Promise<ControlStateSnapshot> {
    return this.call({ target: "control", path: "/api/control/state" })
  }

  addAccount(input: AddAccountInput): Promise<unknown> {
    return this.call({ target: "control", path: "/api/control/accounts/add", input })
  }

  switchAccount(id: string): Promise<unknown> {
    return this.call({
      target: "control",
      path: "/api/control/accounts/switch",
      input: { id },
    })
  }

  removeAccount(id: string): Promise<unknown> {
    return this.call({
      target: "control",
      path: "/api/control/accounts/remove",
      input: { id },
    })
  }

  coreQuery<T>(path: string, input?: unknown): Promise<T> {
    return this.call<T>({
      target: "core",
      type: "query",
      path,
      input,
    })
  }

  coreMutation<T>(path: string, input?: unknown): Promise<T> {
    return this.call<T>({
      target: "core",
      type: "mutation",
      path,
      input,
    })
  }

  conversations(): Promise<Conversation[]> {
    return this.coreQuery<Conversation[]>("conversations.list")
  }

  markRead(peer: Peer): Promise<void> {
    return this.coreMutation<void>("conversations.markRead", { peer })
  }

  history(peer: Peer, cursor?: number | null): Promise<MessagePage> {
    return this.coreQuery<MessagePage>("messages.history", {
      peer,
      ...(cursor != null
        ? { cursor }
        : {}),
    })
  }

  send(peer: Peer, content: OutgoingContentSegment[], reply?: number | null): Promise<ChatMessage> {
    return this.coreMutation<ChatMessage>("messages.send", {
      peer,
      content,
      ...(reply != null
        ? { reply }
        : {}),
    })
  }

  settings(): Promise<SettingsView> {
    return this.coreQuery<SettingsView>("settings.get")
  }

  updateSettings(input: SettingsInput): Promise<SettingsView> {
    return this.coreMutation<SettingsView>("settings.update", input)
  }

  call<T = unknown>(request: Omit<GatewayRequest, "id">, timeoutMs = CALL_TIMEOUT_MS): Promise<T> {
    if (this.closed)
      return Promise.reject(new GatewayError("EUNAVAILABLE", "gateway connection closed"))
    const id = this.nextId
    this.nextId += 1
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new GatewayError("ETIMEDOUT", `gateway request timed out: ${request.path}`))
      }, timeoutMs)
      this.pending.set(id, {
        resolve: value => resolve(value as T),
        reject,
        timer,
      })
      const payload = JSON.stringify(encodeBytes({ id, ...request }))
      void this.connection.send(payload).catch((error: unknown) => {
        const call = this.pending.get(id)
        if (call === undefined)
          return
        clearTimeout(call.timer)
        this.pending.delete(id)
        call.reject(new GatewayError("EUNAVAILABLE", error instanceof Error
          ? error.message
          : String(error)))
      })
    })
  }

  handleText(text: string): void {
    let message: unknown
    try {
      message = decodeBytes(JSON.parse(text))
    }
    catch {
      return
    }
    if (typeof message !== "object" || message === null)
      return
    const record = message as Record<string, unknown>
    if (typeof record.event === "string") {
      this.handlers.onEvent(record.event as GatewayEventChannel, record.frame)
      return
    }
    if (typeof record.id !== "number")
      return
    const call = this.pending.get(record.id)
    if (call === undefined)
      return
    clearTimeout(call.timer)
    this.pending.delete(record.id)
    if (record.ok === true) {
      call.resolve(record.data)
      return
    }
    const error = (record.error ?? {}) as { code?: unknown, message?: unknown, data?: unknown }
    call.reject(new GatewayError(
      typeof error.code === "string"
        ? error.code
        : "INTERNAL_SERVER_ERROR",
      typeof error.message === "string"
        ? error.message
        : "gateway request failed",
      error.data,
    ))
  }

  handleClose(info: WsCloseInfo): void {
    this.closed = true
    for (const [id, call] of this.pending) {
      clearTimeout(call.timer)
      call.reject(new GatewayError("EUNAVAILABLE", `gateway closed: ${info.by}`))
      this.pending.delete(id)
    }
    this.handlers.onClose?.(info)
  }
}

export async function waitForGatewayReady(client: GatewayClient, timeoutMs = 20_000): Promise<GatewayStatusPayload> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const status = await client.status()
    const ready = status.mode === "managed"
      ? status.server.status === "running" && status.client.state === "connected"
      : status.client.state === "connected"
    if (ready)
      return status
    if (Date.now() >= deadline) {
      throw new GatewayError(
        "ETIMEDOUT",
        `gateway 未就绪 (server=${status.server.status}, client=${status.client.state ?? "none"})`,
      )
    }
    await new Promise<void>(resolve => setTimeout(resolve, 250))
  }
}

export async function connectGateway(ctx: Context, session: GatewaySession, options: ConnectGatewayOptions): Promise<GatewayClient> {
  const queued: string[] = []
  let client: GatewayClient | undefined
  const connection = await ctx.net.ws.connect(session.wsUrl, {
    headers: { authorization: `Bearer ${session.token}` },
    onMessage: (message) => {
      if (message.type !== "text")
        return
      if (client === undefined)
        queued.push(message.data)
      else
        client.handleText(message.data)
    },
    onClose: (info) => {
      client?.handleClose(info)
      if (client === undefined)
        options.onClose?.(info)
    },
  })
  client = new GatewayClient(connection, options)
  for (const text of queued.splice(0))
    client.handleText(text)
  return client
}
