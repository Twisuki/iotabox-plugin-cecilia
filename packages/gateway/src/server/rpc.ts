import type { GatewayRequest, GatewayResponse } from "@iotabox-plugin-cecilia/shared"
import type { CeciliaConnection } from "../connection"
import type { GatewayLogger } from "../logger"
import { GatewayRpcError, toGatewayError } from "../errors"
import { withTimeout } from "../timeout"

const REQUEST_TIMEOUT_MS = 60_000

export interface RequestDispatcherOptions {
  connection: CeciliaConnection
  logger: GatewayLogger
  clientCount: () => number
}

export function createRequestDispatcher(options: RequestDispatcherOptions): (request: GatewayRequest) => Promise<GatewayResponse> {
  return async (request) => {
    try {
      const data = await withTimeout(
        dispatch(request, options),
        REQUEST_TIMEOUT_MS,
        `request ${request.path} timed out`,
      )
      return { id: request.id, ok: true, data }
    }
    catch (error) {
      options.logger.warn("rpc", `request failed: ${request.target}/${request.path}`, error instanceof Error
        ? error.message
        : String(error))
      return {
        id: request.id,
        ok: false,
        error: toGatewayError(error),
      }
    }
  }
}

async function dispatch(request: GatewayRequest, options: RequestDispatcherOptions): Promise<unknown> {
  if (!Number.isInteger(request.id))
    throw new GatewayRpcError("EINVAL", "request id must be an integer")

  switch (request.target) {
    case "gateway":
      return gatewayCall(request, options)
    case "control":
      return options.connection.controlCall(request.path, request.input)
    case "core": {
      if (request.type !== "query" && request.type !== "mutation")
        throw new GatewayRpcError("EINVAL", "core requests require type query or mutation")
      return options.connection.coreCall(request.type, request.path, request.input)
    }
    default:
      throw new GatewayRpcError("EINVAL", "unknown request target")
  }
}

async function gatewayCall(request: GatewayRequest, options: RequestDispatcherOptions): Promise<unknown> {
  if (request.path === "gateway.status") {
    const status = await options.connection.status()
    return {
      ...status,
      clients: options.clientCount(),
    }
  }
  throw new GatewayRpcError("ENOENT", `unknown gateway method: ${request.path}`)
}
