import type { GatewayReadyInfo } from "@iotabox-plugin-cecilia/shared"
import type { GatewayConfig } from "./config"
import { mkdirSync, unlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import process from "node:process"
import { GATEWAY_READY_PREFIX } from "@iotabox-plugin-cecilia/shared"
import { parseConfig } from "./config"
import { Gateway } from "./gateway"
import { createLogger } from "./logger"

function writeReadyFile(config: GatewayConfig, ready: GatewayReadyInfo): string {
  mkdirSync(config.dataDir, { recursive: true })
  const path = join(config.dataDir, "gateway.json")
  const record = {
    url: ready.url,
    ws: ready.ws,
    mode: ready.mode,
    pid: process.pid,
    startedAt: Date.now(),
  }
  writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`, { encoding: "utf8", mode: 0o600 })
  return path
}

function removeReadyFile(path: string | null): void {
  if (path === null)
    return
  try {
    unlinkSync(path)
  }
  catch {
    // The file may already be gone.
  }
}

async function run(): Promise<void> {
  const config = parseConfig(process.argv.slice(2))
  const logger = createLogger(config.logsDir, config.logLevel)
  const gateway = new Gateway(config, logger)
  let readyPath: string | null = null
  let stopping = false

  const shutdown = async (reason: string): Promise<void> => {
    if (stopping)
      return
    stopping = true
    logger.info("main", `shutdown requested: ${reason}`)
    removeReadyFile(readyPath)
    await gateway.stop().catch((error: unknown) => {
      logger.warn("main", "gateway stop failed", error instanceof Error
        ? error.message
        : String(error))
    })
    process.exit(0)
  }

  process.on("SIGINT", () => {
    void shutdown("SIGINT")
  })
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM")
  })

  const ready = await gateway.start()
  readyPath = writeReadyFile(config, ready)
  process.stdout.write(`${GATEWAY_READY_PREFIX}${JSON.stringify(ready)}\n`)
  logger.info("main", `gateway ready pid=${process.pid}`)
}

void run().catch((error: unknown) => {
  const message = error instanceof Error
    ? error.stack ?? error.message
    : String(error)
  process.stderr.write(`${message}\n`)
  process.exit(1)
})
