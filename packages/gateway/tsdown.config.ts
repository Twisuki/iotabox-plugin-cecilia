import { defineConfig } from "tsdown"

export default defineConfig({
  entry: { index: "src/main.ts" },
  outDir: "dist",
  format: "esm",
  platform: "node",
  target: "node24",
  tsconfig: "tsconfig.json",
  clean: true,
  dts: false,
  minify: true,
  deps: {
    alwaysBundle: [/@iotabox-plugin-cecilia\/shared/, "ws", "silk-wasm"],
  },
})
