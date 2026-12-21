export interface GatewayPaths {
  gatewayEntry: string
  ceciliaEntry: string
}

export interface GatewaySession {
  token: string
  httpUrl: string
  wsUrl: string
}

export type AccountLoginState = "online" | "offline" | "logging-in" | "logged-out"

export interface AccountProfile {
  id: string
  uin: number
  nickname: string
  lastUsedAt: number
}

export interface AccountsState {
  activeId: string | null
  profiles: AccountProfile[]
}

export interface AccountStatus {
  login: AccountLoginState
  nickname?: string
  uin?: number
  unread: number
}

export interface ControlStateSnapshot {
  accounts: AccountsState
  status: AccountStatus
  protocolVersion: number
  serverVersion: string
}

export interface AppInfoOption {
  id: string
  label: string
}

export interface SettingsView {
  uin: number | null
  signUrl: string
  hasSignToken: boolean
  appInfo: string
  appInfoOptions: AppInfoOption[]
}

export type QrCodeState = "waiting" | "scanned" | "expired" | "canceled"

export type LoginState
  = | { kind: "idle", withSession: boolean }
    | { kind: "unconfigured", message: string }
    | { kind: "logging-in", withSession: boolean }
    | { kind: "qrcode", image: string, url?: string, state: QrCodeState }
    | { kind: "online", self: { uin: number, nickname: string } }
    | { kind: "offline", reason: string, retryAt: number | null }
    | { kind: "failed", message: string, withSession: boolean }

export interface AddAccountInput {
  uin: number
  signUrl: string
  signToken?: string
  appInfo: string
}

export interface SettingsInput {
  signUrl: string
  signToken?: string
  appInfo: string
}

export interface ChatUpdate {
  type: string
  state?: LoginState
  [key: string]: unknown
}

export type Scene = "friend" | "group"

export interface Peer {
  scene: Scene
  uin: number
}

export interface Sender {
  uin: number
  name: string
}

export type MessageStatus = "sending" | "sent" | "failed" | "recalled"

export interface RecallOperator {
  uin: number
  name: string
  self: boolean
}

export interface MessageReaction {
  code: string
  type: number
  count: number
  isAdded: boolean
  sampleUins: number[]
}

export type ImageSubType = "normal" | "sticker"

export type ImageFormat = "png" | "jpeg" | "gif" | "webp" | "bmp" | "tiff"

export type Segment
  = | { type: "text", text: string }
    | { type: "mention", uin: number | null, name: string }
    | { type: "face", faceId: number, summary: string, isLarge: boolean }
    | { type: "reply", seq: number, senderUin: number, senderName: string | null, time: number, segments: Segment[] }
    | { type: "image", fileId: string, width: number, height: number, summary: string, subType?: ImageSubType }
    | { type: "record", fileId: string, duration: number }
    | { type: "video", fileId: string, thumbFileId?: string, duration: number, width: number, height: number }
    | { type: "file", fileId: string, name: string, size: number, hash: string | null }
    | { type: "forward", resId: string, title: string, preview: string[], summary: string }
    | { type: "market-face", url: string, summary: string }

export interface ChatMessage {
  id: number
  peer: Peer
  seq: number | null
  anchorSeq: number | null
  time: number
  sender: Sender
  segments: Segment[]
  status: MessageStatus
  outgoing: boolean
  recalledBy: RecallOperator | null
  reactions: MessageReaction[]
}

export interface Conversation {
  peer: Peer
  name: string
  summary: string
  time: number
  unread: number
  pinned: boolean
  muted: boolean
  assistant: boolean
  shielded: boolean
  atMeSeq: number
  replyMeSeq: number
  atAllSeq: number
  firstUnreadSeq?: number
}

export interface MessagePage {
  messages: ChatMessage[]
  hasMore: boolean
  nextCursor: number | null
}

export type OutgoingContentSegment
  = | { type: "text", text: string }
    | { type: "mention", uin: number | null, name: string }
    | { type: "face", faceId: number, isLarge?: boolean }

export interface GatewayStatusPayload {
  version: string
  mode: "managed" | "attach"
  dataDir: string
  server: {
    status: string
    url: string | null
    pid: number | null
    restartAttempt: number
    lastError: string | null
  }
  client: {
    url: string | null
    state: string | null
    health: { appVersion?: string, protocolVersion?: number } | null
    lastError: string | null
  }
  clients?: number
}
