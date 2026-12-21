import type { GatewayError } from "@iotabox-plugin-cecilia/shared"

export class GatewayRpcError extends Error {
  readonly code: string
  readonly data: unknown

  constructor(code: string, message: string, data?: unknown) {
    super(message)
    this.name = "GatewayRpcError"
    this.code = code
    this.data = data
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : String(error)
}

export function toGatewayError(error: unknown): GatewayError {
  if (error instanceof GatewayRpcError) {
    return {
      code: error.code,
      message: error.message,
      ...(error.data !== undefined
        ? { data: error.data }
        : {}),
    }
  }
  if (error instanceof Error)
    return { code: "INTERNAL_SERVER_ERROR", message: error.message }
  return {
    code: "INTERNAL_SERVER_ERROR",
    message: String(error),
  }
}
