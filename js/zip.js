// Bağımlılıksız ZIP yazıcı/okuyucu. Yazma: sıkıştırmasız (STORE) — panorama/ses zaten sıkıştırılmış.
// Okuma: STORE ve DEFLATE (tarayıcının DecompressionStream'i ile).
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
const enc = new TextEncoder();

export class ZipYazici {
  constructor() { this.parcalar = []; this.merkez = []; this.ofset = 0; this.say = 0; }
  async ekle(ad, veri) {
    let b = typeof veri === 'string' ? enc.encode(veri) : veri instanceof Blob ? new Uint8Array(await veri.arrayBuffer()) : veri instanceof ArrayBuffer ? new Uint8Array(veri) : veri;
    const adB = enc.encode(ad), crc = crc32(b), d = dosZaman(new Date());
    const y = new DataView(new ArrayBuffer(30));
    y.setUint32(0, 0x04034b50, true); y.setUint16(4, 20, true); y.setUint16(6, 0x0800, true); y.setUint16(8, 0, true);
    y.setUint16(10, d.t, true); y.setUint16(12, d.d, true); y.setUint32(14, crc, true);
    y.setUint32(18, b.length, true); y.setUint32(22, b.length, true); y.setUint16(26, adB.length, true); y.setUint16(28, 0, true);
    this.parcalar.push(y.buffer, adB, b);
    const m = new DataView(new ArrayBuffer(46));
    m.setUint32(0, 0x02014b50, true); m.setUint16(4, 20, true); m.setUint16(6, 20, true); m.setUint16(8, 0x0800, true); m.setUint16(10, 0, true);
    m.setUint16(12, d.t, true); m.setUint16(14, d.d, true); m.setUint32(16, crc, true); m.setUint32(20, b.length, true); m.setUint32(24, b.length, true);
    m.setUint16(28, adB.length, true); m.setUint32(42, this.ofset, true);
    this.merkez.push(m.buffer, adB);
    this.ofset += 30 + adB.length + b.length; this.say++;
  }
  blob(tur = 'application/zip') {
    const boy = this.merkez.reduce((s, p) => s + (p.byteLength ?? p.length), 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, this.say, true); e.setUint16(10, this.say, true);
    e.setUint32(12, boy, true); e.setUint32(16, this.ofset, true);
    return new Blob([...this.parcalar, ...this.merkez, e.buffer], { type: tur });
  }
}
function dosZaman(t) { return { t: (t.getHours() << 11) | (t.getMinutes() << 5) | (t.getSeconds() >> 1), d: ((t.getFullYear() - 1980) << 9) | ((t.getMonth() + 1) << 5) | t.getDate() }; }

export async function zipOku(blob) {
  const b = new Uint8Array(await blob.arrayBuffer()), v = new DataView(b.buffer);
  let e = b.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Geçerli bir ZIP dosyası değil');
  const n = v.getUint16(e + 10, true); let p = v.getUint32(e + 16, true);
  const dec = new TextDecoder(), sonuc = {};
  for (let i = 0; i < n; i++) {
    const yontem = v.getUint16(p + 10, true), ksz = v.getUint32(p + 20, true);
    const al = v.getUint16(p + 28, true), ex = v.getUint16(p + 30, true), yo = v.getUint16(p + 32, true), lo = v.getUint32(p + 42, true);
    const ad = dec.decode(b.subarray(p + 46, p + 46 + al));
    p += 46 + al + ex + yo;
    if (ad.endsWith('/')) continue;
    const vs = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true);
    const ham = b.subarray(vs, vs + ksz);
    sonuc[ad] = yontem === 0 ? new Blob([ham]) : yontem === 8 ? await new Response(new Blob([ham]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob() : null;
  }
  return sonuc;
}
