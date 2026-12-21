import type { ReactNode } from "react"
import type { Conversation, Peer } from "../lib/types"
import { Badge, Empty, List, ListItem, Spinner, Text } from "@iotabox/ui"
import { formatClock } from "../lib/chat-utils"
import styles from "../qq.module.css"

function ConversationRow({ conversation, active, onSelect }: Readonly<{
  conversation: Conversation
  active: boolean
  onSelect: (peer: Peer) => void
}>): ReactNode {
  const initial = conversation.name.trim().slice(0, 1) || (conversation.peer.scene === "group"
    ? "群"
    : "Q")
  return (
    <ListItem
      icon={<span className={styles.avatar}>{initial}</span>}
      title={conversation.name || (conversation.peer.scene === "group"
        ? `群 ${conversation.peer.uin}`
        : `QQ ${conversation.peer.uin}`)}
      description={conversation.summary || "暂无消息"}
      dense
      selected={active}
      onClick={() => onSelect(conversation.peer)}
      side={(
        <span className={styles.conversationSide}>
          <Text size="sm" tone="muted">{formatClock(conversation.time)}</Text>
          {conversation.unread > 0
            ? (
                <Badge color="red">
                  {conversation.unread > 99
                    ? "99+"
                    : conversation.unread}
                </Badge>
              )
            : null}
        </span>
      )}
    />
  )
}

export function ConversationList({ conversations, activePeer, loading, onSelect }: Readonly<{
  conversations: Conversation[]
  activePeer: Peer | null
  loading: boolean
  onSelect: (peer: Peer) => void
}>): ReactNode {
  if (loading && conversations.length === 0) {
    return (
      <div className={styles.navState}>
        <Spinner />
      </div>
    )
  }
  if (conversations.length === 0) {
    return (
      <div className={styles.navState}>
        <Empty title="暂无会话" description="收到消息后会话会出现在这里" />
      </div>
    )
  }
  return (
    <List className={styles.conversationList}>
      {conversations.map(conversation => (
        <ConversationRow
          key={`${conversation.peer.scene}-${conversation.peer.uin}`}
          conversation={conversation}
          active={activePeer !== null && activePeer.scene === conversation.peer.scene && activePeer.uin === conversation.peer.uin}
          onSelect={onSelect}
        />
      ))}
    </List>
  )
}
