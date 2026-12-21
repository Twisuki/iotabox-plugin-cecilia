import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const distDir = join(packageRoot, "dist")
const releaseDir = join(packageRoot, "release")

function parseArgs(argv) {
  const args = {}
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index]
    if (item === undefined || !item.startsWith("--"))
      continue
    const next = argv[index + 1]
    if (next !== undefined && !next.startsWith("--")) {
      args[item.slice(2)] = next
      index += 1
    }
  }
  return args
}

function copyPackage(packageName, fromFile, nodeModulesDir) {
  const require = createRequire(fromFile)
  let resolved
  try {
    resolved = require.resolve(`${packageName}/package.json`)
  }
  catch {
    resolved = require.resolve(packageName)
  }
  const sourceDir = dirname(resolved)
  const targetDir = join(nodeModulesDir, ...packageName.split("/"))
  mkdirSync(dirname(targetDir), { recursive: true })
  cpSync(sourceDir, targetDir, { recursive: true, dereference: true })
  return sourceDir
}

function copyCeciliaServer(ceciliaRepo) {
  const serverEntry = join(ceciliaRepo, "packages", "server", "dist", "index.mjs")
  if (!existsSync(serverEntry)) {
    throw new Error(`cecilia-server build not found: ${serverEntry} (run pnpm build:server in Cecilia first)`)
  }
  const targetRoot = join(releaseDir, "cecilia-server")
  mkdirSync(targetRoot, { recursive: true })
  copyFileSync(serverEntry, join(targetRoot, "index.mjs"))

  const serverPackage = join(ceciliaRepo, "packages", "server", "package.json")
  const nodeModules = join(targetRoot, "node_modules")
  const coreSource = copyPackage("@acidify/core", serverPackage, nodeModules)
  const corePackage = JSON.parse(readFileSync(join(coreSource, "package.json"), "utf8"))
  for (const name of Object.keys(corePackage.dependencies ?? {})) {
    copyPackage(name, join(coreSource, "package.json"), nodeModules)
  }
  return targetRoot
}

function main() {
  if (!existsSync(join(distDir, "index.mjs"))) {
    throw new Error("gateway build not found: run pnpm --filter @iotabox-plugin-cecilia/gateway build first")
  }
  const args = parseArgs(process.argv.slice(2))
  const ceciliaRepo = resolve(args["cecilia-repo"] ?? process.env.CECILIA_REPO ?? "")
  if (!args["cecilia-repo"] && !process.env.CECILIA_REPO)
    throw new Error("provide --cecilia-repo <path> or CECILIA_REPO for cecilia-server artifacts")

  rmSync(releaseDir, { recursive: true, force: true })
  mkdirSync(join(releaseDir, "gateway"), { recursive: true })
  cpSync(distDir, join(releaseDir, "gateway"), { recursive: true })
  const ceciliaTarget = copyCeciliaServer(ceciliaRepo)
  process.stdout.write(`gateway: ${join(releaseDir, "gateway", "index.mjs")}\n`)
  process.stdout.write(`cecilia-server: ${join(ceciliaTarget, "index.mjs")}\n`)
}

try {
  main()
}
catch (error) {
  process.stderr.write(`${error instanceof Error
    ? error.message
    : String(error)}\n`)
  process.exit(1)
}
