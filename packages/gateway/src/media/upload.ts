import type { GatewayEventChannel } from "@iotabox-plugin-cecilia/shared"
import type { IncomingMessage, ServerResponse } from "node:http"
import type { CeciliaConnection } from "../connection"
import type { GatewayLogger } from "../logger"
import { Buffer } from "node:buffer"
import { GatewayRpcError } from "../errors"
import { normalizeCoreError, parsePositiveInt, requireQuery, respondJson } from "./common"

const MAX_UPLOAD_CHUNK_BYTES = 2 * 1024 * 1024

export interface UploadRouteOptions {
  connection: CeciliaConnection
  logger: GatewayLogger
  emit: (channel: GatewayEventChannel, frame: unknown) => void
}

interface UploadBeginResult {
  uploadId?: unknown
}

interface UploadFinishEvent {
  type?: unknown
  uploaded?: unknown
  total?: unknown
  fileId?: unknown
}

function finishUpload(options: UploadRouteOptions, uploadId: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let settled = false
    let unsubscribe: (() => void) | undefined
    const finish = (fn: () => void): void => {
      if (settled)
        return
      settled = true
      unsubscribe?.()
      fn()
    }
    unsubscribe = options.connection.subscribeCore("media.finishFileUpload", { uploadId }, {
      onData: (data) => {
        const event = data as UploadFinishEvent
        if (event.type === "progress") {
          options.emit("upload", {
            uploadId,
            type: "progress",
            uploaded: event.uploaded,
            total: event.total,
          })
          return
        }
        if (event.type === "done" && typeof event.fileId === "string") {
          finish(() => {
            options.emit("upload", { uploadId, type: "done", fileId: event.fileId })
            resolve(event.fileId as string)
          })
        }
      },
      onError: error => finish(() => reject(normalizeCoreError(error))),
      onReset: () => finish(() => reject(new GatewayRpcError("EUNAVAILABLE", "上传状态已重置"))),
      onStopped: () => finish(() => reject(new GatewayRpcError("EUNAVAILABLE", "上传结束但没有返回文件 ID"))),
    })
    if (settled)
      unsubscribe()
  })
}

export async function handleUpload(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  options: UploadRouteOptions,
): Promise<void> {
  const scene = requireQuery(url, "peerScene")
  if (scene !== "friend" && scene !== "group")
    throw new GatewayRpcError("EINVAL", `invalid peerScene: ${scene}`)
  const peerUin = parsePositiveInt(requireQuery(url, "peerUin"), "peerUin")
  const fileName = requireQuery(url, "fileName").trim()
  const size = parsePositiveInt(requireQuery(url, "size"), "size")
  const folderId = url.searchParams.get("folderId")?.trim() || undefined

  const begun = await options.connection.coreCall("mutation", "media.beginFileUpload", {
    peer: { scene, uin: peerUin },
    fileName,
    size,
    ...(folderId !== undefined
      ? { folderId }
      : {}),
  }) as UploadBeginResult
  const uploadId = begun.uploadId
  if (typeof uploadId !== "string" || uploadId === "")
    throw new GatewayRpcError("EUNAVAILABLE", "上传任务创建失败")

  let pending: Buffer = Buffer.alloc(0)
  let total = 0
  const appendChunk = async (bytes: Uint8Array): Promise<void> => {
    await options.connection.coreCall("mutation", "media.appendFileChunk", { uploadId, chunk: bytes })
  }

  try {
    for await (const raw of request) {
      const chunk = Buffer.isBuffer(raw)
        ? raw
        : Buffer.from(raw as Uint8Array)
      total += chunk.byteLength
      if (total > size)
        throw new GatewayRpcError("BAD_REQUEST", "上传数据超出声明的文件大小")
      pending = pending.byteLength === 0
        ? chunk
        : Buffer.concat([pending, chunk])
      while (pending.byteLength >= MAX_UPLOAD_CHUNK_BYTES) {
        const slice = new Uint8Array(pending.subarray(0, MAX_UPLOAD_CHUNK_BYTES))
        await appendChunk(slice)
        pending = pending.subarray(MAX_UPLOAD_CHUNK_BYTES)
      }
    }
    if (total !== size)
      throw new GatewayRpcError("BAD_REQUEST", "文件数据不完整")
    if (pending.byteLength > 0)
      await appendChunk(new Uint8Array(pending))
  }
  catch (error) {
    await options.connection.coreCall("mutation", "media.abortFileUpload", { uploadId }).catch(() => undefined)
    throw error
  }

  const fileId = await finishUpload(options, uploadId)
  respondJson(response, 200, { fileId })
}
