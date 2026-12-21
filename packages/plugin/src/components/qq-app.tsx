import type { Context } from "@iotabox/types"
import type { ReactNode } from "react"
import type { GatewayController } from "../hooks/use-gateway"
import { Button, Flex, Heading, Panel, Scroll, Spinner, Text } from "@iotabox/ui"
import { useState } from "react"
import { useGateway } from "../hooks/use-gateway"
import styles from "../qq.module.css"
import { AccountAddForm } from "./account-add"
import { AccountSettingsForm } from "./account-settings"
import { ChatWorkspace } from "./chat-workspace"
import { GatewaySetup } from "./gateway-setup"
import { LoginPanel } from "./login-panel"

function GatewayStatusLine({ gateway }: Readonly<{ gateway: GatewayController }>): ReactNode {
  if (gateway.phase !== "ready")
    return null
  const status = gateway.status
  const server = status?.server
  const clientState = status?.client.state ?? "unknown"
  const version = status?.client.health?.appVersion
  return (
    <Text size="sm" tone="muted">
      gateway
      {" "}
      {status?.mode ?? ""}
      , cecilia
      {" "}
      {server?.status ?? "unknown"}
      {version === undefined
        ? ""
        : ` v${version}`}
      , WS
      {" "}
      {clientState}
    </Text>
  )
}

function AccountsPanel({ gateway, busy, onSwitch, onToggleAdd }: Readonly<{
  gateway: GatewayController
  busy: boolean
  onSwitch: (id: string) => void
  onToggleAdd: () => void
}>): ReactNode {
  const profiles = gateway.control?.accounts.profiles ?? []
  const activeId = gateway.control?.accounts.activeId ?? null
  const active = profiles.find(profile => profile.id === activeId) ?? null
  return (
    <Panel title="账号">
      <Flex direction="column" gap={3}>
        {active === null
          ? <Text size="sm" tone="muted">未选择账号</Text>
          : (
              <Flex gap={2} align="center" wrap>
                <Text strong>{active.nickname || `QQ ${active.uin}`}</Text>
                <Text size="sm" tone="muted" mono>{active.uin}</Text>
              </Flex>
            )}
        <Flex gap={2} wrap>
          {profiles.filter(profile => profile.id !== activeId).map(profile => (
            <Button key={profile.id} size="sm" disabled={busy} onClick={() => onSwitch(profile.id)}>
              切换到
              {" "}
              {profile.nickname || profile.uin}
            </Button>
          ))}
          <Button size="sm" disabled={busy} onClick={onToggleAdd}>添加账号</Button>
        </Flex>
      </Flex>
    </Panel>
  )
}

export function QqApp({ ctx }: Readonly<{ ctx: Context }>): ReactNode {
  const gateway = useGateway(ctx)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [showAdd, setShowAdd] = useState(false)
  const profiles = gateway.control?.accounts.profiles ?? []

  const run = async (task: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setActionError(null)
    try {
      await task()
    }
    catch (error) {
      setActionError(error instanceof Error
        ? error.message
        : String(error))
    }
    finally {
      setBusy(false)
    }
  }

  if (gateway.phase === "ready" && gateway.client !== null && gateway.session !== null && gateway.loginState?.kind === "online") {
    return (
      <ChatWorkspace
        ctx={ctx}
        client={gateway.client}
        session={gateway.session}
        subscribe={gateway.subscribe}
        self={gateway.loginState.self}
        onLogout={() => void run(gateway.logout)}
      />
    )
  }

  return (
    <Scroll grow className={styles.page}>
      <Flex direction="column" gap={4}>
        <Heading level={1}>QQ</Heading>
        <GatewayStatusLine gateway={gateway} />

        {gateway.phase === "loading" || gateway.phase === "starting"
          ? (
              <Panel title="gateway">
                <Flex gap={2} align="center">
                  <Spinner />
                  <Text size="sm" tone="muted">
                    {gateway.phase === "loading"
                      ? "正在读取配置..."
                      : "正在启动 gateway..."}
                  </Text>
                </Flex>
              </Panel>
            )
          : null}

        {gateway.phase === "needs-setup"
          ? <GatewaySetup initial={null} error={gateway.error} onSubmit={gateway.submitPaths} />
          : null}

        {gateway.phase === "error"
          ? (
              <Flex direction="column" gap={3}>
                <Panel title="gateway 连接失败">
                  <Flex direction="column" gap={3}>
                    <Text size="sm" color="red">{gateway.error}</Text>
                    <Flex gap={2}>
                      <Button onClick={gateway.retry}>重试</Button>
                    </Flex>
                  </Flex>
                </Panel>
                <GatewaySetup initial={gateway.paths} error={null} onSubmit={gateway.submitPaths} />
              </Flex>
            )
          : null}

        {gateway.phase === "ready" && profiles.length === 0
          ? <AccountAddForm settings={gateway.settings} onSubmit={gateway.addAccount} />
          : null}

        {gateway.phase === "ready" && profiles.length > 0
          ? (
              <Flex direction="column" gap={4}>
                <AccountsPanel
                  gateway={gateway}
                  busy={busy}
                  onSwitch={id => void run(() => gateway.switchAccount(id))}
                  onToggleAdd={() => setShowAdd(value => !value)}
                />
                <LoginPanel
                  control={gateway.control}
                  loginState={gateway.loginState}
                  busy={busy}
                  onStart={() => void run(gateway.startLogin)}
                  onReset={() => void run(gateway.resetLogin)}
                  onLogout={() => void run(gateway.logout)}
                />
                {actionError === null
                  ? null
                  : <Text size="sm" color="red">{actionError}</Text>}
                {showAdd
                  ? (
                      <AccountAddForm
                        settings={gateway.settings}
                        onSubmit={async (input) => {
                          await gateway.addAccount(input)
                          setShowAdd(false)
                        }}
                      />
                    )
                  : null}
                <AccountSettingsForm
                  key={`${gateway.settings?.uin ?? ""}:${gateway.settings?.signUrl ?? ""}:${gateway.settings?.appInfo ?? ""}:${String(gateway.settings?.hasSignToken ?? false)}`}
                  settings={gateway.settings}
                  onSubmit={gateway.saveSettings}
                />
              </Flex>
            )
          : null}

        {gateway.logs.length > 0 && (gateway.phase === "starting" || gateway.phase === "error")
          ? (
              <Panel title="gateway 日志">
                <Text size="sm" tone="muted" mono>{gateway.logs.join("\n")}</Text>
              </Panel>
            )
          : null}
      </Flex>
    </Scroll>
  )
}
