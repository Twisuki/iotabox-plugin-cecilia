import process from "node:process"
import { GATEWAY_READY_PREFIX } from "@iotabox-plugin-cecilia/shared"
import { parseConfig } from "./config"
import { Gateway } from "./gateway"
import { createLogger } from "./logger"

async function run(): Promise<void> {
  const config = parseConfig(process.argv.slice(2))
  const logger = createLogger(config.logsDir, config.logLevel)
  const gateway = new Gateway(config, logger)
  let stopping = false

  const shutdown = async (reason: string): Promise<void> => {
    if (stopping)
      return
    stopping = true
    logger.info("main", `shutdown requested: ${reason}`)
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
