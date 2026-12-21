import type { ChatMessage, Conversation, Peer, Segment } from "./types"

export function samePeer(a: Peer, b: Peer): boolean {
  return a.scene === b.scene && a.uin === b.uin
}

export function sortConversations(list: Conversation[]): Conversation[] {
  return [...list].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.time - a.time)
}

export function upsertConversation(list: Conversation[], conversation: Conversation): Conversation[] {
  const index = list.findIndex(item => samePeer(item.peer, conversation.peer))
  if (index === -1)
    return sortConversations([...list, conversation])
  const next = [...list]
  next[index] = conversation
  return sortConversations(next)
}

function messageOrder(message: ChatMessage): number {
  return message.seq ?? message.anchorSeq ?? 0
}

function compareMessages(a: ChatMessage, b: ChatMessage): number {
  return messageOrder(a) - messageOrder(b) || a.time - b.time || a.id - b.id
}

export function mergeMessages(older: ChatMessage[], current: ChatMessage[]): ChatMessage[] {
  const byId = new Map<number, ChatMessage>()
  for (const message of [
    ...older,
    ...current,
  ])
    byId.set(message.id, message)
  return [
    ...byId.values(),
  ].sort(compareMessages)
}

export function upsertMessage(list: ChatMessage[], message: ChatMessage): ChatMessage[] {
  const index = list.findIndex(item => item.id === message.id)
  if (index === -1)
    return mergeMessages(list, [message])
  const next = [...list]
  next[index] = message
  return next.sort(compareMessages)
}

export function formatClock(seconds: number): string {
  if (seconds <= 0)
    return ""
  const date = new Date(seconds * 1000)
  const now = new Date()
  const sameDay = date.getFullYear() === now.getFullYear()
    && date.getMonth() === now.getMonth()
    && date.getDate() === now.getDate()
  const pad = (value: number): string => String(value).padStart(2, "0")
  if (sameDay)
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`
  if (date.getFullYear() === now.getFullYear())
    return `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function formatMessageTime(seconds: number): string {
  if (seconds <= 0)
    return ""
  const date = new Date(seconds * 1000)
  const pad = (value: number): string => String(value).padStart(2, "0")
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function segmentText(segment: Segment): string {
  switch (segment.type) {
    case "text":
      return segment.text
    case "mention":
      return segment.name
    case "face":
      return segment.summary || `[表情 ${segment.faceId}]`
    case "reply":
      return `[引用] ${segmentsText(segment.segments)}`
    case "image":
      return segment.summary || "[图片]"
    case "record":
      return "[语音]"
    case "video":
      return "[视频]"
    case "file":
      return `[文件] ${segment.name}`
    case "forward":
      return `[聊天记录] ${segment.title || segment.summary || segment.preview.join(" / ")}`
    case "market-face":
      return segment.summary || "[表情]"
    default: {
      const unknown = segment as { type: string }
      return `[${unknown.type}]`
    }
  }
}

export function segmentsText(segments: Segment[]): string {
  return segments.map(segmentText).join("")
}

export function segmentKey(segment: Segment, position: number): string {
  return `${segment.type}-${position}`
}
