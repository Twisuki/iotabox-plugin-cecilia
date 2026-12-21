import { copyFileSync, existsSync, mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const distDir = join(packageRoot, "dist")
const require = createRequire(import.meta.url)

function copySilkWasm() {
  const entry = require.resolve("silk-wasm")
  const source = join(dirname(entry), "silk.wasm")
  if (!existsSync(source)) {
    process.stderr.write(`silk.wasm not found at ${source}\n`)
    process.exit(1)
  }
  mkdirSync(distDir, { recursive: true })
  copyFileSync(source, join(distDir, "silk.wasm"))
}

copySilkWasm()
