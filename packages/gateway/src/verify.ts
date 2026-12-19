import process from "node:process"

function output(...parts: unknown[]): void {
  process.stdout.write(`${parts.map(part => typeof part === "string"
    ? part
    : JSON.stringify(part)).join(" ")}
`)
}

function randomToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), byte => byte.toString(16).padStart(2, "0")).join("")
}

async function main() {
  const { CeciliaClient } = await import("./index")
  const { spawn } = await import("node:child_process")
  const { mkdtemp, rm } = await import("node:fs/promises")
  const { tmpdir } = await import("node:os")
  const { join } = await import("node:path")
  const { createInterface } = await import("node:readline")

  const serverEntry = process.env.CECILIA_SERVER_ENTRY
  if (!serverEntry) {
    console.error("Set CECILIA_SERVER_ENTRY to a built cecilia-server index.mjs")
    process.exit(1)
  }
  const dataDir = await mkdtemp(join(tmpdir(), "cecilia-verify-"))
  const token = randomToken()
  const child = spawn(process.execPath, [serverEntry], {
    env: {
      ...process.env,
      CECILIA_SERVER_HOST: "127.0.0.1",
      CECILIA_SERVER_PORT: "0",
      CECILIA_SERVER_TOKEN: token,
      CECILIA_DATA_DIR: dataDir,
      CECILIA_SERVER_PRINT_READY: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  })

  const ready = await new Promise<{ url: string }>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("server did not become ready")), 15_000)
    const stdout = createInterface({ input: child.stdout })
    const stderr = createInterface({ input: child.stderr })
    stdout.on("line", (line) => {
      if (!line.startsWith("CECILIA_SERVER_READY "))
        return
      clearTimeout(timer)
      resolve(JSON.parse(line.slice("CECILIA_SERVER_READY ".length)) as { url: string })
    })
    stderr.on("line", line => output(`[server] ${line}`))
    child.once("exit", (code) => {
      clearTimeout(timer)
      reject(new Error(`server exited early: ${code}`))
    })
  })
  output("ready", ready.url)

  const client = new CeciliaClient({ url: ready.url, token, appVersion: "verify" })
  client.start()
  try {
    output("health", await client.health())
    const state = await client.state()
    output("control state", JSON.stringify(state))
    const login = await client.call("query", "login.state")
    output("login.state", JSON.stringify(login))
    const snapshot = new Promise<void>((resolve) => {
      const off = client.watchControlEvents((frame) => {
        output("control event", frame.kind)
        if (frame.kind === "snapshot") {
          off()
          resolve()
        }
      })
    })
    await snapshot
  }
  finally {
    client.dispose()
    child.kill("SIGTERM")
    await new Promise(resolve => setTimeout(resolve, 200))
    await rm(dataDir, { recursive: true, force: true }).catch(() => undefined)
  }
}

void main().catch((error) => {
  process.stderr.write(`${String(error)}
`)
  process.exit(1)
})
