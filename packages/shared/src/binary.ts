const BYTES_KEY = "$bytes"

function encodeBase64(bytes: Uint8Array): string {
  let binary = ""
  const step = 0x8000
  for (let index = 0; index < bytes.length; index += step)
    binary += String.fromCharCode(...bytes.subarray(index, index + step))
  return btoa(binary)
}

function decodeBase64(text: string): Uint8Array {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++)
    bytes[index] = binary.charCodeAt(index)
  return bytes
}

/** Recursively encodes Uint8Array values as `{ "$bytes": base64 }` for JSON transport. */
export function encodeBytes(value: unknown): unknown {
  if (value instanceof Uint8Array) {
    return {
      [BYTES_KEY]: encodeBase64(value),
    }
  }
  if (Array.isArray(value))
    return value.map(item => encodeBytes(item))
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>
    if (Object.keys(record).length === 1 && typeof record[BYTES_KEY] === "string")
      return { [BYTES_KEY]: record[BYTES_KEY] }
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(record))
      out[key] = encodeBytes(item)
    return out
  }
  return value
}

/** Recursively decodes `{ "$bytes": base64 }` objects back to Uint8Array. */
export function decodeBytes(value: unknown): unknown {
  if (Array.isArray(value))
    return value.map(item => decodeBytes(item))
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>
    const keys = Object.keys(record)
    if (keys.length === 1 && keys[0] === BYTES_KEY && typeof record[BYTES_KEY] === "string")
      return decodeBase64(record[BYTES_KEY])
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(record))
      out[key] = decodeBytes(item)
    return out
  }
  return value
}
