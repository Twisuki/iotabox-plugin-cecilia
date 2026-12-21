import type { GatewayReadyInfo } from "@iotabox-plugin-cecilia/shared"
import type { Context } from "@iotabox/types"
import type { GatewayPaths, GatewaySession } from "./types"
import { GATEWAY_READY_PREFIX } from "@iotabox-plugin-cecilia/shared"

const PATHS_KEY = "gateway.paths"
const SESSION_KEY = "gateway.session"
const READY_TIMEOUT_MS = 20_000
const STDERR_TAIL_LIMIT = 20
const HEALTH_MAX_BYTES = 64 * 1024
const ABSOLUTE_PATH = /^(?:[A-Za-z]:[\\/]|\\\\|\/)/u

export function isAbsoluteEntryPath(value: string): boolean {
  return ABSOLUTE_PATH.test(value.trim())
}

function isGatewayPaths(value: unknown): value is GatewayPaths {
  if (typeof value !== "object" || value === null)
    return false
  const record = value as Record<string, unknown>
  return typeof record.gatewayEntry === "string" && record.gatewayEntry.trim() !== ""
    && typeof record.ceciliaEntry === "string" && record.ceciliaEntry.trim() !== ""
}

function isGatewaySession(value: unknown): value is GatewaySession {
  if (typeof value !== "object" || value === null)
    return false
  const record = value as Record<string, unknown>
  return typeof record.token === "string" && record.token !== ""
    && typeof record.httpUrl === "string" && record.httpUrl !== ""
    && typeof record.wsUrl === "string" && record.wsUrl !== ""
}

function isReadyInfo(value: unknown): value is GatewayReadyInfo {
  if (typeof value !== "object" || value === null)
    return false
  const record = value as Record<string, unknown>
  return typeof record.url === "string" && typeof record.ws === "string"
}

function randomToken(): string {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("")
}

function tailText(lines: string[]): string {
  return lines.length === 0
    ? ""
    : `: ${lines.slice(-3).join(" | ")}`
}

async function readLines(stream: ReadableStream<Uint8Array>, onLine: (line: string) => void): Promise<void> {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let rest = ""
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done)
        break
      rest += decoder.decode(value, { stream: true })
      const lines = rest.split(/\r?\n/)
      rest = lines.pop() ?? ""
      for (const line of lines) {
        if (line !== "")
          onLine(line)
      }
    }
    const tail = (rest + decoder.decode()).trim()
    if (tail !== "")
      onLine(tail)
  }
  finally {
    reader.releaseLock()
  }
}

export async function loadGatewayPaths(ctx: Context): Promise<GatewayPaths | null> {
  const value = await ctx.store.plugin.get<unknown>(PATHS_KEY)
  return isGatewayPaths(value)
    ? value
    : null
}

export async function saveGatewayPaths(ctx: Context, paths: GatewayPaths): Promise<void> {
  await ctx.store.plugin.set(PATHS_KEY, {
    gatewayEntry: paths.gatewayEntry.trim(),
    ceciliaEntry: paths.ceciliaEntry.trim(),
  })
}

export async function isGatewayAlive(ctx: Context, session: GatewaySession): Promise<boolean> {
  try {
    const response = await ctx.net.http.fetch(`${session.httpUrl.replace(/\/+$/u, "")}/health`, {
      headers: { authorization: `Bearer ${session.token}` },
      timeoutMs: 2_000,
      maxBytes: HEALTH_MAX_BYTES,
    })
    if (response.status !== 200)
      return false
    const body = await response.json<{ ok?: unknown }>()
    return body.ok === true
  }
  catch {
    return false
  }
}

async function spawnGateway(ctx: Context, paths: GatewayPaths, onLog?: (line: string) => void, signal?: AbortSignal): Promise<GatewaySession> {
  if (!isAbsoluteEntryPath(paths.gatewayEntry) || !isAbsoluteEntryPath(paths.ceciliaEntry))
    throw new Error("gateway 入口与 cecilia-server 入口需要是完整绝对路径, 不要使用 ... 省略")
  const nodePath = await ctx.process.which("node")
  if (nodePath === null)
    throw new Error("未找到 node, 请先安装 Node 24")
  const token = randomToken()
  const dataDir = `${ctx.paths.data.replace(/[\\/]+$/u, "")}/qq-gateway`
  const handle = await ctx.process.spawn(nodePath, [
    paths.gatewayEntry,
    "--cecilia-entry",
    paths.ceciliaEntry,
    "--port",
    "0",
  ], {
    env: {
      GATEWAY_TOKEN: token,
      GATEWAY_DATA_DIR: dataDir,
    },
    stdout: true,
    stderr: true,
    scope: "host",
  })

  const stderrTail: string[] = []
  if (handle.stderr !== null) {
    void readLines(handle.stderr, (line) => {
      stderrTail.push(line)
      if (stderrTail.length > STDERR_TAIL_LIMIT)
        stderrTail.shift()
      onLog?.(line)
    })
  }

  return new Promise<GatewaySession>((resolve, reject) => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let onAbort: () => void = () => undefined
    const finish = (fn: () => void): void => {
      if (settled)
        return
      settled = true
      if (timer !== undefined)
        clearTimeout(timer)
      signal?.removeEventListener("abort", onAbort)
      fn()
    }
    onAbort = (): void => {
      finish(() => reject(new Error("gateway 启动已取消")))
    }
    if (signal?.aborted) {
      finish(() => reject(new Error("gateway 启动已取消")))
      return
    }
    signal?.addEventListener("abort", onAbort, { once: true })
    timer = setTimeout(() => {
      finish(() => reject(new Error(`gateway 启动超时${tailText(stderrTail)}`)))
    }, READY_TIMEOUT_MS)

    if (handle.stdout !== null) {
      void readLines(handle.stdout, (line) => {
        if (!line.startsWith(GATEWAY_READY_PREFIX)) {
          onLog?.(line)
          return
        }
        try {
          const parsed: unknown = JSON.parse(line.slice(GATEWAY_READY_PREFIX.length))
          if (!isReadyInfo(parsed))
            throw new Error("ready 行格式无效")
          finish(() => resolve({ token, httpUrl: parsed.url, wsUrl: parsed.ws }))
        }
        catch (error) {
          finish(() => reject(new Error(`无法解析 gateway ready 行: ${error instanceof Error
            ? error.message
            : String(error)}`)))
        }
      })
    }

    void handle.exit.then((info) => {
      if (info.reason === "killed" || info.reason === "instance-stopped" || info.reason === "host-quit")
        return
      finish(() => reject(new Error(`gateway 提前退出 (code=${String(info.code)})${tailText(stderrTail)}`)))
    })
  })
}

export async function ensureGateway(ctx: Context, paths: GatewayPaths, onLog?: (line: string) => void, signal?: AbortSignal): Promise<GatewaySession> {
  const saved = await ctx.store.plugin.get<unknown>(SESSION_KEY)
  if (isGatewaySession(saved) && await isGatewayAlive(ctx, saved))
    return saved
  const session = await spawnGateway(ctx, paths, onLog, signal)
  await ctx.store.plugin.set(SESSION_KEY, session)
  return session
}
