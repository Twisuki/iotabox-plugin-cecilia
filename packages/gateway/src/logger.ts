import { appendFileSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import process from "node:process"

export type GatewayLogLevel = "debug" | "info" | "warn" | "error"

const LEVEL_WEIGHT: Record<GatewayLogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
}

const SENSITIVE_KEY = /token|secret|password|authorization|cookie|session/i

export interface GatewayLogger {
  debug: (scope: string, message: string, meta?: unknown) => void
  info: (scope: string, message: string, meta?: unknown) => void
  warn: (scope: string, message: string, meta?: unknown) => void
  error: (scope: string, message: string, meta?: unknown) => void
  addSecret: (secret: string | undefined) => void
}

function stringifyMeta(meta: unknown): string {
  if (meta === undefined)
    return ""
  try {
    const text = JSON.stringify(meta, (key, value) => {
      if (key !== "" && SENSITIVE_KEY.test(key))
        return "[redacted]"
      return value
    })
    return text === undefined
      ? ""
      : ` ${text}`
  }
  catch {
    return " [unserializable]"
  }
}

export function createLogger(logsDir: string, level: GatewayLogLevel = "info"): GatewayLogger {
  mkdirSync(logsDir, { recursive: true })
  const logFile = join(logsDir, "gateway.log")
  const secrets = new Set<string>()
  const threshold = LEVEL_WEIGHT[level]

  const sanitize = (text: string): string => {
    let result = text
    for (const secret of secrets) {
      if (secret.length >= 4)
        result = result.split(secret).join("***")
    }
    return result
  }

  const write = (levelName: GatewayLogLevel, scope: string, message: string, meta?: unknown): void => {
    if (LEVEL_WEIGHT[levelName] < threshold)
      return
    const line = sanitize(`${new Date().toISOString()} [${levelName.toUpperCase()}] [${scope}] ${message}${stringifyMeta(meta)}\n`)
    try {
      appendFileSync(logFile, line, "utf8")
    }
    catch {
      // Logging must never crash the gateway.
    }
    if (LEVEL_WEIGHT[levelName] >= LEVEL_WEIGHT.warn)
      process.stderr.write(line)
  }

  return {
    debug: (scope, message, meta) => write("debug", scope, message, meta),
    info: (scope, message, meta) => write("info", scope, message, meta),
    warn: (scope, message, meta) => write("warn", scope, message, meta),
    error: (scope, message, meta) => write("error", scope, message, meta),
    addSecret: (secret) => {
      if (secret !== undefined && secret.length >= 4)
        secrets.add(secret)
    },
  }
}
