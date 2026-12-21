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
