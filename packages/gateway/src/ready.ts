import type { GatewayReadyInfo } from "@iotabox-plugin-cecilia/shared"
import type { GatewayConfig } from "./config"
import type { GatewayStatusPayload } from "./connection"
import { mkdirSync, unlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import process from "node:process"

export interface GatewayReadyRecord {
  url: string
  ws: string
  mode: "managed" | "attach"
  pid: number
  startedAt: number
  cecilia: {
    url: string | null
    pid: number | null
    status: string
  }
}

export function gatewayRecordPath(dataDir: string): string {
  return join(dataDir, "gateway.json")
}

export function writeReadyRecord(
  config: GatewayConfig,
  ready: GatewayReadyInfo,
  status: GatewayStatusPayload,
  startedAt: number,
): void {
  mkdirSync(config.dataDir, { recursive: true })
  const record: GatewayReadyRecord = {
    url: ready.url,
    ws: ready.ws,
    mode: ready.mode,
    pid: process.pid,
    startedAt,
    cecilia: {
      url: status.server.url ?? status.client.url,
      pid: status.server.pid,
      status: config.mode === "managed"
        ? status.server.status
        : status.client.state ?? "disconnected",
    },
  }
  writeFileSync(gatewayRecordPath(config.dataDir), `${JSON.stringify(record, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  })
}

export function removeReadyRecord(dataDir: string): void {
  try {
    unlinkSync(gatewayRecordPath(dataDir))
  }
  catch {
    // The file may already be gone.
  }
}
