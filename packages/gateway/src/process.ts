import type { ChildProcess } from "node:child_process"
import type { GatewayLogger } from "./logger"
import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { join } from "node:path"
import process from "node:process"
import { createInterface } from "node:readline"

export type CeciliaSupervisorStatus = "starting" | "running" | "restarting" | "stopped" | "failed"

export interface CeciliaServerSnapshot {
  status: CeciliaSupervisorStatus
  url: string | null
  pid: number | null
  restartAttempt: number
  lastError: string | null
}

export interface CeciliaServerSupervisorOptions {
  entry: string
  dataDir: string
  logsDir: string
  logger: GatewayLogger
  onStateChange?: (snapshot: CeciliaServerSnapshot) => void
}

const READY_PREFIX = "CECILIA_SERVER_READY "
const START_TIMEOUT_MS = 15_000
const STOP_TIMEOUT_MS = 5_000
const RESTART_DELAYS_MS = [1_000, 5_000, 30_000]
const STDERR_TAIL_LIMIT = 20

export class CeciliaServerSupervisor {
  readonly token: string
  private readonly options: CeciliaServerSupervisorOptions
  private child: ChildProcess | undefined
  private stopping = false
  private restartAttempt = 0
  private restartTimer: NodeJS.Timeout | undefined
  private readyTimer: NodeJS.Timeout | undefined
  private spawnError: string | null = null
  private readonly stderrTail: string[] = []
  private current: CeciliaServerSnapshot = {
    status: "stopped",
    url: null,
    pid: null,
    restartAttempt: 0,
    lastError: null,
  }

  constructor(options: CeciliaServerSupervisorOptions) {
    this.options = options
    this.token = randomBytes(24).toString("hex")
    options.logger.addSecret(this.token)
  }

  get snapshot(): CeciliaServerSnapshot {
    return this.current
  }

  start(): void {
    if (this.child !== undefined || this.stopping)
      return
    this.spawnChild()
  }

  async stop(): Promise<void> {
    this.stopping = true
    if (this.restartTimer !== undefined) {
      clearTimeout(this.restartTimer)
      this.restartTimer = undefined
    }
    if (this.readyTimer !== undefined) {
      clearTimeout(this.readyTimer)
      this.readyTimer = undefined
    }
    const child = this.child
    if (child === undefined) {
      this.update({
        status: "stopped",
        url: null,
        pid: null,
        lastError: null,
      })
      return
    }
    await new Promise<void>((resolve) => {
      let settled = false
      let timer: NodeJS.Timeout | undefined
      const finish = (): void => {
        if (settled)
          return
        settled = true
        if (timer !== undefined)
          clearTimeout(timer)
        resolve()
      }
      timer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null)
          child.kill("SIGKILL")
        finish()
      }, STOP_TIMEOUT_MS)
      child.once("close", finish)
      child.kill("SIGTERM")
    })
    this.child = undefined
    this.update({
      status: "stopped",
      url: null,
      pid: null,
      lastError: null,
    })
  }

  private update(patch: Partial<CeciliaServerSnapshot>): void {
    this.current = {
      ...this.current,
      ...patch,
      restartAttempt: this.restartAttempt,
    }
    this.options.onStateChange?.(this.current)
  }

  private spawnChild(): void {
    if (this.stopping)
      return
    this.spawnError = null
    this.stderrTail.length = 0
    this.options.logger.info("cecilia", `starting cecilia-server attempt ${this.restartAttempt + 1}`)
    this.update({
      status: this.restartAttempt > 0
        ? "restarting"
        : "starting",
      url: null,
      pid: null,
    })

    const env = {
      ...process.env,
      CECILIA_SERVER_HOST: "127.0.0.1",
      CECILIA_SERVER_PORT: "0",
      CECILIA_SERVER_TOKEN: this.token,
      CECILIA_DATA_DIR: join(this.options.dataDir, "cecilia"),
      CECILIA_LOGS_DIR: join(this.options.logsDir, "cecilia"),
      CECILIA_SERVER_PRINT_READY: "1",
    }

    const child = spawn(process.execPath, [this.options.entry], {
      env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    })
    this.child = child
    this.update({ pid: child.pid ?? null })

    this.readyTimer = setTimeout(() => {
      this.readyTimer = undefined
      if (this.current.status === "running")
        return
      this.spawnError = "cecilia-server timed out before becoming ready"
      this.options.logger.warn("cecilia", this.spawnError)
      if (child.exitCode === null && child.signalCode === null)
        child.kill("SIGTERM")
    }, START_TIMEOUT_MS)
    this.readyTimer.unref()

    if (child.stdout !== null) {
      const lines = createInterface({ input: child.stdout })
      lines.on("line", (line) => {
        if (line.startsWith(READY_PREFIX)) {
          this.handleReady(line.slice(READY_PREFIX.length))
          return
        }
        this.options.logger.debug("cecilia", line)
      })
    }
    if (child.stderr !== null) {
      const lines = createInterface({ input: child.stderr })
      lines.on("line", (line) => {
        this.stderrTail.push(line)
        if (this.stderrTail.length > STDERR_TAIL_LIMIT)
          this.stderrTail.shift()
        this.options.logger.warn("cecilia", line)
      })
    }

    child.on("error", (error) => {
      this.spawnError = error.message
      this.options.logger.warn("cecilia", "spawn failed", error.message)
    })

    child.once("close", (code, signal) => {
      if (this.child !== child)
        return
      this.child = undefined
      if (this.readyTimer !== undefined) {
        clearTimeout(this.readyTimer)
        this.readyTimer = undefined
      }
      if (this.stopping) {
        this.update({
          status: "stopped",
          url: null,
          pid: null,
          lastError: null,
        })
        return
      }
      const detail = this.spawnError
        ?? `exited (code=${code ?? "null"}, signal=${signal ?? "null"}${this.stderrTail.length > 0
          ? `, stderr: ${this.stderrTail.at(-1)}`
          : ""})`
      this.options.logger.warn("cecilia", detail)
      this.restartAttempt += 1
      const delay = RESTART_DELAYS_MS[Math.min(this.restartAttempt - 1, RESTART_DELAYS_MS.length - 1)] ?? 30_000
      this.update({
        status: "restarting",
        url: null,
        pid: null,
        lastError: detail,
      })
      this.restartTimer = setTimeout(() => {
        this.restartTimer = undefined
        this.spawnChild()
      }, delay)
    })
  }

  private handleReady(payload: string): void {
    try {
      const parsed = JSON.parse(payload) as { url?: unknown }
      if (typeof parsed.url !== "string" || parsed.url === "")
        throw new Error("missing url")
      if (this.readyTimer !== undefined) {
        clearTimeout(this.readyTimer)
        this.readyTimer = undefined
      }
      this.restartAttempt = 0
      this.options.logger.info("cecilia", `cecilia-server ready at ${parsed.url}`)
      this.update({ status: "running", url: parsed.url, lastError: null })
    }
    catch (error) {
      this.spawnError = `invalid ready line: ${error instanceof Error
        ? error.message
        : String(error)}`
      this.options.logger.warn("cecilia", this.spawnError)
    }
  }
}
