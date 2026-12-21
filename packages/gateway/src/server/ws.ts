import type { GatewayEventChannel, GatewayMessage, GatewayRequest, GatewayResponse } from "@iotabox-plugin-cecilia/shared"
import type { IncomingMessage } from "node:http"
import type { Duplex } from "node:stream"
import type { RawData } from "ws"
import type { GatewayLogger } from "../logger"
import { Buffer } from "node:buffer"
import { decodeBytes, encodeBytes, isGatewayRequest } from "@iotabox-plugin-cecilia/shared"
import { WebSocket, WebSocketServer } from "ws"
import { toGatewayError } from "../errors"

const MAX_PAYLOAD_BYTES = 64 * 1024 * 1024
const HEARTBEAT_MS = 25_000

export type GatewayRequestHandler = (request: GatewayRequest) => Promise<GatewayResponse>

export type ClientEventSender = (channel: GatewayEventChannel, frame: unknown) => void

export interface GatewayWsHubOptions {
  logger: GatewayLogger
  handleRequest: GatewayRequestHandler
  onClientConnected?: (send: ClientEventSender) => void
}

function rawDataToString(data: RawData): string {
  if (typeof data === "string")
    return data
  if (Buffer.isBuffer(data))
    return data.toString("utf8")
  if (Array.isArray(data))
    return Buffer.concat(data).toString("utf8")
  return Buffer.from(data).toString("utf8")
}

export class GatewayWsHub {
  private readonly options: GatewayWsHubOptions
  private readonly server: WebSocketServer
  private readonly clients = new Set<WebSocket>()
  private readonly alive = new Map<WebSocket, boolean>()
  private readonly heartbeatTimer: NodeJS.Timeout

  constructor(options: GatewayWsHubOptions) {
    this.options = options
    this.server = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD_BYTES })
    this.server.on("connection", socket => this.handleConnection(socket))
    this.heartbeatTimer = setInterval(() => this.heartbeat(), HEARTBEAT_MS)
    this.heartbeatTimer.unref()
  }

  get clientCount(): number {
    return this.clients.size
  }

  handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): void {
    this.server.handleUpgrade(request, socket, head, (client) => {
      this.server.emit("connection", client, request)
    })
  }

  broadcast(channel: GatewayEventChannel, frame: unknown): void {
    const text = JSON.stringify(encodeBytes({ event: channel, frame }))
    for (const socket of this.clients) {
      if (socket.readyState === WebSocket.OPEN)
        socket.send(text)
    }
  }

  close(): void {
    clearInterval(this.heartbeatTimer)
    for (const socket of this.clients)
      socket.terminate()
    this.clients.clear()
    this.alive.clear()
    this.server.close()
  }

  private handleConnection(socket: WebSocket): void {
    this.clients.add(socket)
    this.alive.set(socket, true)
    socket.on("pong", () => this.alive.set(socket, true))
    socket.on("message", (data, isBinary) => {
      void this.handleMessage(socket, data, isBinary)
    })
    socket.on("close", () => {
      this.clients.delete(socket)
      this.alive.delete(socket)
    })
    socket.on("error", (error) => {
      this.options.logger.warn("ws", "socket error", error instanceof Error
        ? error.message
        : String(error))
    })
    this.options.onClientConnected?.((channel, frame) => {
      this.send(socket, { event: channel, frame })
    })
  }

  private async handleMessage(socket: WebSocket, data: RawData, isBinary: boolean): Promise<void> {
    if (isBinary) {
      this.send(socket, {
        id: 0,
        ok: false,
        error: { code: "EINVAL", message: "binary frames are not supported" },
      })
      return
    }

    let parsed: unknown
    try {
      parsed = decodeBytes(JSON.parse(rawDataToString(data)))
    }
    catch {
      this.send(socket, {
        id: 0,
        ok: false,
        error: { code: "EINVAL", message: "invalid JSON message" },
      })
      return
    }

    if (!isGatewayRequest(parsed)) {
      this.send(socket, {
        id: 0,
        ok: false,
        error: { code: "EINVAL", message: "invalid request envelope" },
      })
      return
    }

    try {
      this.send(socket, await this.options.handleRequest(parsed))
    }
    catch (error) {
      this.send(socket, {
        id: parsed.id,
        ok: false,
        error: toGatewayError(error),
      })
    }
  }

  private send(socket: WebSocket, message: GatewayMessage): void {
    if (socket.readyState !== WebSocket.OPEN)
      return
    socket.send(JSON.stringify(encodeBytes(message)))
  }

  private heartbeat(): void {
    for (const socket of this.clients) {
      if (this.alive.get(socket) === false) {
        socket.terminate()
        this.clients.delete(socket)
        this.alive.delete(socket)
        continue
      }
      this.alive.set(socket, false)
      if (socket.readyState === WebSocket.OPEN)
        socket.ping()
    }
  }
}
