import type { Context, PluginDefinition } from "@iotabox/types"
import type { ReactNode } from "react"
import { Flex, Text } from "@iotabox/ui"

function Plugin({ ctx }: Readonly<{ ctx: Context }>): ReactNode {
  return (
    <Flex direction="column" gap={4}>
      <Text strong>QQ</Text>
      <Text size="sm" tone="muted" mono>{ctx.self.id}</Text>
    </Flex>
  )
}

export default {
  ui: Plugin,
} satisfies PluginDefinition
