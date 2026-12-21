import type { Context, PluginDefinition } from "@iotabox/types"
import type { ReactNode } from "react"
import { QqApp } from "./components/qq-app"

function Plugin({ ctx }: Readonly<{ ctx: Context }>): ReactNode {
  return <QqApp ctx={ctx} />
}

export default {
  ui: Plugin,
} satisfies PluginDefinition
