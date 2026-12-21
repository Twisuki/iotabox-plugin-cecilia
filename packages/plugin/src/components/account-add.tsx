import type { ReactNode } from "react"
import type { AddAccountInput, SettingsView } from "../lib/types"
import { Button, Field, Flex, Input, Panel, Select, Text } from "@iotabox/ui"
import { useState } from "react"

export function AccountAddForm({ settings, onSubmit }: Readonly<{
  settings: SettingsView | null
  onSubmit: (input: AddAccountInput) => Promise<void>
}>): ReactNode {
  const [uin, setUin] = useState("")
  const [signUrl, setSignUrl] = useState("")
  const [signToken, setSignToken] = useState("")
  const [appInfo, setAppInfo] = useState(settings?.appInfo ?? "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const options = (settings?.appInfoOptions ?? []).map(item => ({ value: item.id, label: item.label }))

  const submit = async (): Promise<void> => {
    const parsedUin = Number(uin.trim())
    const trimmedUrl = signUrl.trim()
    if (!Number.isSafeInteger(parsedUin) || parsedUin <= 0) {
      setError("请填写有效的 QQ 号")
      return
    }
    if (trimmedUrl === "") {
      setError("请填写签名服务地址")
      return
    }
    if (appInfo === "") {
      setError("请选择协议版本")
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSubmit({
        uin: parsedUin,
        signUrl: trimmedUrl,
        signToken: signToken.trim() === ""
          ? undefined
          : signToken.trim(),
        appInfo,
      })
    }
    catch (submitError) {
      setError(submitError instanceof Error
        ? submitError.message
        : String(submitError))
    }
    finally {
      setBusy(false)
    }
  }

  return (
    <Panel title="添加账号">
      <Flex direction="column" gap={3}>
        <Field label="QQ 号" htmlFor="qq-add-uin">
          <Input id="qq-add-uin" value={uin} mono onChange={setUin} />
        </Field>
        <Field label="签名服务地址" htmlFor="qq-add-sign-url">
          <Input id="qq-add-sign-url" value={signUrl} mono onChange={setSignUrl} />
        </Field>
        <Field label="签名服务 token" htmlFor="qq-add-sign-token">
          <Input id="qq-add-sign-token" value={signToken} mono onChange={setSignToken} />
        </Field>
        <Field label="协议版本" htmlFor="qq-add-appinfo">
          <Select id="qq-add-appinfo" value={appInfo} options={options} onChange={setAppInfo} />
        </Field>
        <Flex justify="end" gap={2}>
          <Button color="primary" disabled={busy} onClick={() => void submit()}>
            {busy ? "添加中..." : "添加账号"}
          </Button>
        </Flex>
        {error === null
          ? null
          : <Text size="sm" color="red">{error}</Text>}
      </Flex>
    </Panel>
  )
}
