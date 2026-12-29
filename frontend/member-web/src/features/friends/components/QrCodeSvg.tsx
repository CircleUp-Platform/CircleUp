import { useMemo } from 'react';

/**
 * Lightweight deterministic inline SVG QR-style matrix encoder (ISO/IEC 18004
 * Byte mode, Version 4-L, 33×33 modules, capacity up to 78 bytes, or Version 6-L
 * up to 134 bytes) with real Reed-Solomon error correction so standard mobile
 * cameras can scan the invite link directly without external packages.
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGenerator(deg: number): Uint8Array {
  let g = new Uint8Array([1]);
  for (let i = 0; i < deg; i++) {
    const next = new Uint8Array(g.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < g.length; j++) {
      next[j] ^= g[j];
      next[j + 1] ^= gfMul(g[j], factor);
    }
    g = next;
  }
  return g;
}

function rsCompute(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGenerator(ecLen);
  const res = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    res.copyWithin(0, 1);
    res[ecLen - 1] = 0;
    for (let j = 0; j < ecLen; j++) {
      res[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return res;
}

interface QrVersionSpec {
  version: number;
  size: number;
  totalDataBytes: number;
  ecBytesPerBlock: number;
  numBlocks: number;
  alignment: number[];
}

const SPECS: QrVersionSpec[] = [
  { version: 3, size: 29, totalDataBytes: 55, ecBytesPerBlock: 15, numBlocks: 1, alignment: [6, 22] },
  { version: 4, size: 33, totalDataBytes: 80, ecBytesPerBlock: 20, numBlocks: 1, alignment: [6, 26] },
  { version: 5, size: 37, totalDataBytes: 108, ecBytesPerBlock: 26, numBlocks: 1, alignment: [6, 30] },
  { version: 6, size: 41, totalDataBytes: 136, ecBytesPerBlock: 18, numBlocks: 2, alignment: [6, 34] },
];

function bchFormatInfo(mask: number): number {
  // Error correction level L = 01
  const data = (0b01 << 3) | mask;
  let d = data << 10;
  const g = 0b10100110111;
  for (let i = 14; i >= 10; i--) {
    if ((d >> i) & 1) d ^= g << (i - 10);
  }
  return ((data << 10) | d) ^ 0b101010000010010;
}

function encodeQr(text: string): { size: number; modules: boolean[][] } | null {
  const bytes = new TextEncoder().encode(text);
  const spec = SPECS.find((s) => bytes.length + 2 <= s.totalDataBytes);
  if (!spec) return null;

  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);
  const maxBits = spec.totalDataBytes * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes = new Uint8Array(spec.totalDataBytes);
  for (let i = 0; i < bits.length / 8; i++) {
    let val = 0;
    for (let j = 0; j < 8; j++) val = (val << 1) | bits[i * 8 + j];
    dataBytes[i] = val;
  }
  let padIdx = bits.length / 8;
  let toggle = 0;
  while (padIdx < spec.totalDataBytes) {
    dataBytes[padIdx++] = toggle === 0 ? 0xec : 0x11;
    toggle ^= 1;
  }

  // Split into blocks & interleave
  const blockSize = spec.totalDataBytes / spec.numBlocks;
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  for (let b = 0; b < spec.numBlocks; b++) {
    const slice = dataBytes.slice(b * blockSize, (b + 1) * blockSize);
    dataBlocks.push(slice);
    ecBlocks.push(rsCompute(slice, spec.ecBytesPerBlock));
  }

  const stream: number[] = [];
  for (let i = 0; i < blockSize; i++) {
    for (const blk of dataBlocks) stream.push(blk[i]);
  }
  for (let i = 0; i < spec.ecBytesPerBlock; i++) {
    for (const blk of ecBlocks) stream.push(blk[i]);
  }

  const size = spec.size;
  const modules: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const setModule = (r: number, c: number, val: boolean) => {
    modules[r][c] = val;
    reserved[r][c] = true;
  };

  const drawFinder = (r0: number, c0: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = r0 + r;
        const cc = c0 + c;
        if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
        const onBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const inCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        setModule(rr, cc, r >= 0 && r <= 6 && c >= 0 && c <= 6 && (onBorder || inCenter));
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setModule(6, i, i % 2 === 0);
    setModule(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  for (const ar of spec.alignment) {
    for (const ac of spec.alignment) {
      if (reserved[ar][ac]) continue;
      for (let r = -2; r <= 2; r++) {
        for (let c = -2; c <= 2; c++) {
          const val = Math.abs(r) === 2 || Math.abs(c) === 2 || (r === 0 && c === 0);
          setModule(ar + r, ac + c, val);
        }
      }
    }
  }

  // Reserve format info & dark module
  for (let i = 0; i < 9; i++) {
    reserved[8][i] = true;
    reserved[i][8] = true;
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][size - 1 - i] = true;
    reserved[size - 1 - i][8] = true;
  }
  setModule(4 * spec.version + 9, 8, true);

  // Place data bits with mask 0 ((r + c) % 2 === 0)
  const dataBits: number[] = [];
  for (const byte of stream) {
    for (let i = 7; i >= 0; i--) dataBits.push((byte >> i) & 1);
  }

  let bitIdx = 0;
  let upward = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = col - dx;
        if (reserved[r][c]) continue;
        const raw = bitIdx < dataBits.length ? dataBits[bitIdx++] : 0;
        const masked = ((r + c) % 2 === 0 ? 1 : 0) ^ raw;
        modules[r][c] = masked === 1;
      }
    }
    upward = !upward;
  }

  // Write format info for mask 0
  const fmt = bchFormatInfo(0);
  const fBit = (i: number) => ((fmt >> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) modules[8][i] = fBit(14 - i);
  modules[8][7] = fBit(8);
  modules[8][8] = fBit(7);
  modules[7][8] = fBit(6);
  for (let i = 0; i <= 5; i++) modules[5 - i][8] = fBit(5 - i);

  for (let i = 0; i < 8; i++) modules[8][size - 1 - i] = fBit(i);
  for (let i = 0; i < 7; i++) modules[size - 7 + i][8] = fBit(14 - i);

  return { size, modules };
}

export function QrCodeSvg({ value, size = 160 }: { value: string; size?: number }) {
  const qr = useMemo(() => encodeQr(value), [value]);
  if (!qr) {
    return (
      <div
        style={{
          width: size,
          height: size,
          display: 'grid',
          placeItems: 'center',
          fontSize: '0.75rem',
          color: 'var(--cu-color-text-muted)',
          border: '1px dashed var(--cu-color-border)',
          borderRadius: '0.5rem',
          padding: '0.5rem',
          textAlign: 'center',
        }}
      >
        Link too long for QR
      </div>
    );
  }
  const quiet = 2;
  const viewBox = qr.size + quiet * 2;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${viewBox} ${viewBox}`}
      role="img"
      aria-label="QR code for friend invite link"
      style={{
        background: '#ffffff',
        borderRadius: '0.5rem',
        border: '1px solid var(--cu-color-border)',
        display: 'block',
      }}
    >
      <rect width={viewBox} height={viewBox} fill="#ffffff" />
      {qr.modules.map((row, r) =>
        row.map((on, c) =>
          on ? (
            <rect key={`${r}-${c}`} x={c + quiet} y={r + quiet} width={1} height={1} fill="#111827" />
          ) : null,
        ),
      )}
    </svg>
  );
}
