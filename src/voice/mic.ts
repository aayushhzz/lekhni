// K06 §2, §8. Browser microphone capture. Opens the mic, reports a level for each audio block, and hands out the
// recorded PCM when asked. Nothing is written to storage. The audio buffer is emptied on every take and on close.
import { PcmBuffer, resampleLinear, STT_RATE } from "./wav";

export interface MicCapture {
  /** 16 kHz mono PCM recorded since the last take. Empties the buffer. */
  take(): Float32Array;
  /** Releases the microphone and drops any audio still buffered. */
  close(): void;
}

/** True when the browser can capture audio for the local model. */
export function micSupported(): boolean {
  return typeof navigator !== "undefined"
    && typeof navigator.mediaDevices?.getUserMedia === "function"
    && typeof AudioContext !== "undefined";
}

/** Throws when the permission is refused or no microphone exists. The caller shows a visible message. */
export async function openMic(onLevel: (rms: number) => void): Promise<MicCapture> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });
  const ctx = new AudioContext();
  if (ctx.state === "suspended") await ctx.resume();
  const source = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(4096, 1, 1);
  const silent = ctx.createGain();
  silent.gain.value = 0; // ScriptProcessor needs a destination; a muted one avoids playing the mic back.
  const buf = new PcmBuffer();
  proc.onaudioprocess = (e) => {
    const data = new Float32Array(e.inputBuffer.getChannelData(0));
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
    onLevel(Math.sqrt(sum / data.length));
    buf.push(data);
  };
  source.connect(proc);
  proc.connect(silent);
  silent.connect(ctx.destination);
  return {
    take: () => resampleLinear(buf.take(), ctx.sampleRate, STT_RATE),
    close: () => {
      proc.onaudioprocess = null;
      proc.disconnect();
      source.disconnect();
      silent.disconnect();
      for (const t of stream.getTracks()) t.stop();
      buf.take();
      void ctx.close();
    },
  };
}
