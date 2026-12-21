import type { ReactNode } from "react"
import type { GatewayPaths } from "../lib/types"
import { Button, Field, Flex, Input, Panel, Text } from "@iotabox/ui"
import { useState } from "react"
import { isAbsoluteEntryPath } from "../lib/gateway-process"

export function GatewaySetup({ initial, error, onSubmit }: Readonly<{
  initial: GatewayPaths | null
  error: string | null
  onSubmit: (paths: GatewayPaths) => Promise<void>
}>): ReactNode {
  const [gatewayEntry, setGatewayEntry] = useState(initial?.gatewayEntry ?? "")
  const [ceciliaEntry, setCeciliaEntry] = useState(initial?.ceciliaEntry ?? "")
  const [busy, setBusy] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)

  const submit = async (): Promise<void> => {
    const next = {
      gatewayEntry: gatewayEntry.trim(),
      ceciliaEntry: ceciliaEntry.trim(),
    }
    if (next.gatewayEntry === "" || next.ceciliaEntry === "") {
      setLocalError("请填写两个入口的完整绝对路径")
      return
    }
    if (!isAbsoluteEntryPath(next.gatewayEntry) || !isAbsoluteEntryPath(next.ceciliaEntry)) {
      setLocalError("请填写完整绝对路径, 例如 C:/Users/<用户名>/iotabox-plugin-cecilia/packages/gateway/release/gateway/index.mjs")
      return
    }
    setBusy(true)
    setLocalError(null)
    try {
      await onSubmit(next)
    }
    catch (submitError) {
      setLocalError(submitError instanceof Error
        ? submitError.message
        : String(submitError))
    }
    finally {
      setBusy(false)
    }
  }

  return (
    <Panel title="连接 gateway">
      <Flex direction="column" gap={3}>
        <Field
          label="gateway 入口"
          htmlFor="qq-gateway-entry"
          hint="指向 gateway 构建产物的 index.mjs 绝对路径"
        >
          <Input
            id="qq-gateway-entry"
            value={gatewayEntry}
            mono
            placeholder="C:/Users/you/iotabox-plugin-cecilia/packages/gateway/release/gateway/index.mjs"
            onChange={setGatewayEntry}
          />
        </Field>
        <Field
          label="cecilia-server 入口"
          htmlFor="qq-cecilia-entry"
          hint="指向 cecilia-server 构建产物的 index.mjs 绝对路径"
        >
          <Input
            id="qq-cecilia-entry"
            value={ceciliaEntry}
            mono
            placeholder="C:/Users/you/iotabox-plugin-cecilia/packages/gateway/release/cecilia-server/index.mjs"
            onChange={setCeciliaEntry}
          />
        </Field>
        <Flex justify="end">
          <Button color="primary" disabled={busy} onClick={() => void submit()}>
            {busy ? "启动中..." : "保存并启动"}
          </Button>
        </Flex>
        <Text size="sm" color="red">
          {localError ?? error ?? ""}
        </Text>
      </Flex>
    </Panel>
  )
}
