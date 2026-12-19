import antfu from "@antfu/eslint-config"

export default antfu({
  typescript: true,
  react: true,
  markdown: false,
  stylistic: {
    quotes: "double",
  },
  formatters: true,
}, {
  rules: {
    "react/naming-convention-context-name": "off",
  },
}, {
  files: ["packages/plugin/src/index.tsx"],
  rules: {
    "react-refresh/only-export-components": "off",
  },
}, {
  files: ["packages/gateway/src/cecilia/**"],
  rules: {
    "node/prefer-global/buffer": "off",
    "ts/no-use-before-define": "off",
  },
})
