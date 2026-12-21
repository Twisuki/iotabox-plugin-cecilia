import type { GatewayEventChannel } from "@iotabox-plugin-cecilia/shared"
import type { Context } from "@iotabox/types"
import type { ReactNode } from "react"
import type { GatewayClient } from "../lib/gateway-client"
import type { GatewaySession } from "../lib/types"
import { Button, Empty, Flex, Scroll, Spinner, Text } from "@iotabox/ui"
import { useEffect } from "react"
import { useChat } from "../hooks/use-chat"
import { samePeer } from "../lib/chat-utils"
import styles from "../qq.module.css"
import { ChatComposer } from "./chat-composer"
import { ConversationList } from "./conversation-list"
import { MessageList } from "./message-list"

export function ChatWorkspace({ ctx, client, session, subscribe, self, onLogout }: Readonly<{
  ctx: Context
  client: GatewayClient
  session: GatewaySession
  subscribe: (listener: (channel: GatewayEventChannel, frame: unknown) => void) => () => void
  self: { uin: number, nickname: string }
  onLogout: () => void
}>): ReactNode {
  const chat = useChat(client, subscribe)

  useEffect(() => {
    void ctx.ui.setBadge(chat.unreadTotal > 0
      ? String(chat.unreadTotal)
      : null).catch(() => undefined)
  }, [ctx, chat.unreadTotal])

  useEffect(() => () => {
    void ctx.ui.setBadge(null).catch(() => undefined)
  }, [ctx])

  const activeConversation = chat.activePeer === null
    ? null
    : chat.conversations.find(item => samePeer(item.peer, chat.activePeer as NonNullable<typeof chat.activePeer>)) ?? null
  const title = activeConversation?.name ?? (chat.activePeer === null
    ? "请选择会话"
    : `QQ ${chat.activePeer.uin}`)

  return (
    <div className={styles.workspace}>
      <aside className={styles.nav}>
        <header className={styles.navHeader}>
          <Flex gap={2} align="center">
            <Text strong>会话</Text>
            {chat.loadingConversations
              ? <Spinner size="sm" />
              : null}
          </Flex>
          <Button size="sm" variant="ghost" onClick={onLogout}>退出</Button>
        </header>
        <Scroll grow className={styles.navBody}>
          <ConversationList
            conversations={chat.conversations}
            activePeer={chat.activePeer}
            loading={chat.loadingConversations}
            onSelect={chat.selectPeer}
          />
        </Scroll>
        <footer className={styles.navFooter}>
          <Text size="sm" tone="muted" truncate>{self.nickname || String(self.uin)}</Text>
          <Text size="sm" tone="muted" mono>{self.uin}</Text>
        </footer>
      </aside>
      <section className={styles.content}>
        <header className={styles.contentHeader}>
          <Text strong truncate>{title}</Text>
          {chat.error === null
            ? null
            : <Text size="sm" color="red" truncate>{chat.error}</Text>}
        </header>
        {chat.activePeer === null
          ? (
              <Flex justify="center" align="center" grow>
                <Empty title="未选择会话" description="在左侧选择一个会话开始聊天" />
              </Flex>
            )
          : (
              <>
                <MessageList
                  ctx={ctx}
                  session={session}
                  messages={chat.messages}
                  loading={chat.loadingMessages}
                  loadingOlder={chat.loadingOlder}
                  hasOlder={chat.hasOlder}
                  onLoadOlder={chat.loadOlder}
                />
                <ChatComposer onSend={chat.sendText} sending={chat.sending} />
              </>
            )}
      </section>
    </div>
  )
}
