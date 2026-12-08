// Proje deposu: tarayıcı IndexedDB'si (sunucu gerekmez; bulutta statik olarak barındırılabilir).
// projeler: id → proje JSON, varliklar: "projeId/varlikId" → Blob
const DB_AD = 'mode3d-sanal-tur', SURUM = 1;
let dbSoz;
function db() {
  return dbSoz ??= new Promise((ok, hata) => {
    const r = indexedDB.open(DB_AD, SURUM);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('projeler', { keyPath: 'id' }); d.createObjectStore('varliklar'); };
    r.onsuccess = () => ok(r.result); r.onerror = () => hata(r.error);
  });
}
async function islem(depo, mod, fn) {
  const d = await db();
  return new Promise((ok, hata) => {
    const t = d.transaction(depo, mod), s = t.objectStore(depo); let sonuc;
    const r = fn(s); if (r) r.onsuccess = () => { sonuc = r.result; };
    t.oncomplete = () => ok(sonuc); t.onerror = () => hata(t.error); t.onabort = () => hata(t.error);
  });
}
export const kimlik = (on = '') => on + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export function yeniProje(ad = 'Yeni Sanal Tur') {
  return {
    id: kimlik('p'), ad, surum: 1, olusturma: Date.now(), guncelleme: Date.now(),
    ayarlar: {
      baslik: ad, altBaslik: '', aciklama: '', dil: 'tr', vurgu: '#e9c46a',
      otoDonus: 3, otoTur: false, girisEkrani: true, logo: null, muzik: null, muzikSeviye: 0.25,
      tamamlanma: { tur: 'hepsi', yuzde: 80, gecmeNotu: 70 },
    },
    harita: { gorsel: null },
    sahneler: [], varliklar: {},
  };
}
export function yeniSahne(ad, panorama) {
  return { id: kimlik('s'), ad, panorama, ufuk: 0, baslangic: { yaw: 0, pitch: 0, fov: 75 }, metin: '', anlatim: null, ortam: null, harita: null, hotspotlar: [] };
}

export const projeler = () => islem('projeler', 'readonly', s => s.getAll());
export const projeAl = id => islem('projeler', 'readonly', s => s.get(id));
export function projeKaydet(p) { p.guncelleme = Date.now(); return islem('projeler', 'readwrite', s => s.put(structuredClone(p))); }
export async function projeSil(id) {
  await islem('projeler', 'readwrite', s => s.delete(id));
  await islem('varliklar', 'readwrite', s => s.delete(IDBKeyRange.bound(id + '/', id + '/￿')));
}
export const varlikKaydet = (pid, vid, blob) => islem('varliklar', 'readwrite', s => s.put(blob, pid + '/' + vid));
export const varlikAl = (pid, vid) => islem('varliklar', 'readonly', s => s.get(pid + '/' + vid));
export const varlikSil = (pid, vid) => islem('varliklar', 'readwrite', s => s.delete(pid + '/' + vid));

// Varlık ekle: proje.varliklar'a kaydı yazar, blob'u depolar. Döner: varlık id
export async function varlikEkle(p, dosya, tur) {
  const id = kimlik('v');
  const uz = (dosya.name?.match(/\.(\w+)$/)?.[1] || (dosya.type.split('/')[1] || 'bin')).toLowerCase();
  p.varliklar[id] = { ad: dosya.name || id, tur, mime: dosya.type || '', boyut: dosya.size, uz };
  await varlikKaydet(p.id, id, dosya);
  return id;
}

const urlOnbellek = new Map();
export async function varlikUrl(p, vid) {
  if (!vid) return null;
  const k = p.id + '/' + vid;
  if (urlOnbellek.has(k)) return urlOnbellek.get(k);
  const b = await varlikAl(p.id, vid); if (!b) return null;
  const u = URL.createObjectURL(b); urlOnbellek.set(k, u); return u;
}
export async function depoKullanimi() {
  if (!navigator.storage?.estimate) return null;
  const e = await navigator.storage.estimate(); return e;
}
