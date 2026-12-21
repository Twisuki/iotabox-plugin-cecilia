import type { IncomingMessage, Server, ServerResponse } from "node:http"
import type { Duplex } from "node:stream"
import type { GatewayLogger } from "../logger"
import type { GatewayWsHub } from "./ws"
import { Buffer } from "node:buffer"
import { createHash, timingSafeEqual } from "node:crypto"
import { createServer } from "node:http"

export interface GatewayHttpOptions {
  token: string
  version: string
  logger: GatewayLogger
  hub: GatewayWsHub
}

function requestPath(rawUrl: string | undefined): string {
  try {
    return new URL(rawUrl ?? "/", "http://127.0.0.1").pathname
  }
  catch {
    return "/"
  }
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  const payload = Buffer.from(JSON.stringify(body), "utf8")
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": String(payload.byteLength),
    "cache-control": "no-store",
  })
  response.end(payload)
}

function rejectUpgrade(socket: Duplex, status: number, reason: string): void {
  if (!socket.destroyed) {
    socket.write(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
    socket.destroy()
  }
}

export function createGatewayHttpServer(options: GatewayHttpOptions): Server {
  const expectedDigest = createHash("sha256").update(options.token, "utf8").digest()
  const authorize = (header: string | undefined): boolean => {
    if (typeof header !== "string" || !header.startsWith("Bearer "))
      return false
    const token = header.slice("Bearer ".length).trim()
    if (token === "")
      return false
    const digest = createHash("sha256").update(token, "utf8").digest()
    return timingSafeEqual(digest, expectedDigest)
  }

  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    if (!authorize(request.headers.authorization)) {
      sendJson(response, 401, { error: "Unauthorized" })
      return
    }
    const path = requestPath(request.url)
    if (request.method === "GET" && path === "/health") {
      sendJson(response, 200, { ok: true, version: options.version, mode: "gateway" })
      return
    }
    sendJson(response, 404, { error: "Not Found" })
  })

  server.on("upgrade", (request, socket, head) => {
    const path = requestPath(request.url)
    if (path !== "/ws") {
      rejectUpgrade(socket, 404, "Not Found")
      return
    }
    if (!authorize(request.headers.authorization)) {
      rejectUpgrade(socket, 401, "Unauthorized")
      return
    }
    options.hub.handleUpgrade(request, socket, head)
  })

  return server
}
