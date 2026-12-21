import type { Context } from "@iotabox/types"
import type { ReactNode } from "react"
import type { ChatMessage, GatewaySession, Segment } from "../lib/types"
import { Empty, Flex, Scroll, Spinner, Text } from "@iotabox/ui"
import { useEffect, useRef } from "react"
import { formatMessageTime, segmentKey, segmentsText } from "../lib/chat-utils"
import styles from "../qq.module.css"
import { MediaImage } from "./media-image"

const STICK_THRESHOLD = 48
const LOAD_OLDER_THRESHOLD = 48

function MessageSegment({ ctx, session, segment }: Readonly<{
  ctx: Context
  session: GatewaySession
  segment: Segment
}>): ReactNode {
  switch (segment.type) {
    case "text":
      return <span className={styles.messageText}>{segment.text}</span>
    case "mention":
      return <span className={styles.mention}>{segment.name}</span>
    case "face":
      return <span className={styles.faceText}>{segment.summary || `[表情 ${segment.faceId}]`}</span>
    case "reply":
      return (
        <span className={styles.replyQuote}>
          回复
          {segment.senderName ?? segment.senderUin}
          :
          {segmentsText(segment.segments)}
        </span>
      )
    case "image":
      return <MediaImage ctx={ctx} session={session} fileId={segment.fileId} summary={segment.summary} />
    case "record":
      return (
        <span className={styles.placeholder}>
          [语音
          {segment.duration}
          s]
        </span>
      )
    case "video":
      return (
        <span className={styles.placeholder}>
          [视频
          {segment.duration}
          s]
        </span>
      )
    case "file":
      return (
        <span className={styles.placeholder}>
          [文件]
          {segment.name}
        </span>
      )
    case "forward":
      return (
        <span className={styles.placeholder}>
          [聊天记录]
          {segment.title || segment.summary || segment.preview.join(" / ")}
        </span>
      )
    case "market-face":
      return (
        <span className={styles.placeholder}>
          [表情]
          {segment.summary}
        </span>
      )
    default: {
      const unknown = segment as { type: string }
      return (
        <span className={styles.placeholder}>
          [
          {unknown.type}
          ]
        </span>
      )
    }
  }
}

function MessageRow({ ctx, session, message }: Readonly<{
  ctx: Context
  session: GatewaySession
  message: ChatMessage
}>): ReactNode {
  if (message.status === "recalled" || message.recalledBy !== null) {
    return (
      <div className={styles.recallNotice}>
        {message.recalledBy?.name || message.sender.name || String(message.sender.uin)}
        {" 撤回了一条消息"}
      </div>
    )
  }
  return (
    <div className={`${styles.messageRow} ${message.outgoing ? styles.messageRowOutgoing : ""}`}>
      <div className={styles.messageMeta}>
        {message.outgoing
          ? null
          : <Text size="sm" tone="muted">{message.sender.name || String(message.sender.uin)}</Text>}
        <Text size="sm" tone="muted">{formatMessageTime(message.time)}</Text>
        {message.status === "sending"
          ? <Text size="sm" tone="muted">发送中</Text>
          : null}
        {message.status === "failed"
          ? <Text size="sm" color="red">发送失败</Text>
          : null}
      </div>
      <div className={`${styles.bubble} ${message.outgoing ? styles.bubbleOutgoing : styles.bubbleIncoming}`}>
        {message.segments.map((segment, index) => (
          <MessageSegment key={`${message.id}-${segmentKey(segment, index)}`} ctx={ctx} session={session} segment={segment} />
        ))}
      </div>
    </div>
  )
}

export function MessageList({ ctx, session, messages, loading, loadingOlder, hasOlder, onLoadOlder }: Readonly<{
  ctx: Context
  session: GatewaySession
  messages: ChatMessage[]
  loading: boolean
  loadingOlder: boolean
  hasOlder: boolean
  onLoadOlder: () => Promise<void>
}>): ReactNode {
  const listRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)

  useEffect(() => {
    const list = listRef.current
    if (list !== null && stickRef.current)
      list.scrollTop = list.scrollHeight
  }, [messages])

  if (loading && messages.length === 0) {
    return (
      <Flex justify="center" align="center" grow>
        <Spinner />
      </Flex>
    )
  }
  if (messages.length === 0) {
    return (
      <Flex justify="center" align="center" grow>
        <Empty title="暂无消息" description="发送一条消息开始聊天" />
      </Flex>
    )
  }

  return (
    <Scroll
      ref={listRef}
      grow
      className={styles.transcript}
      onScroll={(event) => {
        const list = event.currentTarget
        stickRef.current = list.scrollHeight - list.scrollTop - list.clientHeight < STICK_THRESHOLD
        if (list.scrollTop < LOAD_OLDER_THRESHOLD && hasOlder && !loadingOlder)
          void onLoadOlder()
      }}
    >
      {hasOlder
        ? (
            <div className={styles.olderHint}>
              {loadingOlder
                ? <Spinner size="sm" />
                : <Text size="sm" tone="muted">向上滚动加载更早消息</Text>}
            </div>
          )
        : null}
      <div className={styles.messageList}>
        {messages.map(message => (
          <MessageRow key={message.id} ctx={ctx} session={session} message={message} />
        ))}
      </div>
    </Scroll>
  )
}
