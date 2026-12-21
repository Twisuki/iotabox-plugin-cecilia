import type { Context } from "@iotabox/types"
import type { ReactNode } from "react"
import type { GatewaySession } from "../lib/types"
import { useEffect, useState } from "react"
import styles from "../qq.module.css"

export function MediaImage({ ctx, session, fileId, summary }: Readonly<{
  ctx: Context
  session: GatewaySession
  fileId: string
  summary: string
}>): ReactNode {
  const [state, setState] = useState<{ fileId: string, src: string | null, failed: boolean } | null>(null)

  useEffect(() => {
    let disposed = false
    let objectUrl: string | null = null
    const load = async (): Promise<void> => {
      try {
        const base = session.httpUrl.replace(/\/+$/u, "")
        const response = await ctx.net.http.fetch(`${base}/media/image?fileId=${encodeURIComponent(fileId)}`, {
          headers: { authorization: `Bearer ${session.token}` },
          timeoutMs: 20_000,
          maxBytes: 64 * 1024 * 1024,
        })
        if (response.status !== 200)
          throw new Error(`HTTP ${response.status}`)
        const bytes = await response.arrayBuffer()
        const buffer = new ArrayBuffer(bytes.byteLength)
        new Uint8Array(buffer).set(bytes)
        const blob = new Blob([buffer], { type: response.headers["content-type"] ?? "application/octet-stream" })
        objectUrl = URL.createObjectURL(blob)
        if (!disposed)
          setState({ fileId, src: objectUrl, failed: false })
      }
      catch {
        if (!disposed)
          setState({ fileId, src: null, failed: true })
      }
    }
    void load()
    return () => {
      disposed = true
      if (objectUrl !== null)
        URL.revokeObjectURL(objectUrl)
    }
  }, [ctx, session, fileId])

  const current = state !== null && state.fileId === fileId
    ? state
    : null
  if (current?.failed === true)
    return <span className={styles.mediaFallback}>{summary || "[图片]"}</span>
  if (current?.src == null)
    return <span className={styles.mediaFallback}>[图片加载中]</span>
  return <img className={styles.messageImage} src={current.src} alt={summary} />
}
