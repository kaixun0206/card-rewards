// 產生 App 圖示（純 Node，不需要影像套件）：node scripts/make-icons.mjs
import fs from 'fs';
import zlib from 'zlib';

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// 以 1024 座標系繪製，輸出時依尺寸縮放；邊緣用 4x 超取樣抗鋸齒
function render(size, { background, scale = 1 }) {
  const buf = Buffer.alloc(size * size * 4);
  const SS = 3;
  const inRR = (x, y, rx, ry, rw, rh, r) => {
    if (x < rx || x > rx + rw || y < ry || y > ry + rh) return false;
    const cx = Math.min(Math.max(x, rx + r), rx + rw - r), cy = Math.min(Math.max(y, ry + r), ry + rh - r);
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
  };
  const layers = [
    // [判斷函式, 顏色]
    [(x, y) => inRR(x, y, 150, 280, 724, 464, 70), [255, 255, 255]],           // 卡片本體
    [(x, y) => x >= 150 && x <= 874 && y >= 360 && y <= 440, [15, 118, 110]],  // 磁條
    [(x, y) => inRR(x, y, 210, 500, 120, 90, 18), [245, 190, 60]],             // 晶片
    [(x, y) => inRR(x, y, 210, 650, 300, 28, 14), [190, 205, 210]],            // 卡號線
    [(x, y) => (x - 740) ** 2 + (y - 640) ** 2 <= 70 ** 2, [245, 190, 60]],    // 回饋圓點
    [(x, y) => (x - 740) ** 2 + (y - 640) ** 2 <= 70 ** 2 && Math.abs(y - 640 - (x - 740) * -1.2) < 9, [255, 255, 255]]
  ];
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      let x = ((px + (sx + 0.5) / SS) / size) * 1024, y = ((py + (sy + 0.5) / SS) / size) * 1024;
      x = (x - 512) / scale + 512; y = (y - 512) / scale + 512;
      let c = background ? [15, 118, 110, 255] : [0, 0, 0, 0];
      for (const [fn, col] of layers) if (fn(x, y)) c = [col[0], col[1], col[2], 255];
      r += c[0] * (c[3] / 255); g += c[1] * (c[3] / 255); b += c[2] * (c[3] / 255); a += c[3];
    }
    const n = SS * SS, i = (py * size + px) * 4;
    const alpha = a / n;
    buf[i] = alpha ? Math.round((r / n) / (alpha / 255)) : 0;
    buf[i + 1] = alpha ? Math.round((g / n) / (alpha / 255)) : 0;
    buf[i + 2] = alpha ? Math.round((b / n) / (alpha / 255)) : 0;
    buf[i + 3] = Math.round(alpha);
  }
  return png(size, size, buf);
}

fs.mkdirSync('app/icons', { recursive: true });
fs.mkdirSync('assets', { recursive: true });
fs.writeFileSync('app/icons/icon-192.png', render(192, { background: true }));
fs.writeFileSync('app/icons/icon-512.png', render(512, { background: true }));
fs.writeFileSync('assets/icon-only.png', render(1024, { background: true }));
fs.writeFileSync('assets/icon-foreground.png', render(1024, { background: false, scale: 0.72 }));
fs.writeFileSync('assets/icon-background.png', render(1024, { background: true, scale: 0.0001 }));
console.log('圖示已產生');
