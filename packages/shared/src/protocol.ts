export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }

export type GatewayTarget = "gateway" | "control" | "core"

export type GatewayEventChannel = "control" | "updates" | "gateway" | "upload"

export interface GatewayRequest {
  id: number
  target: GatewayTarget
  type?: "query" | "mutation"
  path: string
  input?: unknown
}

export interface GatewayError {
  code: string
  message: string
  data?: unknown
}

export type GatewayResponse
  = | { id: number, ok: true, data: unknown }
    | { id: number, ok: false, error: GatewayError }

export interface GatewayEvent {
  event: GatewayEventChannel
  frame: unknown
}

export type GatewayMessage = GatewayRequest | GatewayResponse | GatewayEvent

export interface GatewayReadyInfo {
  url: string
  ws: string
  mode: "managed" | "attach"
}

export const GATEWAY_READY_PREFIX = "IOTABOX_GATEWAY_READY "

export function isGatewayRequest(value: unknown): value is GatewayRequest {
  if (typeof value !== "object" || value === null)
    return false
  const record = value as Record<string, unknown>
  return typeof record.id === "number"
    && (record.target === "gateway" || record.target === "control" || record.target === "core")
    && typeof record.path === "string"
}
