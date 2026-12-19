// Adapted from Cecilia (https://github.com/Wesley-Young/Cecilia), GPL-3.0-only.
// Original control-plane protocol by Wei FeiYang and Cecilia contributors.

import { decodeCbor } from "./cbor"
import { maxH2FrameBytes } from "./h2-protocol"

export const h2ControlStatePath = "/api/control/state"
export const h2ControlAddAccountPath = "/api/control/accounts/add"
export const h2ControlSwitchAccountPath = "/api/control/accounts/switch"
export const h2ControlRemoveAccountPath = "/api/control/accounts/remove"
export const h2ControlEventsPath = "/api/control/events"

export type ControlErrorCode
  = | "BAD_REQUEST"
    | "UNAUTHORIZED"
    | "NOT_FOUND"
    | "CONFLICT"
    | "PRECONDITION_FAILED"
    | "INTERNAL_SERVER_ERROR"

export type ControlResponse<T> = { ok: true, data: T } | { ok: false, code: ControlErrorCode, message: string }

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

export type AccountLoginState = "online" | "offline" | "logging-in" | "logged-out"

export interface AccountStatus {
  login: AccountLoginState
  nickname?: string | undefined
  uin?: number | undefined
  unread: number
}

export interface ControlStateSnapshot {
  accounts: AccountsState
  status: AccountStatus
  protocolVersion: number
  serverVersion: string
}

export interface AddAccountInput {
  uin: number
  signUrl: string
  signToken?: string | undefined
  copySignTokenFrom?: string | undefined
  appInfo: string
}

export interface ControlAccountIdPayload {
  id: string
}

export type ControlStreamFrame
  = | { kind: "snapshot", accounts: AccountsState, status: AccountStatus, protocolVersion: number, serverVersion: string }
    | { kind: "accounts", state: AccountsState }
    | { kind: "status", status: AccountStatus }
    | { kind: "alert", alert: unknown }
    | { kind: "alert-dismiss", dismiss: unknown }
    | { kind: "ping" }

export class ControlFrameDecoder {
  private readonly chunks: Uint8Array[] = []
  private buffered = 0

  push(chunk: Uint8Array): ControlStreamFrame[] {
    if (chunk.byteLength > 0) {
      this.chunks.push(chunk)
      this.buffered += chunk.byteLength
    }
    const frames: ControlStreamFrame[] = []
    while (this.buffered >= 4) {
      const length = this.peekUint32()
      if (length > maxH2FrameBytes)
        throw new RangeError(`Incoming control frame exceeds limit (${length} bytes)`)
      if (this.buffered < 4 + length)
        break
      frames.push(decodeCbor(this.consume(4, length)) as ControlStreamFrame)
    }
    return frames
  }

  private peekUint32(): number {
    const header = new Uint8Array(4)
    let copied = 0
    for (const chunk of this.chunks) {
      const take = Math.min(4 - copied, chunk.byteLength)
      header.set(chunk.subarray(0, take), copied)
      copied += take
      if (copied === 4)
        break
    }
    return new DataView(header.buffer).getUint32(0, false)
  }

  private consume(skip: number, length: number): Uint8Array {
    let left = skip
    while (left > 0) {
      const first = this.chunks[0]
      if (!first)
        throw new RangeError("Control frame buffer underflow")
      if (first.byteLength <= left) {
        left -= first.byteLength
        this.chunks.shift()
      }
      else {
        this.chunks[0] = first.subarray(left)
        left = 0
      }
    }
    this.buffered -= skip

    const out = new Uint8Array(length)
    let offset = 0
    while (offset < length) {
      const first = this.chunks[0]
      if (!first)
        throw new RangeError("Control frame buffer underflow")
      const remaining = length - offset
      if (first.byteLength <= remaining) {
        out.set(first, offset)
        offset += first.byteLength
        this.chunks.shift()
      }
      else {
        out.set(first.subarray(0, remaining), offset)
        this.chunks[0] = first.subarray(remaining)
        offset += remaining
      }
    }
    this.buffered -= length
    return out
  }
}
