import type { ServerResponse } from "node:http"
import { Buffer } from "node:buffer"
import { createHash, randomBytes } from "node:crypto"
import { createReadStream } from "node:fs"
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import { dirname } from "node:path"
import { errorMessage, GatewayRpcError } from "../errors"

const FETCH_TIMEOUT_MS = 30_000

function validateHttpUrl(rawUrl: string): URL {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  }
  catch {
    throw new GatewayRpcError("EUNAVAILABLE", "无效的媒体地址")
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
    throw new GatewayRpcError("EUNAVAILABLE", `不支持的媒体地址协议: ${parsed.protocol}`)
  return parsed
}

function decodeDataUrl(raw: string): { bytes: Uint8Array, contentType: string | null } {
  const match = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(raw)
  if (match === null || match[2] !== ";base64")
    throw new GatewayRpcError("BAD_REQUEST", "无效的 data URL")
  return {
    bytes: new Uint8Array(Buffer.from(match[3] ?? "", "base64")),
    contentType: match[1] ? match[1] : null,
  }
}

export function cacheKey(kind: string, key: string): string {
  return `${kind}-${createHash("sha256").update(key).digest("hex")}`
}

export async function readCacheFile(path: string): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await readFile(path))
  }
  catch {
    return null
  }
}

export async function readFileHead(path: string, length: number): Promise<Uint8Array | null> {
  try {
    const info = await stat(path)
    if (!info.isFile() || info.size === 0)
      return null
    const handle = await open(path, "r")
    try {
      const buffer = new Uint8Array(Math.min(length, info.size))
      const { bytesRead } = await handle.read(buffer, 0, buffer.byteLength, 0)
      return buffer.subarray(0, bytesRead)
    }
    finally {
      await handle.close()
    }
  }
  catch {
    return null
  }
}

export async function writeCacheFile(path: string, bytes: Uint8Array): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const tmpPath = `${path}.tmp-${randomBytes(4).toString("hex")}`
  try {
    await writeFile(tmpPath, bytes)
    await rename(tmpPath, path)
  }
  catch (error) {
    await rm(tmpPath, { force: true }).catch(() => undefined)
    throw error
  }
}

export async function fetchMediaBytes(rawUrl: string, maxBytes: number): Promise<{ bytes: Uint8Array, contentType: string | null }> {
  if (rawUrl.startsWith("data:")) {
    const decoded = decodeDataUrl(rawUrl)
    if (decoded.bytes.byteLength > maxBytes)
      throw new GatewayRpcError("BAD_REQUEST", "媒体文件过大")
    return decoded
  }

  const url = validateHttpUrl(rawUrl)
  let response: Response
  try {
    response = await fetch(url.href, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
  }
  catch (error) {
    throw new GatewayRpcError("EUNAVAILABLE", `媒体下载失败: ${errorMessage(error)}`)
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw new GatewayRpcError("EUNAVAILABLE", `媒体下载失败: HTTP ${response.status}`)
  }
  const headerLength = Number(response.headers.get("content-length"))
  if (Number.isFinite(headerLength) && headerLength > maxBytes) {
    await response.body?.cancel().catch(() => undefined)
    throw new GatewayRpcError("BAD_REQUEST", "媒体文件过大")
  }

  const chunks: Uint8Array[] = []
  let total = 0
  if (response.body !== null) {
    try {
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        total += chunk.byteLength
        if (total > maxBytes)
          throw new GatewayRpcError("BAD_REQUEST", "媒体文件过大")
        chunks.push(chunk)
      }
    }
    catch (error) {
      if (error instanceof GatewayRpcError)
        throw error
      throw new GatewayRpcError("EUNAVAILABLE", `媒体下载中断: ${errorMessage(error)}`)
    }
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return {
    bytes,
    contentType: response.headers.get("content-type"),
  }
}

export async function fetchMediaToFile(rawUrl: string, finalPath: string, maxBytes: number): Promise<{ head: Uint8Array, contentType: string | null }> {
  if (rawUrl.startsWith("data:")) {
    const decoded = decodeDataUrl(rawUrl)
    if (decoded.bytes.byteLength > maxBytes)
      throw new GatewayRpcError("BAD_REQUEST", "媒体文件过大")
    await writeCacheFile(finalPath, decoded.bytes)
    return {
      head: decoded.bytes.subarray(0, 64),
      contentType: decoded.contentType,
    }
  }

  const url = validateHttpUrl(rawUrl)
  let response: Response
  try {
    response = await fetch(url.href, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
  }
  catch (error) {
    throw new GatewayRpcError("EUNAVAILABLE", `媒体下载失败: ${errorMessage(error)}`)
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw new GatewayRpcError("EUNAVAILABLE", `媒体下载失败: HTTP ${response.status}`)
  }
  const headerLength = Number(response.headers.get("content-length"))
  if (Number.isFinite(headerLength) && headerLength > maxBytes) {
    await response.body?.cancel().catch(() => undefined)
    throw new GatewayRpcError("BAD_REQUEST", "媒体文件过大")
  }

  await mkdir(dirname(finalPath), { recursive: true })
  const tmpPath = `${finalPath}.tmp-${randomBytes(4).toString("hex")}`
  const handle = await open(tmpPath, "w")
  try {
    let total = 0
    const headChunks: Uint8Array[] = []
    let headLength = 0
    if (response.body !== null) {
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        total += chunk.byteLength
        if (total > maxBytes)
          throw new GatewayRpcError("BAD_REQUEST", "媒体文件过大")
        if (headLength < 64) {
          const take = Math.min(64 - headLength, chunk.byteLength)
          headChunks.push(chunk.subarray(0, take))
          headLength += take
        }
        await handle.write(chunk)
      }
    }
    await handle.close()
    await rename(tmpPath, finalPath)
    const head = new Uint8Array(headLength)
    let offset = 0
    for (const chunk of headChunks) {
      head.set(chunk, offset)
      offset += chunk.byteLength
    }
    return {
      head,
      contentType: response.headers.get("content-type"),
    }
  }
  catch (error) {
    await handle.close().catch(() => undefined)
    await rm(tmpPath, { force: true }).catch(() => undefined)
    if (error instanceof GatewayRpcError)
      throw error
    throw new GatewayRpcError("EUNAVAILABLE", `媒体下载中断: ${errorMessage(error)}`)
  }
}

export function sniffImageMime(bytes: Uint8Array, headerContentType: string | null): string {
  if (bytes.byteLength >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47)
    return "image/png"
  if (bytes.byteLength >= 3 && bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF)
    return "image/jpeg"
  if (bytes.byteLength >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46)
    return "image/gif"
  if (bytes.byteLength >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return "image/webp"
  }
  if (bytes.byteLength >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4D)
    return "image/bmp"
  const normalized = headerContentType?.split(";")[0]?.trim().toLowerCase()
  if (normalized?.startsWith("image/"))
    return normalized
  return "application/octet-stream"
}

export function sniffVideoMime(head: Uint8Array, headerContentType: string | null): string {
  if (head.byteLength >= 4 && head[0] === 0x1A && head[1] === 0x45 && head[2] === 0xDF && head[3] === 0xA3) {
    return Buffer.from(head.subarray(0, Math.min(head.byteLength, 64))).toString("latin1").includes("webm")
      ? "video/webm"
      : "video/x-matroska"
  }
  if (head.byteLength >= 12 && head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70) {
    const brand = Buffer.from(head.subarray(8, 12)).toString("ascii")
    return brand === "qt  "
      ? "video/quicktime"
      : "video/mp4"
  }
  const normalized = headerContentType?.split(";")[0]?.trim().toLowerCase()
  if (normalized?.startsWith("video/"))
    return normalized
  return "video/mp4"
}

export function serveBytes(
  response: ServerResponse,
  bytes: Uint8Array,
  contentType: string,
  extraHeaders: Record<string, string> = {},
): void {
  response.writeHead(200, {
    "content-type": contentType,
    "content-length": String(bytes.byteLength),
    "cache-control": "private, max-age=300",
    ...extraHeaders,
  })
  response.end(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength))
}

export async function serveFile(response: ServerResponse, path: string, contentType: string): Promise<void> {
  const info = await stat(path)
  response.writeHead(200, {
    "content-type": contentType,
    "content-length": String(info.size),
    "cache-control": "private, max-age=300",
  })
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(path)
    stream.once("error", reject)
    response.once("close", resolve)
    stream.pipe(response)
  })
}

export async function streamRemoteToResponse(
  rawUrl: string,
  response: ServerResponse,
  options: { fileName?: string | undefined } = {},
): Promise<void> {
  if (rawUrl.startsWith("data:")) {
    const decoded = decodeDataUrl(rawUrl)
    serveBytes(response, decoded.bytes, decoded.contentType ?? "application/octet-stream")
    return
  }
  const url = validateHttpUrl(rawUrl)
  let upstream: Response
  try {
    upstream = await fetch(url.href, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
  }
  catch (error) {
    throw new GatewayRpcError("EUNAVAILABLE", `文件下载失败: ${errorMessage(error)}`)
  }
  if (!upstream.ok || upstream.body === null) {
    await upstream.body?.cancel().catch(() => undefined)
    throw new GatewayRpcError("EUNAVAILABLE", `文件下载失败: HTTP ${upstream.status}`)
  }

  const headers: Record<string, string> = {
    "content-type": upstream.headers.get("content-type") ?? "application/octet-stream",
    "cache-control": "no-store",
  }
  const length = upstream.headers.get("content-length")
  if (length !== null)
    headers["content-length"] = length
  if (options.fileName !== undefined)
    headers["content-disposition"] = `attachment; filename*=UTF-8''${encodeURIComponent(options.fileName)}`
  response.writeHead(200, headers)

  try {
    for await (const chunk of upstream.body as unknown as AsyncIterable<Uint8Array>) {
      const ok = response.write(chunk)
      if (!ok) {
        await new Promise<void>((resolve) => {
          response.once("drain", resolve)
          response.once("close", resolve)
        })
      }
    }
    response.end()
  }
  catch (error) {
    response.destroy(error instanceof Error
      ? error
      : new Error(String(error)))
  }
}
