import { decode as decodeSilk } from "silk-wasm"

const SILK_SAMPLE_RATE = 24_000

const TENCENT_SILK_HEADER = [
  0x02,
  0x23,
  0x21,
  0x53,
  0x49,
  0x4C,
  0x4B,
  0x5F,
  0x56,
  0x33,
] as const

export function isTencentSilk(data: Uint8Array): boolean {
  if (data.byteLength <= TENCENT_SILK_HEADER.length)
    return false
  return TENCENT_SILK_HEADER.every((byte, index) => data[index] === byte)
}

export function encodeWav(pcmS16Le: Uint8Array, sampleRate: number): Uint8Array {
  const dataSize = pcmS16Le.byteLength
  const wav = new Uint8Array(44 + dataSize)
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
  view.setUint32(0, 0x52494646, false)
  view.setUint32(4, 36 + dataSize, true)
  view.setUint32(8, 0x57415645, false)
  view.setUint32(12, 0x666D7420, false)
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  view.setUint32(36, 0x64617461, false)
  view.setUint32(40, dataSize, true)
  wav.set(pcmS16Le, 44)
  return wav
}

export async function decodeSilkToWav(raw: Uint8Array): Promise<Uint8Array> {
  if (!isTencentSilk(raw))
    throw new Error("unsupported voice payload")
  const decoded = await decodeSilk(raw, SILK_SAMPLE_RATE)
  if (decoded.data.byteLength === 0)
    throw new Error("decoded SILK buffer is empty")
  return encodeWav(decoded.data, SILK_SAMPLE_RATE)
}
