import type { GatewayEventChannel } from "@iotabox-plugin-cecilia/shared"
import type { IncomingMessage, ServerResponse } from "node:http"
import type { CeciliaConnection } from "../connection"
import type { GatewayLogger } from "../logger"
import { join } from "node:path"
import { errorMessage, GatewayRpcError } from "../errors"
import { decodeSilkToWav } from "./audio"
import { parseBoolean, parsePositiveInt, requireQuery, respondError } from "./common"
import {
  cacheKey,
  fetchMediaBytes,
  fetchMediaToFile,
  readCacheFile,
  readFileHead,
  serveBytes,
  serveFile,
  sniffImageMime,
  sniffVideoMime,
  streamRemoteToResponse,
  writeCacheFile,
} from "./proxy"
import { handleUpload } from "./upload"

const MAX_IMAGE_BYTES = 64 * 1024 * 1024
const MAX_RECORD_BYTES = 10 * 1024 * 1024
const MAX_VIDEO_BYTES = 512 * 1024 * 1024

export interface MediaServiceOptions {
  dataDir: string
  connection: CeciliaConnection
  logger: GatewayLogger
  emit: (channel: GatewayEventChannel, frame: unknown) => void
}

export class MediaService {
  private readonly options: MediaServiceOptions
  private readonly cacheDir: string

  constructor(options: MediaServiceOptions) {
    this.options = options
    this.cacheDir = join(options.dataDir, "cache", "media")
  }

  async handle(request: IncomingMessage, response: ServerResponse, url: URL): Promise<boolean> {
    try {
      if (request.method === "GET" && url.pathname === "/media/image") {
        await this.serveImageCache(response, "image", "media.imageUrl", {
          fileId: requireQuery(url, "fileId"),
        }, MAX_IMAGE_BYTES)
        return true
      }
      if (request.method === "GET" && url.pathname === "/media/video-thumb") {
        const fileId = requireQuery(url, "fileId")
        const thumbFileId = url.searchParams.get("thumbFileId")?.trim() || undefined
        await this.serveImageCache(
          response,
          "video-thumb",
          "media.videoThumbnailUrl",
          {
            fileId,
            ...(thumbFileId !== undefined
              ? { thumbFileId }
              : {}),
          },
          MAX_IMAGE_BYTES,
        )
        return true
      }
      if (request.method === "GET" && url.pathname === "/media/record") {
        await this.serveRecord(response, requireQuery(url, "fileId"))
        return true
      }
      if (request.method === "GET" && url.pathname === "/media/video") {
        await this.serveVideo(response, requireQuery(url, "fileId"))
        return true
      }
      if (request.method === "GET" && url.pathname === "/files") {
        await this.serveFileProxy(response, url)
        return true
      }
      if (request.method === "POST" && url.pathname === "/upload") {
        await handleUpload(request, response, url, {
          connection: this.options.connection,
          logger: this.options.logger,
          emit: this.options.emit,
        })
        return true
      }
      return false
    }
    catch (error) {
      this.options.logger.warn("media", `request failed: ${url.pathname}`, errorMessage(error))
      respondError(response, error)
      return true
    }
  }

  private async resolveUrl(path: string, input: unknown): Promise<string> {
    const value = await this.options.connection.coreCall("query", path, input)
    if (typeof value !== "string" || value === "")
      throw new GatewayRpcError("EUNAVAILABLE", "无法解析媒体地址")
    return value
  }

  private async serveImageCache(
    response: ServerResponse,
    kind: string,
    corePath: string,
    input: Record<string, unknown>,
    maxBytes: number,
  ): Promise<void> {
    const cachePath = join(this.cacheDir, cacheKey(kind, JSON.stringify(input)))
    const cached = await readCacheFile(cachePath)
    if (cached !== null) {
      serveBytes(response, cached, sniffImageMime(cached, null))
      return
    }
    const remoteUrl = await this.resolveUrl(corePath, input)
    const { bytes, contentType } = await fetchMediaBytes(remoteUrl, maxBytes)
    await writeCacheFile(cachePath, bytes)
    serveBytes(response, bytes, sniffImageMime(bytes, contentType))
  }

  private async serveRecord(response: ServerResponse, fileId: string): Promise<void> {
    const cachePath = join(this.cacheDir, cacheKey("record", fileId))
    const cached = await readCacheFile(cachePath)
    if (cached !== null) {
      serveBytes(response, cached, "audio/wav")
      return
    }
    const remoteUrl = await this.resolveUrl("media.recordUrl", { fileId })
    const { bytes } = await fetchMediaBytes(remoteUrl, MAX_RECORD_BYTES)
    try {
      const wav = await decodeSilkToWav(bytes)
      await writeCacheFile(cachePath, wav)
      serveBytes(response, wav, "audio/wav")
    }
    catch (error) {
      this.options.logger.warn("media", `silk decode failed for ${fileId}`, errorMessage(error))
      serveBytes(response, bytes, "application/octet-stream", { "x-iotabox-silk-decoded": "false" })
    }
  }

  private async serveVideo(response: ServerResponse, fileId: string): Promise<void> {
    const cachePath = join(this.cacheDir, cacheKey("video", fileId))
    const cachedHead = await readFileHead(cachePath, 64)
    if (cachedHead !== null) {
      await serveFile(response, cachePath, sniffVideoMime(cachedHead, null))
      return
    }
    const remoteUrl = await this.resolveUrl("media.videoUrl", { fileId })
    const { head, contentType } = await fetchMediaToFile(remoteUrl, cachePath, MAX_VIDEO_BYTES)
    await serveFile(response, cachePath, sniffVideoMime(head, contentType))
  }

  private async serveFileProxy(response: ServerResponse, url: URL): Promise<void> {
    const scene = requireQuery(url, "peerScene")
    if (scene !== "friend" && scene !== "group")
      throw new GatewayRpcError("EINVAL", `invalid peerScene: ${scene}`)
    const peerUin = parsePositiveInt(requireQuery(url, "peerUin"), "peerUin")
    const fileId = requireQuery(url, "fileId")
    const hash = url.searchParams.get("hash")?.trim() || null
    const outgoing = parseBoolean(url.searchParams.get("outgoing"), false)
    const remoteUrl = await this.resolveUrl("media.fileUrl", {
      peer: { scene, uin: peerUin },
      fileId,
      hash,
      outgoing,
    })
    await streamRemoteToResponse(remoteUrl, response, {
      fileName: url.searchParams.get("fileName") ?? undefined,
    })
  }
}
