import type { GatewayEventChannel } from "@iotabox-plugin-cecilia/shared"
import type { CeciliaSubscriptionHandlers } from "./cecilia/client"
import type { ControlResponse, ControlStateSnapshot } from "./cecilia/control"
import type { H2ClientLogger } from "./cecilia/h2-client"
import type { H2CallResponse, H2HealthResponse } from "./cecilia/h2-protocol"
import type { GatewayConfig, GatewayMode } from "./config"
import type { GatewayLogger } from "./logger"
import type { CeciliaServerSnapshot } from "./process"
import { CeciliaClient } from "./cecilia/client"
import {
  h2ControlAddAccountPath,
  h2ControlRemoveAccountPath,
  h2ControlStatePath,
  h2ControlSwitchAccountPath,
} from "./cecilia/control"
import { Http2TransportError } from "./cecilia/h2-client"
import { errorMessage, GatewayRpcError } from "./errors"
import { CeciliaServerSupervisor } from "./process"
import { withTimeout } from "./timeout"

export interface GatewayStatusPayload {
  version: string
  mode: GatewayMode
  dataDir: string
  server: CeciliaServerSnapshot
  client: {
    url: string | null
    state: string | null
    health: H2HealthResponse | null
    lastError: string | null
  }
}

export type ConnectionEventSink = (channel: GatewayEventChannel, frame: unknown) => void

const EMPTY_SERVER: CeciliaServerSnapshot = {
  status: "stopped",
  url: null,
  pid: null,
  restartAttempt: 0,
  lastError: null,
}

function unwrapControl<T>(response: ControlResponse<T>): T {
  if (!response.ok)
    throw new GatewayRpcError(response.code, response.message)
  return response.data
}

function mapTransportError(error: unknown): unknown {
  if (error instanceof Http2TransportError) {
    const code = error.code === "SERVICE_UNAVAILABLE"
      ? "EUNAVAILABLE"
      : error.code
    return new GatewayRpcError(code, error.message)
  }
  return error
}

export class CeciliaConnection {
  private readonly config: GatewayConfig
  private readonly logger: GatewayLogger
  private readonly emitEvent: ConnectionEventSink
  private supervisor: CeciliaServerSupervisor | undefined
  private client: CeciliaClient | undefined
  private clientUrl: string | null = null
  private clientState: string | null = null
  private clientError: string | null = null
  private health: H2HealthResponse | null = null
  private unsubscribeControl: (() => void) | undefined
  private unsubscribeUpdates: (() => void) | undefined
  private unsubscribeState: (() => void) | undefined
  private stopping = false

  constructor(config: GatewayConfig, logger: GatewayLogger, emitEvent: ConnectionEventSink) {
    this.config = config
    this.logger = logger
    this.emitEvent = emitEvent
  }

  start(): void {
    if (this.config.mode === "managed") {
      const entry = this.config.ceciliaEntry
      if (entry === null) {
        this.logger.error("connection", "managed mode started without cecilia entry")
        return
      }
      const supervisor = new CeciliaServerSupervisor({
        entry,
        dataDir: this.config.dataDir,
        logsDir: this.config.logsDir,
        logger: this.logger,
        onStateChange: snapshot => this.handleServerState(snapshot),
      })
      this.supervisor = supervisor
      supervisor.start()
      return
    }
    const url = this.config.ceciliaUrl
    if (url !== null)
      this.connectClient(url, this.config.ceciliaToken ?? undefined)
  }

  async stop(): Promise<void> {
    this.stopping = true
    this.disposeClient()
    if (this.supervisor !== undefined) {
      await this.supervisor.stop()
      this.supervisor = undefined
    }
  }

  async status(): Promise<GatewayStatusPayload> {
    if (this.client !== undefined && this.clientState === "connected") {
      try {
        this.health = await withTimeout(this.client.health(), 3_000, "cecilia health check timed out")
        this.clientError = null
      }
      catch (error) {
        this.health = null
        this.clientError = errorMessage(error)
      }
    }
    return this.snapshot()
  }

  snapshot(): GatewayStatusPayload {
    return {
      version: this.config.appVersion,
      mode: this.config.mode,
      dataDir: this.config.dataDir,
      server: this.supervisor?.snapshot ?? EMPTY_SERVER,
      client: {
        url: this.clientUrl,
        state: this.clientState,
        health: this.health,
        lastError: this.clientError,
      },
    }
  }

  async controlCall(path: string, input?: unknown): Promise<unknown> {
    const client = this.requireClient()
    try {
      if (path === h2ControlStatePath) {
        const response = await client.requestControl<ControlResponse<ControlStateSnapshot>>("GET", path)
        return unwrapControl(response)
      }
      if (
        path === h2ControlAddAccountPath
        || path === h2ControlSwitchAccountPath
        || path === h2ControlRemoveAccountPath
      ) {
        const response = await client.requestControl<ControlResponse<unknown>>("POST", path, input)
        return unwrapControl(response)
      }
      throw new GatewayRpcError("ENOENT", `unknown control path: ${path}`)
    }
    catch (error) {
      throw mapTransportError(error)
    }
  }

  subscribeCore(path: string, input: unknown, handlers: CeciliaSubscriptionHandlers): () => void {
    const client = this.requireClient()
    return client.subscribe(path, input, handlers)
  }

  async coreCall(type: "query" | "mutation", path: string, input?: unknown): Promise<unknown> {
    const client = this.requireClient()
    let response: H2CallResponse
    try {
      response = await client.call(type, path, input)
    }
    catch (error) {
      throw mapTransportError(error)
    }
    if (response.ok)
      return response.data
    const shape = response.error as { message?: unknown, data?: { code?: unknown } } | null | undefined
    const code = typeof shape?.data?.code === "string"
      ? shape.data.code
      : "INTERNAL_SERVER_ERROR"
    const message = typeof shape?.message === "string"
      ? shape.message
      : "操作失败"
    throw new GatewayRpcError(code, message, response.error)
  }

  private requireClient(): CeciliaClient {
    if (this.client === undefined)
      throw new GatewayRpcError("EUNAVAILABLE", "Cecilia 服务端未就绪")
    return this.client
  }

  private handleServerState(snapshot: CeciliaServerSnapshot): void {
    if (snapshot.status === "running" && snapshot.url !== null && this.supervisor !== undefined) {
      if (this.clientUrl !== snapshot.url)
        this.connectClient(snapshot.url, this.supervisor.token)
    }
    else {
      this.disposeClient()
    }
    this.emitStatus()
  }

  private connectClient(url: string, token: string | undefined): void {
    this.disposeClient()
    this.logger.addSecret(token)
    this.logger.info("connection", `connecting to Cecilia at ${url}`)
    const client = new CeciliaClient({
      url,
      token,
      appVersion: this.config.appVersion,
      logger: this.createH2Logger(),
    })
    this.client = client
    this.clientUrl = url
    this.clientState = "connecting"
    this.clientError = null
    this.health = null

    this.unsubscribeState = client.onStateChange((state, error) => {
      this.clientState = state
      if (error !== undefined)
        this.clientError = error
      if (state === "connected")
        void this.refreshHealth()
      this.emitStatus()
    })
    this.unsubscribeControl = client.watchControlEvents((frame) => {
      this.emitEvent("control", frame)
    })
    this.unsubscribeUpdates = client.subscribe("updates", undefined, {
      onData: update => this.emitEvent("updates", { kind: "data", update }),
      onReset: () => this.emitEvent("updates", { kind: "reset" }),
      onStopped: () => this.emitEvent("updates", { kind: "stopped" }),
      onError: (error) => {
        this.logger.warn("connection", "updates subscription error", error instanceof Error
          ? error.message
          : error)
        this.emitEvent("updates", { kind: "error", error })
      },
    })
    client.start()
    this.emitStatus()
  }

  private async refreshHealth(): Promise<void> {
    const client = this.client
    if (client === undefined)
      return
    try {
      const health = await withTimeout(client.health(), 3_000, "cecilia health check timed out")
      if (this.client !== client)
        return
      this.health = health
      this.clientError = null
    }
    catch (error) {
      if (this.client !== client)
        return
      this.health = null
      this.clientError = errorMessage(error)
    }
    this.emitStatus()
  }

  private disposeClient(): void {
    this.unsubscribeControl?.()
    this.unsubscribeControl = undefined
    this.unsubscribeUpdates?.()
    this.unsubscribeUpdates = undefined
    this.unsubscribeState?.()
    this.unsubscribeState = undefined
    const client = this.client
    this.client = undefined
    this.clientUrl = null
    this.clientState = null
    this.clientError = null
    this.health = null
    if (client !== undefined) {
      try {
        client.dispose()
      }
      catch (error) {
        this.logger.warn("connection", "dispose client failed", errorMessage(error))
      }
    }
  }

  private emitStatus(): void {
    if (this.stopping)
      return
    this.emitEvent("gateway", {
      kind: "status",
      status: this.snapshot(),
    })
  }

  private createH2Logger(): H2ClientLogger {
    return {
      info: message => this.logger.info("cecilia-h2", message),
      warn: (message, ...args) => {
        this.logger.warn("cecilia-h2", message, args.length > 0
          ? args.map(item => errorMessage(item))
          : undefined)
      },
    }
  }
}
