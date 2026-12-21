import type { ControlResponse, ControlStateSnapshot, ControlStreamFrame } from "./control"
import type { H2ClientLogger } from "./h2-client"
import type { H2CallResponse, H2HealthResponse } from "./h2-protocol"
import {
  ControlFrameDecoder,
  h2ControlEventsPath,
  h2ControlStatePath,
} from "./control"
import { Http2CoreClient } from "./h2-client"

export interface CeciliaClientOptions {
  url: string
  token?: string
  appVersion?: string
  rejectUnauthorized?: boolean
  logger?: H2ClientLogger
}

export interface CeciliaSubscriptionHandlers {
  onData: (data: unknown) => void
  onError: (error: unknown) => void
  onReset?: () => void
  onStopped?: () => void
}

export class CeciliaClient {
  private readonly client: Http2CoreClient
  private readonly appVersion: string | undefined

  constructor(options: CeciliaClientOptions) {
    this.appVersion = options.appVersion
    this.client = new Http2CoreClient({
      url: options.url,
      token: options.token,
      appVersion: options.appVersion,
      rejectUnauthorized: options.rejectUnauthorized,
      logger: options.logger,
    })
  }

  start(): void {
    this.client.start()
  }

  dispose(): void {
    this.client.dispose()
  }

  onStateChange(listener: (state: string, error?: string) => void): () => void {
    return this.client.onStateChange(listener)
  }

  health(): Promise<H2HealthResponse> {
    return this.client.health()
  }

  async state(): Promise<ControlStateSnapshot> {
    const response = await this.client.requestCbor<ControlResponse<ControlStateSnapshot>>("GET", h2ControlStatePath)
    if (!response.ok)
      throw new Error(`${response.code}: ${response.message}`)
    return response.data
  }

  call(type: "query" | "mutation", path: string, input?: unknown): Promise<H2CallResponse> {
    return this.client.call(type, path, input)
  }

  requestControl<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    return this.client.requestCbor<T>(method, path, body)
  }

  subscribe(path: string, input: unknown, handlers: CeciliaSubscriptionHandlers): () => void {
    return this.client.subscribe(path, input, {
      onData: handlers.onData,
      onError: handlers.onError,
      onReset: handlers.onReset,
      onStopped: handlers.onStopped,
    })
  }

  watchControlEvents(onFrame: (frame: ControlStreamFrame) => void): () => void {
    const decoder = new ControlFrameDecoder()
    return this.client.openRawStream(h2ControlEventsPath, {
      onChunk: (chunk) => {
        for (const frame of decoder.push(chunk))
          onFrame(frame)
      },
    })
  }
}

export { ControlFrameDecoder } from "./control"
export type { ControlResponse, ControlStateSnapshot, ControlStreamFrame } from "./control"
export { h2ProtocolVersion } from "./h2-protocol"
export type { H2CallResponse, H2HealthResponse, H2ResumeCursor } from "./h2-protocol"
