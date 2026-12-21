import type { ServerResponse } from "node:http"
import { Buffer } from "node:buffer"
import { errorMessage, GatewayRpcError, toGatewayError } from "../errors"

export function respondJson(response: ServerResponse, status: number, body: unknown): void {
  const payload = Buffer.from(JSON.stringify(body), "utf8")
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": String(payload.byteLength),
    "cache-control": "no-store",
  })
  response.end(payload)
}

export function respondError(response: ServerResponse, error: unknown): void {
  if (response.headersSent) {
    response.destroy()
    return
  }
  const gatewayError = toGatewayError(error)
  const status = statusOfCode(gatewayError.code)
  respondJson(response, status, { error: gatewayError })
}

export function statusOfCode(code: string): number {
  if (code === "EINVAL" || code === "BAD_REQUEST")
    return 400
  if (code === "UNAUTHORIZED")
    return 401
  if (code === "EPERM")
    return 403
  if (code === "ENOENT" || code === "NOT_FOUND")
    return 404
  if (code === "ETIMEDOUT")
    return 504
  return 502
}

export function requireQuery(url: URL, key: string): string {
  const value = url.searchParams.get(key)
  if (value === null || value.trim() === "")
    throw new GatewayRpcError("EINVAL", `missing query parameter: ${key}`)
  return value
}

export function parsePositiveInt(raw: string, label: string): number {
  if (!/^\d+$/.test(raw))
    throw new GatewayRpcError("EINVAL", `invalid ${label}: ${raw}`)
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value <= 0)
    throw new GatewayRpcError("EINVAL", `invalid ${label}: ${raw}`)
  return value
}

export function parseBoolean(raw: string | null, fallback = false): boolean {
  if (raw === null || raw === "")
    return fallback
  if (raw === "true" || raw === "1")
    return true
  if (raw === "false" || raw === "0")
    return false
  throw new GatewayRpcError("EINVAL", `invalid boolean: ${raw}`)
}

export function normalizeCoreError(error: unknown): GatewayRpcError {
  if (error instanceof GatewayRpcError)
    return error
  const shape = error as { message?: unknown, data?: { code?: unknown } } | null | undefined
  const code = typeof shape?.data?.code === "string"
    ? shape.data.code
    : "EUNAVAILABLE"
  const message = typeof shape?.message === "string"
    ? shape.message
    : errorMessage(error)
  return new GatewayRpcError(code, message, error)
}
