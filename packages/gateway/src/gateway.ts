import type { GatewayReadyInfo } from "@iotabox-plugin-cecilia/shared"
import type { Server } from "node:http"
import type { AddressInfo } from "node:net"
import type { ControlStateSnapshot } from "./cecilia/control"
import type { GatewayConfig } from "./config"
import type { GatewayLogger } from "./logger"
import { h2ControlStatePath } from "./cecilia/control"
import { CeciliaConnection } from "./connection"
import { MediaService } from "./media/service"
import { removeReadyRecord, writeReadyRecord } from "./ready"
import { EventBus } from "./server/events"
import { createGatewayHttpServer } from "./server/http"
import { createRequestDispatcher } from "./server/rpc"
import { GatewayWsHub } from "./server/ws"

export class Gateway {
  readonly config: GatewayConfig
  private readonly logger: GatewayLogger
  private readonly bus: EventBus
  private readonly connection: CeciliaConnection
  private readonly hub: GatewayWsHub
  private readonly httpServer: Server
  private readyInfo: GatewayReadyInfo | null = null
  private readonly startedAt = Date.now()

  constructor(config: GatewayConfig, logger: GatewayLogger) {
    this.config = config
    this.logger = logger
    this.bus = new EventBus()
    this.connection = new CeciliaConnection(config, logger, (channel, frame) => {
      this.bus.emit(channel, frame)
    })
    this.hub = new GatewayWsHub({
      logger,
      handleRequest: createRequestDispatcher({
        connection: this.connection,
        logger,
        clientCount: () => this.hub.clientCount,
      }),
      onClientConnected: (send) => {
        void this.connection.controlCall(h2ControlStatePath)
          .then((state) => {
            send("control", { kind: "snapshot", ...(state as ControlStateSnapshot) })
          })
          .catch(() => undefined)
      },
    })
    const media = new MediaService({
      dataDir: config.dataDir,
      connection: this.connection,
      logger,
      emit: (channel, frame) => {
        this.bus.emit(channel, frame)
      },
    })
    this.httpServer = createGatewayHttpServer({
      token: config.token,
      version: config.appVersion,
      logger,
      hub: this.hub,
      media,
    })
    this.bus.subscribe((channel, frame) => {
      if (channel === "gateway" && this.readyInfo !== null)
        this.updateReadyRecord(frame)
      this.hub.broadcast(channel, frame)
    })
  }

  async start(): Promise<GatewayReadyInfo> {
    await new Promise<void>((resolve, reject) => {
      this.httpServer.once("error", reject)
      this.httpServer.listen(this.config.port, this.config.host, () => {
        this.httpServer.off("error", reject)
        resolve()
      })
    })

    const address = this.httpServer.address() as AddressInfo
    const host = address.address.includes(":")
      ? `[${address.address}]`
      : address.address
    const url = `http://${host}:${address.port}`
    const ready: GatewayReadyInfo = {
      url,
      ws: `ws://${host}:${address.port}/ws`,
      mode: this.config.mode,
    }
    this.readyInfo = ready
    writeReadyRecord(this.config, ready, this.connection.snapshot(), this.startedAt)
    this.logger.info("gateway", `listening on ${url} mode=${this.config.mode}`)
    this.connection.start()
    return ready
  }

  async stop(): Promise<void> {
    this.logger.info("gateway", "stopping")
    try {
      await this.connection.stop()
      this.hub.close()
      await new Promise<void>((resolve) => {
        this.httpServer.close(() => resolve())
      })
    }
    finally {
      removeReadyRecord(this.config.dataDir)
    }
  }

  private updateReadyRecord(frame: unknown): void {
    if (this.readyInfo === null)
      return
    const status = (frame as { kind?: unknown, status?: unknown }).kind === "status"
      ? (frame as { status?: import("./connection").GatewayStatusPayload }).status
      : undefined
    if (status !== undefined)
      writeReadyRecord(this.config, this.readyInfo, status, this.startedAt)
  }
}
