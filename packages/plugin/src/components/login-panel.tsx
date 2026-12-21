import type { ReactNode } from "react"
import type { AccountLoginState, ControlStateSnapshot, LoginState } from "../lib/types"
import { Button, Flex, Panel, Text } from "@iotabox/ui"
import styles from "../qq.module.css"

const LOGIN_STATE_LABEL: Record<AccountLoginState, string> = {
  "online": "在线",
  "offline": "离线",
  "logging-in": "登录中",
  "logged-out": "未登录",
}

const QR_STATE_LABEL: Record<string, string> = {
  waiting: "等待扫码",
  scanned: "已扫码, 请在手机上确认",
  expired: "二维码已过期",
  canceled: "已取消",
}

function LoginStateBody({ state, busy, onStart, onReset }: Readonly<{
  state: LoginState | null
  busy: boolean
  onStart: () => void
  onReset: () => void
}>): ReactNode {
  if (state === null)
    return <Text size="sm" tone="muted">正在读取登录状态...</Text>

  switch (state.kind) {
    case "unconfigured":
      return (
        <Flex direction="column" gap={2}>
          <Text>{state.message}</Text>
          <Text size="sm" tone="muted">请先在下方保存签名与协议设置</Text>
        </Flex>
      )
    case "idle":
      return (
        <Flex direction="column" gap={3}>
          <Text>{state.withSession ? "已保存登录凭据, 可以直接登录" : "尚未登录"}</Text>
          <Flex gap={2}>
            <Button color="primary" disabled={busy} onClick={onStart}>开始登录</Button>
          </Flex>
        </Flex>
      )
    case "logging-in":
      return <Text>{state.withSession ? "正在使用保存的凭据登录..." : "正在获取二维码..."}</Text>
    case "qrcode":
      return (
        <Flex direction="column" gap={3}>
          <img className={styles.qr} src={state.image} alt="QQ 登录二维码" />
          <Text size="sm" tone="muted">{QR_STATE_LABEL[state.state] ?? state.state}</Text>
          <Flex gap={2}>
            <Button disabled={busy} onClick={onReset}>刷新二维码</Button>
          </Flex>
        </Flex>
      )
    case "online":
      return (
        <Flex direction="column" gap={2}>
          <Text>
            已登录:
            {state.self.nickname}
            {" "}
            (
            {state.self.uin}
            )
          </Text>
        </Flex>
      )
    case "offline":
      return (
        <Flex direction="column" gap={2}>
          <Text color="red">{state.reason}</Text>
        </Flex>
      )
    case "failed":
      return (
        <Flex direction="column" gap={2}>
          <Text color="red">{state.message}</Text>
          <Flex gap={2}>
            <Button disabled={busy} onClick={onReset}>重新扫码登录</Button>
          </Flex>
        </Flex>
      )
    default:
      return null
  }
}

export function LoginPanel({ control, loginState, busy, onStart, onReset, onLogout }: Readonly<{
  control: ControlStateSnapshot | null
  loginState: LoginState | null
  busy: boolean
  onStart: () => void
  onReset: () => void
  onLogout: () => void
}>): ReactNode {
  const status = control?.status
  const loginText = status === undefined
    ? "未知"
    : LOGIN_STATE_LABEL[status.login]
  return (
    <Panel title="登录">
      <Flex direction="column" gap={3}>
        <Flex gap={2} align="center" wrap>
          <Text size="sm" tone="muted">服务端状态</Text>
          <Text size="sm" strong>{loginText}</Text>
          {status?.nickname === undefined
            ? null
            : <Text size="sm" tone="muted">{status.nickname}</Text>}
        </Flex>
        <LoginStateBody state={loginState} busy={busy} onStart={onStart} onReset={onReset} />
        {loginState?.kind === "online"
          ? (
              <Flex gap={2}>
                <Button disabled={busy} onClick={onLogout}>退出登录</Button>
              </Flex>
            )
          : null}
      </Flex>
    </Panel>
  )
}
