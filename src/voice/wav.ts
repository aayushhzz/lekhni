// K06 §2. Mic audio helpers. Recorded PCM is 16 kHz mono float. The WAV Blob lives for one call and is never stored (K06 §6).

export const STT_RATE = 16000;

/** Holds recorded PCM until a segment is cut. `take` empties the buffer, so audio is not kept after transcription. */
export class PcmBuffer {
  private chunks: Float32Array[] = [];
  private length = 0;

  push(chunk: Float32Array): void {
    this.chunks.push(chunk);
    this.length += chunk.length;
  }

  take(): Float32Array {
    const out = new Float32Array(this.length);
    let at = 0;
    for (const c of this.chunks) {
      out.set(c, at);
      at += c.length;
    }
    this.chunks = [];
    this.length = 0;
    return out;
  }

  get size(): number {
    return this.length;
  }
}

/** Linear resampling. Enough for speech going into the model; not for music. */
export function resampleLinear(pcm: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return pcm;
  const n = Math.floor((pcm.length * to) / from);
  const out = new Float32Array(n);
  const ratio = from / to;
  for (let i = 0; i < n; i++) {
    const x = i * ratio;
    const i0 = Math.floor(x);
    const i1 = Math.min(i0 + 1, pcm.length - 1);
    const f = x - i0;
    out[i] = pcm[i0] * (1 - f) + pcm[i1] * f;
  }
  return out;
}

/** 16-bit PCM mono WAV. */
export function encodeWav(pcm: Float32Array, rate: number = STT_RATE): Blob {
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(buf);
  const put = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  put(0, "RIFF");
  v.setUint32(4, 36 + pcm.length * 2, true);
  put(8, "WAVE");
  put(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  put(36, "data");
  v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: "audio/wav" });
}

/** Reads a 16-bit PCM WAV. Channels are averaged to mono. Throws on anything else. */
export function decodeWav(buf: ArrayBuffer): { rate: number; pcm: Float32Array } {
  const v = new DataView(buf);
  const tag = (o: number) => String.fromCharCode(...new Uint8Array(buf, o, 4));
  if (buf.byteLength < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("not a WAV file");
  let rate = 0;
  let channels = 0;
  let bits = 0;
  let dataAt = -1;
  let dataLen = 0;
  let o = 12;
  while (o + 8 <= buf.byteLength) {
    const id = tag(o);
    const size = v.getUint32(o + 4, true);
    if (id === "fmt ") {
      const fmt = v.getUint16(o + 8, true);
      if (fmt !== 1 && fmt !== 0xfffe) throw new Error("only PCM WAV is supported");
      channels = v.getUint16(o + 10, true);
      rate = v.getUint32(o + 12, true);
      bits = v.getUint16(o + 22, true);
    }
    if (id === "data") {
      dataAt = o + 8;
      dataLen = Math.min(size, buf.byteLength - dataAt);
      break;
    }
    o += 8 + size + (size & 1);
  }
  if (dataAt < 0 || rate === 0 || channels === 0) throw new Error("WAV has no fmt or data chunk");
  if (bits !== 16) throw new Error("only 16-bit WAV is supported");
  const frame = channels * 2;
  const n = Math.floor(dataLen / frame);
  const pcm = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let c = 0; c < channels; c++) s += v.getInt16(dataAt + i * frame + c * 2, true);
    pcm[i] = s / channels / 0x8000;
  }
  return { rate, pcm };
}
