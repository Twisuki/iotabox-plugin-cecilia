import type { GatewayEventChannel } from "@iotabox-plugin-cecilia/shared"
import type { GatewayClient } from "../lib/gateway-client"
import type { ChatMessage, ChatUpdate, Conversation, Peer } from "../lib/types"
import { useCallback, useEffect, useRef, useState } from "react"
import { mergeMessages, samePeer, sortConversations, upsertConversation, upsertMessage } from "../lib/chat-utils"

export interface ChatController {
  conversations: Conversation[]
  activePeer: Peer | null
  messages: ChatMessage[]
  loadingConversations: boolean
  loadingMessages: boolean
  loadingOlder: boolean
  hasOlder: boolean
  sending: boolean
  error: string | null
  unreadTotal: number
  selectPeer: (peer: Peer) => void
  loadOlder: () => Promise<void>
  sendText: (text: string) => Promise<boolean>
}

function messageOf(error: unknown): string {
  return error instanceof Error
    ? error.message
    : String(error)
}

export function useChat(client: GatewayClient | null, subscribe: (listener: (channel: GatewayEventChannel, frame: unknown) => void) => () => void): ChatController {
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [activePeer, setActivePeer] = useState<Peer | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [loadingConversations, setLoadingConversations] = useState(false)
  const [loadingMessages, setLoadingMessages] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [hasOlder, setHasOlder] = useState(false)
  const [olderCursor, setOlderCursor] = useState<number | null>(null)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const activePeerRef = useRef<Peer | null>(null)
  const historySeqRef = useRef(0)
  const clientRef = useRef<GatewayClient | null>(client)

  useEffect(() => {
    clientRef.current = client
  }, [client])

  const loadConversations = useCallback(async (target: GatewayClient): Promise<void> => {
    setLoadingConversations(true)
    try {
      const list = await target.conversations()
      setConversations(sortConversations(list))
      setError(null)
    }
    catch (loadError) {
      setError(messageOf(loadError))
    }
    finally {
      setLoadingConversations(false)
    }
  }, [])

  const loadHistory = useCallback(async (target: GatewayClient, peer: Peer): Promise<void> => {
    const seq = historySeqRef.current + 1
    historySeqRef.current = seq
    setLoadingMessages(true)
    try {
      const page = await target.history(peer)
      if (seq !== historySeqRef.current)
        return
      setMessages(page.messages)
      setHasOlder(page.hasMore)
      setOlderCursor(page.nextCursor)
      setError(null)
    }
    catch (loadError) {
      if (seq !== historySeqRef.current)
        return
      setError(messageOf(loadError))
      setMessages([])
      setHasOlder(false)
      setOlderCursor(null)
    }
    finally {
      if (seq === historySeqRef.current)
        setLoadingMessages(false)
    }
  }, [])

  useEffect(() => {
    if (client !== null)
      void loadConversations(client)
  }, [client, loadConversations])

  useEffect(() => {
    if (client === null)
      return
    return subscribe((channel, frame) => {
      if (channel !== "updates" || typeof frame !== "object" || frame === null)
        return
      const record = frame as Record<string, unknown>
      if (record.kind === "reset") {
        void loadConversations(client)
        const active = activePeerRef.current
        if (active !== null)
          void loadHistory(client, active)
        return
      }
      if (record.kind !== "data")
        return
      const update = record.update as ChatUpdate | undefined
      if (update === undefined)
        return
      if (update.type === "conversation" && update.conversation !== undefined) {
        const conversation = update.conversation as Conversation
        setConversations(prev => upsertConversation(prev, conversation))
        return
      }
      if (update.type === "conversation-deleted" && update.peer !== undefined) {
        const peer = update.peer as Peer
        setConversations(prev => prev.filter(item => !samePeer(item.peer, peer)))
        if (activePeerRef.current !== null && samePeer(activePeerRef.current, peer)) {
          activePeerRef.current = null
          setActivePeer(null)
          setMessages([])
        }
        return
      }
      if (update.type === "message" && update.message !== undefined) {
        const message = update.message as ChatMessage
        const active = activePeerRef.current
        if (active !== null && samePeer(active, message.peer))
          setMessages(prev => upsertMessage(prev, message))
        return
      }
      if (update.type === "message-deleted") {
        const peer = update.peer as Peer | undefined
        const id = update.id
        const active = activePeerRef.current
        if (peer !== undefined && active !== null && samePeer(peer, active))
          setMessages(prev => prev.filter(item => item.id !== id))
        return
      }
      if (update.type === "messages-synced") {
        const peers = update.peers as Peer[] | undefined
        const active = activePeerRef.current
        if (Array.isArray(peers) && active !== null && peers.some(peer => samePeer(peer, active)))
          void loadHistory(client, active)
      }
    })
  }, [
    client,
    subscribe,
    loadConversations,
    loadHistory,
  ])

  const selectPeer = (peer: Peer): void => {
    activePeerRef.current = peer
    setActivePeer(peer)
    setConversations(prev => prev.map(item => samePeer(item.peer, peer)
      ? { ...item, unread: 0 }
      : item))
    const current = clientRef.current
    if (current === null)
      return
    void loadHistory(current, peer)
    void current.markRead(peer).catch(() => undefined)
  }

  const loadOlder = async (): Promise<void> => {
    const current = clientRef.current
    const peer = activePeerRef.current
    if (current === null || peer === null || olderCursor === null || loadingOlder)
      return
    setLoadingOlder(true)
    try {
      const page = await current.history(peer, olderCursor)
      setMessages(prev => mergeMessages(page.messages, prev))
      setHasOlder(page.hasMore)
      setOlderCursor(page.nextCursor)
    }
    catch (loadError) {
      setError(messageOf(loadError))
    }
    finally {
      setLoadingOlder(false)
    }
  }

  const sendText = async (text: string): Promise<boolean> => {
    const content = text.trim()
    const current = clientRef.current
    const peer = activePeerRef.current
    if (content === "" || current === null || peer === null)
      return false
    setSending(true)
    setError(null)
    try {
      const message = await current.send(peer, [
        { type: "text", text: content },
      ])
      setMessages(prev => upsertMessage(prev, message))
      return true
    }
    catch (sendError) {
      setError(messageOf(sendError))
      return false
    }
    finally {
      setSending(false)
    }
  }

  const unreadTotal = conversations.reduce((sum, item) => sum + item.unread, 0)

  return {
    conversations,
    activePeer,
    messages,
    loadingConversations,
    loadingMessages,
    loadingOlder,
    hasOlder,
    sending,
    error,
    unreadTotal,
    selectPeer,
    loadOlder,
    sendText,
  }
}
