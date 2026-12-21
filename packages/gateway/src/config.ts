import type { GatewayLogLevel } from "./logger"
import { join, resolve } from "node:path"
import process from "node:process"

export type GatewayMode = "managed" | "attach"

export interface GatewayConfig {
  host: string
  port: number
  token: string
  dataDir: string
  logsDir: string
  mode: GatewayMode
  ceciliaEntry: string | null
  ceciliaUrl: string | null
  ceciliaToken: string | null
  appVersion: string
  logLevel: GatewayLogLevel
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"])
const LOG_LEVELS = new Set<GatewayLogLevel>(["debug", "info", "warn", "error"])

function parseArgs(argv: string[]): Map<string, string> {
  const values = new Map<string, string>()
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index]
    if (item === undefined || !item.startsWith("--"))
      continue
    const eq = item.indexOf("=")
    if (eq > 0) {
      values.set(item.slice(2, eq), item.slice(eq + 1))
      continue
    }
    const next = argv[index + 1]
    if (next !== undefined && !next.startsWith("--")) {
      values.set(item.slice(2), next)
      index += 1
    }
  }
  return values
}

function parsePort(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "")
    return 0
  if (!/^\d+$/.test(raw.trim()))
    throw new Error(`invalid port: ${raw}`)
  const port = Number(raw.trim())
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new Error(`port out of range: ${raw}`)
  return port
}

function pick(args: Map<string, string>, key: string, envKey: string): string | undefined {
  const fromArg = args.get(key)?.trim()
  if (fromArg)
    return fromArg
  const fromEnv = process.env[envKey]?.trim()
  return fromEnv || undefined
}

function parseMode(): GatewayMode | undefined {
  const raw = process.env.GATEWAY_MODE?.trim()
  if (!raw)
    return undefined
  if (raw !== "managed" && raw !== "attach")
    throw new Error(`invalid mode: ${raw}`)
  return raw
}

export function parseConfig(argv: string[]): GatewayConfig {
  const args = parseArgs(argv)

  const host = pick(args, "host", "GATEWAY_HOST") ?? "127.0.0.1"
  if (!LOOPBACK_HOSTS.has(host.toLowerCase()))
    throw new Error(`gateway only binds loopback hosts, got: ${host}`)

  const port = parsePort(pick(args, "port", "GATEWAY_PORT"))

  const token = pick(args, "token", "GATEWAY_TOKEN")
  if (!token || token.length < 8)
    throw new Error("a gateway token of at least 8 characters is required")

  const dataDir = resolve(pick(args, "data-dir", "GATEWAY_DATA_DIR") ?? join(process.cwd(), "data"))
  const logsDir = resolve(pick(args, "logs-dir", "GATEWAY_LOGS_DIR") ?? join(dataDir, "logs"))

  const ceciliaEntry = pick(args, "cecilia-entry", "CECILIA_SERVER_ENTRY")
  const ceciliaUrl = pick(args, "cecilia-url", "GATEWAY_CECILIA_URL")
  const ceciliaToken = pick(args, "cecilia-token", "GATEWAY_CECILIA_TOKEN")

  const mode: GatewayMode = parseMode() ?? (ceciliaEntry ? "managed" : "attach")
  if (mode === "managed" && !ceciliaEntry)
    throw new Error("managed mode requires --cecilia-entry or CECILIA_SERVER_ENTRY")
  if (mode === "attach") {
    if (!ceciliaUrl)
      throw new Error("attach mode requires --cecilia-url or GATEWAY_CECILIA_URL")
    let parsed: URL
    try {
      parsed = new URL(ceciliaUrl)
    }
    catch {
      throw new Error(`invalid cecilia url: ${ceciliaUrl}`)
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
      throw new Error(`unsupported cecilia url scheme: ${parsed.protocol}`)
  }

  const logLevelRaw = pick(args, "log-level", "GATEWAY_LOG_LEVEL") ?? "info"
  if (!LOG_LEVELS.has(logLevelRaw as GatewayLogLevel))
    throw new Error(`invalid log level: ${logLevelRaw}`)

  return {
    host,
    port,
    token,
    dataDir,
    logsDir,
    mode,
    ceciliaEntry: ceciliaEntry ?? null,
    ceciliaUrl: ceciliaUrl ?? null,
    ceciliaToken: ceciliaToken ?? null,
    appVersion: "0.0.0",
    logLevel: logLevelRaw as GatewayLogLevel,
  }
}
