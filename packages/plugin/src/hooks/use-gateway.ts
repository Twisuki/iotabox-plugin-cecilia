import type { GatewayEventChannel } from "@iotabox-plugin-cecilia/shared"
import type { Context } from "@iotabox/types"
import type { GatewayClient } from "../lib/gateway-client"
import type { AccountsState, AccountStatus, AddAccountInput, ControlStateSnapshot, GatewayPaths, GatewaySession, GatewayStatusPayload, LoginState, SettingsInput, SettingsView } from "../lib/types"
import { useCallback, useEffect, useRef, useState } from "react"
import { connectGateway, waitForGatewayReady } from "../lib/gateway-client"
import { ensureGateway, isAbsoluteEntryPath, loadGatewayPaths, saveGatewayPaths } from "../lib/gateway-process"

const LOG_LIMIT = 20

export type GatewayPhase = "loading" | "needs-setup" | "starting" | "ready" | "error"

export interface GatewayController {
  phase: GatewayPhase
  error: string | null
  paths: GatewayPaths | null
  status: GatewayStatusPayload | null
  control: ControlStateSnapshot | null
  settings: SettingsView | null
  loginState: LoginState | null
  client: GatewayClient | null
  session: GatewaySession | null
  logs: string[]
  subscribe: (listener: (channel: GatewayEventChannel, frame: unknown) => void) => () => void
  submitPaths: (paths: GatewayPaths) => Promise<void>
  retry: () => void
  addAccount: (input: AddAccountInput) => Promise<void>
  switchAccount: (id: string) => Promise<void>
  saveSettings: (input: SettingsInput) => Promise<void>
  startLogin: () => Promise<void>
  resetLogin: () => Promise<void>
  logout: () => Promise<void>
}

interface ControlFrameRecord {
  kind?: unknown
  accounts?: unknown
  state?: unknown
  status?: unknown
}

function messageOf(error: unknown): string {
  return error instanceof Error
    ? error.message
    : String(error)
}

export function useGateway(ctx: Context): GatewayController {
  const [attempt, setAttempt] = useState(0)
  const [phase, setPhase] = useState<GatewayPhase>("loading")
  const [error, setError] = useState<string | null>(null)
  const [paths, setPaths] = useState<GatewayPaths | null>(null)
  const [status, setStatus] = useState<GatewayStatusPayload | null>(null)
  const [control, setControl] = useState<ControlStateSnapshot | null>(null)
  const [settings, setSettings] = useState<SettingsView | null>(null)
  const [loginState, setLoginState] = useState<LoginState | null>(null)
  const [client, setClient] = useState<GatewayClient | null>(null)
  const [session, setSession] = useState<GatewaySession | null>(null)
  const [logs, setLogs] = useState<string[]>([])
  const clientRef = useRef<GatewayClient | null>(null)
  const subscribersRef = useRef(new Set<(channel: GatewayEventChannel, frame: unknown) => void>())

  const appendLog = useCallback((line: string): void => {
    setLogs(prev => [
      ...prev.slice(-(LOG_LIMIT - 1)),
      line,
    ])
  }, [])

  const refreshWith = useCallback(async (client: GatewayClient): Promise<void> => {
    const [nextControl, nextSettings, nextLogin, nextStatus] = await Promise.all([
      client.controlState(),
      client.settings(),
      client.coreQuery<LoginState>("login.state"),
      client.status(),
    ])
    setControl(nextControl)
    setSettings(nextSettings)
    setLoginState(nextLogin)
    setStatus(nextStatus)
  }, [])

  useEffect(() => {
    let disposed = false
    const activeClient = (): GatewayClient | null => clientRef.current

    function handleControl(record: ControlFrameRecord): void {
      if (record.kind === "snapshot") {
        setControl(record as unknown as ControlStateSnapshot)
        return
      }
      if (record.kind === "accounts" && record.state !== undefined) {
        const accounts = record.state as AccountsState
        setControl(prev => prev === null
          ? prev
          : { ...prev, accounts })
        return
      }
      if (record.kind === "status" && record.status !== undefined) {
        const nextStatus = record.status as AccountStatus
        setControl(prev => prev === null
          ? prev
          : { ...prev, status: nextStatus })
      }
    }

    function handleEvent(channel: GatewayEventChannel, frame: unknown): void {
      for (const listener of [...subscribersRef.current]) {
        try {
          listener(channel, frame)
        }
        catch {
          // Event listener failures must not break the gateway state machine.
        }
      }
      if (typeof frame !== "object" || frame === null)
        return
      const record = frame as Record<string, unknown>
      if (channel === "control") {
        handleControl(record as ControlFrameRecord)
        return
      }
      if (channel === "gateway") {
        if (record.kind === "status" && record.status !== undefined)
          setStatus(record.status as GatewayStatusPayload)
        return
      }
      if (channel !== "updates")
        return
      if (record.kind === "data") {
        const update = record.update as { type?: unknown, state?: unknown } | null | undefined
        if (update?.type === "login" && typeof update.state === "object" && update.state !== null)
          setLoginState(update.state as LoginState)
        return
      }
      if (record.kind === "reset") {
        const client = activeClient()
        if (client !== null)
          void refreshWith(client).catch(() => undefined)
      }
    }

    async function bootstrap(): Promise<void> {
      setPhase("loading")
      setError(null)
      const stored = await loadGatewayPaths(ctx)
      if (disposed)
        return
      setPaths(stored)
      if (stored === null || !isAbsoluteEntryPath(stored.gatewayEntry) || !isAbsoluteEntryPath(stored.ceciliaEntry)) {
        setPhase("needs-setup")
        return
      }
      setPhase("starting")
      try {
        const session = await ensureGateway(ctx, stored, (line) => {
          if (!disposed)
            appendLog(line)
        }, ctx.self.signal)
        if (disposed)
          return
        setSession(session)
        const connected = await connectGateway(ctx, session, {
          onEvent: (channel, frame) => {
            if (!disposed)
              handleEvent(channel, frame)
          },
          onClose: (info) => {
            if (disposed)
              return
            setClient(null)
            setError(`gateway 连接已关闭 (${info.by})`)
            setPhase("error")
          },
        })
        if (disposed) {
          connected.close()
          return
        }
        clientRef.current = connected
        setClient(connected)
        const readyStatus = await waitForGatewayReady(connected)
        if (disposed)
          return
        await refreshWith(connected)
        if (!disposed) {
          setStatus(readyStatus)
          setPhase("ready")
        }
      }
      catch (bootstrapError) {
        if (!disposed) {
          setError(messageOf(bootstrapError))
          setPhase("error")
        }
      }
    }

    void bootstrap()
    return () => {
      disposed = true
      clientRef.current?.close()
      clientRef.current = null
      setClient(null)
      setSession(null)
    }
  }, [ctx, attempt, appendLog, refreshWith])

  const subscribe = useCallback((listener: (channel: GatewayEventChannel, frame: unknown) => void): (() => void) => {
    subscribersRef.current.add(listener)
    return () => {
      subscribersRef.current.delete(listener)
    }
  }, [])

  const withClient = async <T>(action: (client: GatewayClient) => Promise<T>): Promise<T> => {
    const client = clientRef.current
    if (client === null)
      throw new Error("gateway 尚未连接")
    return action(client)
  }

  const submitPaths = async (next: GatewayPaths): Promise<void> => {
    await saveGatewayPaths(ctx, next)
    setPaths(next)
    setError(null)
    setAttempt(value => value + 1)
  }

  const addAccount = async (input: AddAccountInput): Promise<void> => {
    await withClient(async (client) => {
      await client.addAccount(input)
      await refreshWith(client)
    })
  }

  const switchAccount = async (id: string): Promise<void> => {
    await withClient(async (client) => {
      await client.switchAccount(id)
      await refreshWith(client)
    })
  }

  const saveSettings = async (input: SettingsInput): Promise<void> => {
    await withClient(async (client) => {
      await client.updateSettings(input)
      await refreshWith(client)
    })
  }

  const startLogin = async (): Promise<void> => {
    await withClient(async (client) => {
      await client.coreMutation("login.start")
      await refreshWith(client)
    })
  }

  const resetLogin = async (): Promise<void> => {
    await withClient(async (client) => {
      await client.coreMutation("login.reset")
      await refreshWith(client)
    })
  }

  const logout = async (): Promise<void> => {
    await withClient(async (client) => {
      await client.coreMutation("login.logout")
      await refreshWith(client)
    })
  }

  return {
    phase,
    error,
    paths,
    status,
    control,
    settings,
    loginState,
    client,
    session,
    logs,
    subscribe,
    submitPaths,
    retry: () => {
      setError(null)
      setAttempt(value => value + 1)
    },
    addAccount,
    switchAccount,
    saveSettings,
    startLogin,
    resetLogin,
    logout,
  }
}
