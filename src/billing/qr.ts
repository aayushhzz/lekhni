// Minimal, zero-dependency QR Code SVG generator (Byte mode, EC Level L, Versions 1–8).
// Used for rendering offline UPI payment QR codes on bills without external network calls or packages.

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    EXP[i + 255] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

function rsGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGenerator(ecLen);
  const res = new Uint8Array(data.length + ecLen);
  res.set(data);
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef === 0) continue;
    for (let j = 0; j < gen.length; j++) {
      res[i + j] ^= gfMul(gen[j], coef);
    }
  }
  return res.slice(data.length);
}

interface VersionSpec {
  version: number;
  dataBytes: number;
  ecPerBlock: number;
  blocks: number;
  align: number[];
}

// EC Level L specifications for QR Versions 1..8 (single or uniform blocks)
const VERSIONS: VersionSpec[] = [
  { version: 1, dataBytes: 19, ecPerBlock: 7, blocks: 1, align: [] },
  { version: 2, dataBytes: 34, ecPerBlock: 10, blocks: 1, align: [6, 18] },
  { version: 3, dataBytes: 55, ecPerBlock: 15, blocks: 1, align: [6, 22] },
  { version: 4, dataBytes: 80, ecPerBlock: 20, blocks: 1, align: [6, 26] },
  { version: 5, dataBytes: 108, ecPerBlock: 26, blocks: 1, align: [6, 30] },
  { version: 6, dataBytes: 136, ecPerBlock: 18, blocks: 2, align: [6, 34] },
  { version: 7, dataBytes: 156, ecPerBlock: 20, blocks: 2, align: [6, 22, 38] },
  { version: 8, dataBytes: 194, ecPerBlock: 24, blocks: 2, align: [6, 24, 42] },
];

function pickVersion(byteLen: number): VersionSpec {
  for (const spec of VERSIONS) {
    // 4-bit mode + 8-bit length (for V1-V9) + payload + 4-bit terminator
    const cap = spec.dataBytes - 2;
    if (byteLen <= cap) return spec;
  }
  throw new RangeError(`QR payload too long (${byteLen} bytes)`);
}

function encodeCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);
  const totalDataBits = spec.dataBytes * 8;
  const term = Math.min(4, totalDataBits - bits.length);
  pushBits(0, term);
  while (bits.length % 8 !== 0) bits.push(0);
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (bits.length < totalDataBits) {
    pushBits(padBytes[padIdx % 2], 8);
    padIdx++;
  }
  const data = new Uint8Array(spec.dataBytes);
  for (let i = 0; i < spec.dataBytes; i++) {
    let v = 0;
    for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b];
    data[i] = v;
  }

  const blockDataLen = Math.floor(spec.dataBytes / spec.blocks);
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  for (let b = 0; b < spec.blocks; b++) {
    const slice = data.slice(b * blockDataLen, (b + 1) * blockDataLen);
    dataBlocks.push(slice);
    ecBlocks.push(rsRemainder(slice, spec.ecPerBlock));
  }

  const out = new Uint8Array(spec.dataBytes + spec.blocks * spec.ecPerBlock);
  let k = 0;
  for (let i = 0; i < blockDataLen; i++) {
    for (let b = 0; b < spec.blocks; b++) out[k++] = dataBlocks[b][i];
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) out[k++] = ecBlocks[b][i];
  }
  return out;
}

function formatBits(mask: number): number {
  // EC Level L = 01
  const data = (0b01 << 3) | mask;
  let rem = data << 10;
  const poly = 0b10100110111;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) rem ^= poly << (i - 10);
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

function buildMatrix(codewords: Uint8Array, spec: VersionSpec): { size: number; modules: Uint8Array } {
  const size = spec.version * 4 + 17;
  const modules = new Uint8Array(size * size);
  const isFunc = new Uint8Array(size * size);

  const set = (r: number, c: number, dark: boolean, func = true) => {
    modules[r * size + c] = dark ? 1 : 0;
    if (func) isFunc[r * size + c] = 1;
  };

  const drawFinder = (r0: number, c0: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const border = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        set(r, c, inOuter && (border || inner));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  for (let i = 8; i < size - 8; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  set(size - 8, 8, true);

  for (const r0 of spec.align) {
    for (const c0 of spec.align) {
      if (isFunc[r0 * size + c0]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          set(r0 + dr, c0 + dc, dark);
        }
      }
    }
  }

  // Reserve format info cells
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      isFunc[8 * size + i] = 1;
      isFunc[i * size + 8] = 1;
    }
  }
  for (let i = 0; i < 8; i++) isFunc[8 * size + (size - 1 - i)] = 1;
  for (let i = 0; i < 7; i++) isFunc[(size - 1 - i) * size + 8] = 1;

  // Version info for V7+
  if (spec.version >= 7) {
    let rem = spec.version << 12;
    const poly = 0b1111100100101;
    for (let i = 17; i >= 12; i--) {
      if ((rem >> i) & 1) rem ^= poly << (i - 12);
    }
    const bits = (spec.version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(b, a, dark);
      set(a, b, dark);
    }
  }

  // Place data bits in zig-zag
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      const upward = ((right + 1) & 2) === 0;
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (isFunc[r * size + c]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          dark = ((codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx++;
        }
        modules[r * size + c] = dark ? 1 : 0;
      }
    }
  }

  // Pick lowest-penalty mask (0..7)
  const maskFn = [
    (r: number, c: number) => (r + c) % 2 === 0,
    (r: number) => r % 2 === 0,
    (_r: number, c: number) => c % 3 === 0,
    (r: number, c: number) => (r + c) % 3 === 0,
    (r: number, c: number) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r: number, c: number) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r: number, c: number) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r: number, c: number) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
  ];

  let bestMask = 0;
  let bestScore = Infinity;
  let bestModules = modules;

  for (let m = 0; m < 8; m++) {
    const trial = new Uint8Array(modules);
    const fn = maskFn[m];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r * size + c] && fn(r, c)) trial[r * size + c] ^= 1;
      }
    }
    const fmt = formatBits(m);
    for (let i = 0; i <= 5; i++) trial[8 * size + i] = (fmt >> i) & 1;
    trial[8 * size + 7] = (fmt >> 6) & 1;
    trial[8 * size + 8] = (fmt >> 7) & 1;
    trial[7 * size + 8] = (fmt >> 8) & 1;
    for (let i = 9; i < 15; i++) trial[(14 - i) * size + 8] = (fmt >> i) & 1;
    for (let i = 0; i < 8; i++) trial[8 * size + (size - 1 - i)] = (fmt >> i) & 1;
    for (let i = 8; i < 15; i++) trial[(size - 15 + i) * size + 8] = (fmt >> i) & 1;

    const score = penaltyScore(trial, size);
    if (score < bestScore) {
      bestScore = score;
      bestMask = m;
      bestModules = trial;
    }
  }
  void bestMask;
  return { size, modules: bestModules };
}

function penaltyScore(m: Uint8Array, size: number): number {
  let score = 0;
  for (let r = 0; r < size; r++) {
    let run = 1;
    for (let c = 1; c < size; c++) {
      if (m[r * size + c] === m[r * size + c - 1]) {
        run++;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else run = 1;
    }
  }
  for (let c = 0; c < size; c++) {
    let run = 1;
    for (let r = 1; r < size; r++) {
      if (m[r * size + c] === m[(r - 1) * size + c]) {
        run++;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else run = 1;
    }
  }
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = m[r * size + c];
      if (v === m[r * size + c + 1] && v === m[(r + 1) * size + c] && v === m[(r + 1) * size + c + 1]) score += 3;
    }
  }
  return score;
}

/** Encodes `text` as a crisp inline SVG QR code with a 2-module quiet zone. */
export function qrSvg(text: string, label = "UPI QR Code"): string {
  const bytes = new TextEncoder().encode(text);
  const spec = pickVersion(bytes.length);
  const codewords = encodeCodewords(bytes, spec);
  const { size, modules } = buildMatrix(codewords, spec);
  const quiet = 2;
  const full = size + quiet * 2;
  let d = "";
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r * size + c]) d += `M${c + quiet},${r + quiet}h1v1h-1z`;
    }
  }
  return `<svg class="qr-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}" role="img" aria-label="${label.replace(/"/g, "&quot;")}" shape-rendering="crispEdges"><rect width="${full}" height="${full}" fill="#ffffff"/><path d="${d}" fill="#111111"/></svg>`;
}
