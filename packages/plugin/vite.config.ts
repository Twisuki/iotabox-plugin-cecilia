import type { Plugin } from "vite"
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { basename, join, resolve } from "node:path"
import process from "node:process"
import { defineConfig } from "vite"

const HOST_EXTERNALS = [
  "react",
  "react/jsx-runtime",
  "react-dom",
  "react-dom/client",
  "@iotabox/types",
  "@iotabox/ui",
  "@iotabox/icons",
]

const MANIFEST_FILE = "manifest.json"
const STYLE_FILE = "index.css"
const INLINED_REACT_MARKERS = ["react.transitional.element", "react.element"]

interface BundleAsset {
  type: string
  fileName: string
  source?: string | Uint8Array
  code?: string
}

function renameStyles(outDir: string, bundle: Record<string, BundleAsset>): void {
  const styles = Object.values(bundle).filter(item => item.type === "asset" && item.fileName.endsWith(".css"))
  for (const style of styles) {
    const source = join(outDir, style.fileName)
    if (basename(source) === STYLE_FILE)
      continue
    writeFileSync(join(outDir, STYLE_FILE), style.source ?? "")
    rmSync(source, { force: true })
  }
}

function writeManifest(rootDir: string, outDir: string): void {
  const source = join(rootDir, MANIFEST_FILE)
  if (!existsSync(source))
    throw new Error(`缺少清单文件: ${source}`)
  const raw = JSON.parse(readFileSync(source, "utf8")) as { entry?: unknown, id?: unknown }
  if (typeof raw.id !== "string" || raw.id === "")
    throw new Error("清单缺少 id")
  const entry = typeof raw.entry === "string"
    ? raw.entry
    : "index.js"
  if (!existsSync(join(outDir, entry)))
    throw new Error(`清单声明的入口不存在: ${entry}`)
  writeFileSync(join(outDir, MANIFEST_FILE), `${JSON.stringify(raw, null, 2)}\n`)
}

function artifactPlugin(): Plugin {
  const rootDir = process.cwd()
  return {
    name: "qq-plugin-artifact",
    apply: "build",
    writeBundle(outputOptions: { dir?: string }, bundle: Record<string, BundleAsset>) {
      const outDir = outputOptions.dir ?? resolve(rootDir, "dist")
      const code = Object.values(bundle)
        .filter(item => item.type === "chunk")
        .map(item => item.code ?? "")
        .join("\n")
      renameStyles(outDir, bundle)
      const inlined = INLINED_REACT_MARKERS.filter(marker => code.includes(marker))
      if (inlined.length > 0)
        this.error(`产物内联了 React 实现, 请检查 externals (命中: ${inlined.join(", ")})`)
      writeManifest(rootDir, outDir)
    },
  }
}

export default defineConfig({
  build: {
    target: "es2022",
    outDir: "dist",
    emptyOutDir: true,
    cssCodeSplit: false,
    lib: {
      entry: "src/index.tsx",
      formats: ["es"],
      fileName: "index",
    },
    rolldownOptions: {
      external: [...HOST_EXTERNALS],
    },
  },
  plugins: [
    artifactPlugin(),
  ],
})
