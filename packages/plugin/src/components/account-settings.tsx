import type { ReactNode } from "react"
import type { SettingsInput, SettingsView } from "../lib/types"
import { Button, Field, Flex, Input, Panel, Select, Text } from "@iotabox/ui"
import { useState } from "react"

export function AccountSettingsForm({ settings, onSubmit }: Readonly<{
  settings: SettingsView | null
  onSubmit: (input: SettingsInput) => Promise<void>
}>): ReactNode {
  const [signUrl, setSignUrl] = useState(settings?.signUrl ?? "")
  const [signToken, setSignToken] = useState("")
  const [appInfo, setAppInfo] = useState(settings?.appInfo ?? "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (): Promise<void> => {
    const trimmedUrl = signUrl.trim()
    if (trimmedUrl === "") {
      setError("请填写签名服务地址")
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSubmit({
        signUrl: trimmedUrl,
        signToken: signToken.trim() === ""
          ? undefined
          : signToken.trim(),
        appInfo,
      })
      setSignToken("")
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
    <Panel title="签名与协议设置">
      <Flex direction="column" gap={3}>
        <Field label="签名服务地址" htmlFor="qq-settings-sign-url">
          <Input id="qq-settings-sign-url" value={signUrl} mono onChange={setSignUrl} />
        </Field>
        <Field
          label="签名服务 token"
          htmlFor="qq-settings-sign-token"
          hint={settings?.hasSignToken === true
            ? "已保存 token, 留空表示保持不变"
            : "尚未保存 token"}
        >
          <Input id="qq-settings-sign-token" value={signToken} mono onChange={setSignToken} />
        </Field>
        <Field label="协议版本" htmlFor="qq-settings-appinfo">
          <Select
            id="qq-settings-appinfo"
            value={appInfo}
            options={(settings?.appInfoOptions ?? []).map(item => ({ value: item.id, label: item.label }))}
            onChange={setAppInfo}
          />
        </Field>
        <Flex justify="end" gap={2}>
          <Button color="primary" disabled={busy} onClick={() => void submit()}>
            {busy ? "保存中..." : "保存设置"}
          </Button>
        </Flex>
        {error === null
          ? null
          : <Text size="sm" color="red">{error}</Text>}
      </Flex>
    </Panel>
  )
}
