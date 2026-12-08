// Mode 3D Sanal Tur — editör
import { Goruntuleyici, TEMEL_CSS, TUR_ADLARI, esc, norm } from 'm3/viewer.js';
import * as D from 'm3/store.js';
import { ZipYazici, zipOku } from 'm3/zip.js';

const $ = id => document.getElementById(id);
document.head.appendChild(Object.assign(document.createElement('style'), { textContent: TEMEL_CSS }));
const SURUM = '1.0';

let P = null;            // açık proje
let aktif = -1;          // aktif sahne sırası
let seciliHs = null;     // seçili hotspot id
let mod = 'gez';
let g = null;            // görüntüleyici

// ---------- yardımcılar ----------
function tost(m) { const t = $('tost'); t.textContent = m; t.classList.add('gor'); clearTimeout(tost.z); tost.z = setTimeout(() => t.classList.remove('gor'), 2400); }
function ilerleme(yazi, oran) {
  const k = $('ilerlemeKutu');
  if (yazi == null) { k.classList.add('gizli'); return; }
  k.classList.remove('gizli'); $('ilerlemeYazi').textContent = yazi; k.querySelector('i').style.width = Math.round((oran || 0) * 100) + '%';
}
function modal(html) { $('modalIc').innerHTML = html; $('modal').classList.remove('gizli'); }
function modalKapat() { $('modal').classList.add('gizli'); }
$('modal').addEventListener('click', e => { if (e.target.id === 'modal' || e.target.dataset.kapat !== undefined) modalKapat(); });
function indir(blob, ad) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = ad; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
function dosyaSec(input, kabul) {
  return new Promise(ok => {
    const i = $(input); if (kabul !== undefined) i.accept = kabul; i.value = '';
    i.onchange = () => ok([...i.files]); i.click();
  });
}
const boyutYaz = b => b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.round(b / 1e3) + ' KB';
const dosyaAdi = s => (s || 'tur').toLocaleLowerCase('tr').replace(/[çğıöşü]/g, c => ({ ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' }[c])).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tur';

let kayitZ = 0;
function degisti(yenidenCiz = false) {
  $('kayitDurum').textContent = 'Kaydediliyor…';
  clearTimeout(kayitZ);
  kayitZ = setTimeout(async () => { await D.projeKaydet(P); $('kayitDurum').textContent = 'Kaydedildi ✓'; }, 500);
  if (yenidenCiz) { sahneListesi(); }
}

// ---------- görsel işleme ----------
async function goruntuOku(blob) { return await createImageBitmap(blob); }
async function canvasBlob(c, tur = 'image/jpeg', q = 0.88) { return await new Promise(ok => c.toBlob(ok, tur, q)); }
async function panoramaHazirla(dosya) {
  const bmp = await goruntuOku(dosya);
  const maks = +P.ayarlar.maksGenislik || 6144;
  let pano = dosya;
  const oran = bmp.width / bmp.height;
  if (bmp.width > maks || !/jpe?g|webp/.test(dosya.type)) {
    const w = Math.min(maks, bmp.width), h = Math.round(w / oran);
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
    c.getContext('2d').drawImage(bmp, 0, 0, w, h);
    pano = new File([await canvasBlob(c)], dosya.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  }
  // küçük resim: ortadan 16:9 kesit
  const kw = bmp.width / 4, kh = kw * 9 / 16;
  const c2 = Object.assign(document.createElement('canvas'), { width: 384, height: 216 });
  c2.getContext('2d').drawImage(bmp, bmp.width / 2 - kw / 2, bmp.height / 2 - kh / 2, kw, kh, 0, 0, 384, 216);
  const kucuk = new File([await canvasBlob(c2, 'image/jpeg', 0.82)], 'kucuk.jpg', { type: 'image/jpeg' });
  const uyari = Math.abs(oran - 2) > 0.05 ? `“${dosya.name}” 2:1 oranında değil (${bmp.width}×${bmp.height}); görüntü bozuk görünebilir.` : '';
  bmp.close?.();
  return { pano, kucuk, uyari };
}

async function panoramaEkle(dosyalar) {
  dosyalar = dosyalar.filter(f => f.type.startsWith('image/'));
  if (!dosyalar.length) return;
  const uyarilar = [];
  for (let i = 0; i < dosyalar.length; i++) {
    ilerleme(`Panorama hazırlanıyor ${i + 1}/${dosyalar.length}: ${dosyalar[i].name}`, i / dosyalar.length);
    const { pano, kucuk, uyari } = await panoramaHazirla(dosyalar[i]);
    if (uyari) uyarilar.push(uyari);
    const pid = await D.varlikEkle(P, pano, 'panorama');
    const kid = await D.varlikEkle(P, kucuk, 'kucuk');
    const s = D.yeniSahne(dosyalar[i].name.replace(/\.\w+$/, '').replace(/[_-]+/g, ' '), pid); s.kucuk = kid;
    P.sahneler.push(s);
  }
  ilerleme(null);
  degisti(true);
  if (aktif < 0) sahneSec(0); else sahneSec(P.sahneler.length - dosyalar.length);
  tost(`${dosyalar.length} panorama eklendi`);
  if (uyarilar.length) modal(`<h3>Uyarı</h3><p>${uyarilar.map(esc).join('<br>')}</p><button class="btn" data-kapat>Tamam</button>`);
}

async function medyaYukle(tur, kabul) {
  const [f] = await dosyaSec('dosyaGenel', kabul); if (!f) return null;
  ilerleme('Yükleniyor: ' + f.name, 0.5);
  const id = await D.varlikEkle(P, f, tur); ilerleme(null); return id;
}

// ---------- BAŞLANGIÇ EKRANI ----------
async function projeListesi() {
  P = null; aktif = -1;
  $('baslangic').classList.remove('gizli'); $('editor').classList.add('gizli');
  $('projeAd').classList.add('gizli'); $('ustEditor').classList.add('gizli');
  const liste = (await D.projeler()).sort((a, b) => b.guncelleme - a.guncelleme);
  const e = await D.depoKullanimi();
  $('kayitDurum').textContent = e ? `Depolama: ${boyutYaz(e.usage)} / ${boyutYaz(e.quota)}` : '';
  const kap = $('projeListe'); kap.innerHTML = '';
  if (!liste.length) kap.innerHTML = '<div class="bos">Henüz tur yok. <b>Yeni tur</b> ile başlayın ya da bir <b>.mode3d</b> yedeğini açın.</div>';
  for (const p of liste) {
    const k = document.createElement('div'); k.className = 'pkart';
    k.innerHTML = `<div class="resim"></div><div class="bilgi"><b>${esc(p.ad)}</b><small>${p.sahneler.length} sahne · ${new Date(p.guncelleme).toLocaleString('tr-TR')}</small></div><button class="btn kucuk tehlike sil" title="Sil">Sil</button>`;
    const s0 = p.sahneler[0];
    if (s0) D.varlikUrl(p, s0.kucuk || s0.panorama).then(u => { if (u) k.querySelector('.resim').style.backgroundImage = `url(${u})`; });
    k.onclick = () => projeAc(p.id);
    k.querySelector('.sil').onclick = ev => {
      ev.stopPropagation();
      modal(`<h3>“${esc(p.ad)}” silinsin mi?</h3><p>Proje ve tüm görselleri bu tarayıcıdan kalıcı olarak silinir. Önce .mode3d yedeği almanız önerilir.</p><div class="satir" style="justify-content:flex-end;gap:8px"><button class="btn" data-kapat>Vazgeç</button><button class="btn tehlike" id="silOnay">Kalıcı olarak sil</button></div>`);
      $('silOnay').onclick = async () => { await D.projeSil(p.id); modalKapat(); projeListesi(); };
    };
    kap.appendChild(k);
  }
}
$('logo').onclick = () => { if (P) { clearTimeout(kayitZ); D.projeKaydet(P).then(projeListesi); } else projeListesi(); };
$('yeniBtn').onclick = async () => { const p = D.yeniProje(); await D.projeKaydet(p); projeAc(p.id); };
$('iceBtn').onclick = async () => { const [f] = await dosyaSec('dosyaProje'); if (f) iceAktar(f); };
$('klasorBtn').onclick = async () => { const fs = await dosyaSec('dosyaKlasor'); if (fs.length) klasordenAktar(fs); };

async function projeAc(id) {
  P = await D.projeAl(id); if (!P) return projeListesi();
  P.ayarlar = { ...D.yeniProje().ayarlar, ...P.ayarlar };
  $('baslangic').classList.add('gizli'); $('editor').classList.remove('gizli');
  $('projeAd').classList.remove('gizli'); $('ustEditor').classList.remove('gizli');
  $('projeAd').value = P.ad; $('kayitDurum').textContent = '';
  if (!g) gorunumKur();
  aktif = -1; seciliHs = null;
  sahneListesi(); turPaneli(); haritaPaneli();
  if (P.sahneler.length) await sahneSec(0); else bosDurum();
}
$('projeAd').oninput = () => { P.ad = $('projeAd').value; if (!P.ayarlar.baslik || P.ayarlar.baslik === 'Yeni Sanal Tur') { P.ayarlar.baslik = P.ad; } degisti(); };

// ---------- GÖRÜNÜM ----------
function gorunumKur() {
  g = new Goruntuleyici($('gorunum'), { vr: false });
  g.onTikla = (a) => { if (mod !== 'gez') hotspotEkle(mod, a); else { seciliHs = null; hsSecimGoster(); } };
  g.onHotspot = (h) => { seciliHs = h.id; hsSecimGoster(); sekme('hotspot'); };
  // hotspot sürükleme (taşıma)
  $('gorunum').addEventListener('pointerdown', e => {
    const el = e.target.closest('.m3-hs'); if (!el) return;
    const h = sahne().hotspotlar.find(x => x.id === el.dataset.id); if (!h) return;
    let tasindi = false;
    const hareket = ev => { const a = g.ekrandanAci(ev.clientX, ev.clientY); h.yaw = +a.yaw.toFixed(2); h.pitch = +a.pitch.toFixed(2); tasindi = true; g.hotspotlar.find(o => o.h.id === h.id).h = h; };
    const birak = () => { removeEventListener('pointermove', hareket); removeEventListener('pointerup', birak); if (tasindi) { degisti(); hotspotPaneli(); } };
    addEventListener('pointermove', hareket); addEventListener('pointerup', birak);
  }, true);
}
function bosDurum() {
  $('bosOrta').classList.remove('gizli'); $('arac').classList.add('gizli'); $('arti').classList.add('gizli');
  g.malzeme.map = null; g.malzeme.color.set(0x000000); g.malzeme.needsUpdate = true; g.hotspotlariKur([]);
  sahnePaneli(); hotspotPaneli();
}
const sahne = () => P.sahneler[aktif];

async function sahneSec(i) {
  if (i < 0 || i >= P.sahneler.length) { aktif = -1; return bosDurum(); }
  aktif = i; seciliHs = null;
  const s = sahne();
  $('bosOrta').classList.add('gizli'); $('arac').classList.remove('gizli');
  sahneListesi();
  const u = await D.varlikUrl(P, s.panorama);
  await g.sahneAc(u, { ...s.baslangic, egim: s.ufuk || 0, gecis: true });
  hotspotlariCiz();
  sahnePaneli(); hotspotPaneli(); haritaPaneli();
}
function hotspotlariCiz() { g.hotspotlariKur(sahne()?.hotspotlar || []); hsSecimGoster(); }
function hsSecimGoster() { for (const o of g.hotspotlar) o.el.classList.toggle('secili', o.h.id === seciliHs); hotspotPaneli(); }

function modSec(m) {
  mod = m;
  document.querySelectorAll('#arac [data-mod]').forEach(b => b.classList.toggle('secili', b.dataset.mod === m));
  document.body.classList.toggle('hsEkle', m !== 'gez');
  $('ipucu').classList.toggle('gizli', m === 'gez');
  $('ipucu').textContent = m === 'gez' ? '' : `${TUR_ADLARI[m]} noktası eklemek için panoramada bir yere tıklayın · Esc: iptal`;
}
document.querySelectorAll('#arac [data-mod]').forEach(b => b.onclick = () => modSec(b.dataset.mod));
$('basGorBtn').onclick = () => { if (!sahne()) return; sahne().baslangic = g.gorunum(); degisti(); tost('Açılış görünümü kaydedildi'); sahnePaneli(); };
addEventListener('keydown', e => {
  if (!P || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  if (e.key === 'Escape') modSec('gez');
  if ((e.key === 'Delete' || e.key === 'Backspace') && seciliHs) hotspotSil(seciliHs);
});

function hotspotEkle(tur, a) {
  const s = sahne(); if (!s) return;
  const h = { id: D.kimlik('h'), tur, yaw: +a.yaw.toFixed(2), pitch: +a.pitch.toFixed(2), baslik: '', metin: '' };
  if (tur === 'gecis') { const sonraki = P.sahneler[aktif + 1] || P.sahneler.find((x, j) => j !== aktif); h.hedef = sonraki?.id || null; h.baslik = sonraki?.ad || ''; }
  if (tur === 'soru') h.soru = { metin: '', secenekler: ['', ''], dogru: 0, aciklama: '' };
  s.hotspotlar.push(h); seciliHs = h.id;
  modSec('gez'); hotspotlariCiz(); sekme('hotspot'); degisti(true);
}
function hotspotSil(id) {
  const s = sahne(); s.hotspotlar = s.hotspotlar.filter(h => h.id !== id);
  if (seciliHs === id) seciliHs = null; hotspotlariCiz(); degisti(true);
}

// ---------- SOL: sahne listesi ----------
async function sahneListesi() {
  if (!P) return;
  const kap = $('sahneListe'); kap.innerHTML = '';
  $('sahneSay').textContent = P.sahneler.length ? `(${P.sahneler.length})` : '';
  P.sahneler.forEach((s, i) => {
    const d = document.createElement('div'); d.className = 'sk' + (i === aktif ? ' aktif' : '');
    d.innerHTML = `<img alt=""><div class="ad"><b>${i + 1}. ${esc(s.ad)}</b><small>${s.hotspotlar.length} nokta${s.anlatim ? ' · ses' : ''}${s.metin ? ' · metin' : ''}</small></div><div class="sira"><button data-y="-1" title="Yukarı">▲</button><button data-y="1" title="Aşağı">▼</button></div>`;
    D.varlikUrl(P, s.kucuk || s.panorama).then(u => { d.querySelector('img').src = u; });
    d.onclick = e => {
      const y = e.target.dataset.y;
      if (y) { e.stopPropagation(); const j = i + +y; if (j < 0 || j >= P.sahneler.length) return; [P.sahneler[i], P.sahneler[j]] = [P.sahneler[j], P.sahneler[i]]; if (aktif === i) aktif = j; else if (aktif === j) aktif = i; degisti(true); return; }
      sahneSec(i);
    };
    kap.appendChild(d);
  });
}
$('birak').onclick = async () => panoramaEkle(await dosyaSec('dosyaPano', 'image/*'));
addEventListener('dragover', e => { if (P) { e.preventDefault(); document.body.classList.add('surukle'); } });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('surukle'); });
addEventListener('drop', e => {
  e.preventDefault(); document.body.classList.remove('surukle');
  const fs = [...e.dataTransfer.files];
  if (!P) { const pr = fs.find(f => /\.(mode3d|zip)$/i.test(f.name)); if (pr) iceAktar(pr); return; }
  panoramaEkle(fs);
});

// ---------- SAĞ: paneller ----------
function sekme(ad) {
  document.querySelectorAll('.sekmeler button').forEach(b => b.classList.toggle('aktif', b.dataset.s === ad));
  for (const p of ['sahne', 'hotspot', 'tur', 'harita']) $('p' + p[0].toUpperCase() + p.slice(1)).classList.toggle('gizli', p !== ad);
}
document.querySelectorAll('.sekmeler button').forEach(b => b.onclick = () => sekme(b.dataset.s));

function varlikSatiri(vid, bos = 'Yok') {
  const v = vid && P.varliklar[vid];
  return v ? `<span title="${esc(v.ad)}">${esc(v.ad)} · ${boyutYaz(v.boyut)}</span>` : `<span>${bos}</span>`;
}
function bagla(kap, alanlar) {
  for (const [sec, fn] of Object.entries(alanlar)) { const el = kap.querySelector(sec); if (el) { el.oninput = el.onchange = () => fn(el); } }
}

function sahnePaneli() {
  const k = $('pSahne'), s = sahne();
  if (!s) { k.innerHTML = '<p class="not">Sahne seçilmedi.</p>'; return; }
  k.innerHTML = `
    <label class="alan"><span>Sahne adı</span><input type="text" id="sAd" value="${esc(s.ad)}"></label>
    <label class="alan"><span>Anlatım / bilgi metni (altyazı)</span><textarea id="sMetin" rows="6" placeholder="Bu sahnede ziyaretçiye anlatılacak metin…">${esc(s.metin)}</textarea></label>
    <h4>Ses</h4>
    <div class="not">Anlatım sesi (MP3) — altyazı sesle birlikte kelime kelime ilerler; bitince otomatik turda sonraki sahneye geçilir.</div>
    <div class="varlik">${varlikSatiri(s.anlatim)}<button class="btn kucuk" id="sAnlatim">Yükle</button>${s.anlatim ? '<button class="btn kucuk tehlike" id="sAnlatimSil">✕</button>' : ''}</div>
    <div class="not">Ortam sesi (döngü) — avlu, rüzgâr, kalabalık…</div>
    <div class="varlik">${varlikSatiri(s.ortam)}<button class="btn kucuk" id="sOrtam">Yükle</button>${s.ortam ? '<button class="btn kucuk tehlike" id="sOrtamSil">✕</button>' : ''}</div>
    <h4>Görünüm</h4>
    <label class="alan"><span>Ufuk eğimi düzeltme: <b id="ufukDeger">${(s.ufuk || 0).toFixed(1)}°</b></span><input type="range" id="sUfuk" min="-20" max="20" step="0.5" value="${s.ufuk || 0}"></label>
    <div class="not">Açılış görünümü: yaw ${s.baslangic.yaw}°, pitch ${s.baslangic.pitch}°, FOV ${s.baslangic.fov}° — ayarlamak için panoramada istediğiniz yöne bakıp üstteki <b>◎ Açılış görünümü</b> düğmesine basın.</div>
    <h4>Panorama</h4>
    <div class="varlik">${varlikSatiri(s.panorama)}<button class="btn kucuk" id="sPanoDegis">Değiştir</button></div>
    <div class="satir" style="margin-top:16px"><button class="btn" id="sKopya">Çoğalt</button><button class="btn tehlike" id="sSil">Sahneyi sil</button></div>`;
  bagla(k, {
    '#sAd': el => { s.ad = el.value; degisti(true); },
    '#sMetin': el => { s.metin = el.value; degisti(true); },
    '#sUfuk': el => { s.ufuk = +el.value; $('ufukDeger').textContent = s.ufuk.toFixed(1) + '°'; g.kure.rotation.x = s.ufuk * Math.PI / 180; degisti(); },
  });
  $('sAnlatim').onclick = async () => { const id = await medyaYukle('ses', 'audio/*'); if (id) { s.anlatim = id; degisti(true); sahnePaneli(); } };
  $('sOrtam').onclick = async () => { const id = await medyaYukle('ses', 'audio/*'); if (id) { s.ortam = id; degisti(true); sahnePaneli(); } };
  $('sAnlatimSil') && ($('sAnlatimSil').onclick = () => { s.anlatim = null; degisti(true); sahnePaneli(); });
  $('sOrtamSil') && ($('sOrtamSil').onclick = () => { s.ortam = null; degisti(true); sahnePaneli(); });
  $('sPanoDegis').onclick = async () => {
    const [f] = await dosyaSec('dosyaPano', 'image/*'); if (!f) return;
    ilerleme('Panorama hazırlanıyor…', .5);
    const { pano, kucuk } = await panoramaHazirla(f);
    s.panorama = await D.varlikEkle(P, pano, 'panorama'); s.kucuk = await D.varlikEkle(P, kucuk, 'kucuk');
    ilerleme(null); degisti(true); sahneSec(aktif);
  };
  $('sKopya').onclick = () => {
    const y = structuredClone(s); y.id = D.kimlik('s'); y.ad += ' (kopya)'; y.hotspotlar.forEach(h => h.id = D.kimlik('h'));
    P.sahneler.splice(aktif + 1, 0, y); degisti(true); sahneSec(aktif + 1);
  };
  $('sSil').onclick = () => {
    modal(`<h3>“${esc(s.ad)}” silinsin mi?</h3><p>Bu sahneye giden geçiş noktaları da hedefsiz kalır.</p><div class="satir" style="justify-content:flex-end;gap:8px"><button class="btn" data-kapat>Vazgeç</button><button class="btn tehlike" id="sSilOnay">Sil</button></div>`);
    $('sSilOnay').onclick = () => {
      P.sahneler.splice(aktif, 1);
      P.sahneler.forEach(x => x.hotspotlar.forEach(h => { if (h.hedef === s.id) h.hedef = null; }));
      modalKapat(); degisti(true); sahneSec(Math.min(aktif, P.sahneler.length - 1));
    };
  };
}

function hotspotPaneli() {
  const k = $('pHotspot'), s = sahne();
  if (!s) { k.innerHTML = ''; return; }
  const h = s.hotspotlar.find(x => x.id === seciliHs);
  const liste = s.hotspotlar.map(x => `<div class="hsi ${x.id === seciliHs ? 'aktif' : ''}" data-id="${x.id}"><i>${{ gecis: '➜', bilgi: 'ⓘ', gorsel: '▣', video: '▶', ses: '♪', link: '↗', soru: '?' }[x.tur]}</i>${esc(x.baslik || TUR_ADLARI[x.tur])}</div>`).join('');
  let form = '';
  if (h) {
    const hedefSec = P.sahneler.map(x => `<option value="${x.id}" ${x.id === h.hedef ? 'selected' : ''}>${esc(x.ad)}</option>`).join('');
    form = `<h4>${TUR_ADLARI[h.tur]} noktası</h4>
      <label class="alan"><span>Tür</span><select id="hTur">${Object.entries(TUR_ADLARI).map(([a, b]) => `<option value="${a}" ${a === h.tur ? 'selected' : ''}>${b}</option>`).join('')}</select></label>
      <label class="alan"><span>Başlık (üzerine gelince görünür)</span><input type="text" id="hBaslik" value="${esc(h.baslik)}"></label>
      ${h.tur === 'gecis' ? `<label class="alan"><span>Hedef sahne</span><select id="hHedef"><option value="">— seçin —</option>${hedefSec}</select></label>
        <label class="onay"><input type="checkbox" id="hBakis" ${h.hedefBakis ? 'checked' : ''}> Hedefte şu anki bakış yönüyle aç</label>` : ''}
      ${['bilgi', 'gorsel', 'video', 'soru'].includes(h.tur) ? `<label class="alan"><span>${h.tur === 'soru' ? 'Açıklama (isteğe bağlı)' : 'Metin'}</span><textarea id="hMetin" rows="4">${esc(h.metin)}</textarea></label>` : ''}
      ${['gorsel', 'video', 'ses'].includes(h.tur) ? `<div class="not">Medya dosyası</div><div class="varlik">${varlikSatiri(h.medya)}<button class="btn kucuk" id="hMedya">Yükle</button></div>` : ''}
      ${h.tur === 'video' ? `<label class="alan"><span>veya video adresi (MP4 URL)</span><input type="url" id="hUrl" value="${esc(h.url || '')}"></label>` : ''}
      ${h.tur === 'link' ? `<label class="alan"><span>Bağlantı adresi</span><input type="url" id="hUrl" value="${esc(h.url || '')}" placeholder="https://"></label>` : ''}
      ${h.tur === 'soru' ? soruFormu(h) : ''}
      <div class="not">Konum: yaw ${h.yaw}°, pitch ${h.pitch}° — noktayı panoramada sürükleyerek taşıyabilirsiniz.</div>
      <div class="satir" style="margin-top:14px"><button class="btn" id="hBak">Noktaya bak</button><button class="btn tehlike" id="hSil">Sil (Del)</button></div>`;
  }
  k.innerHTML = `<div class="not" style="margin-top:10px">Üstteki araç çubuğundan tür seçip panoramaya tıklayarak nokta ekleyin.</div><div class="hsListe" style="margin-top:8px">${liste || '<p class="not">Bu sahnede nokta yok.</p>'}</div>${form}`;
  k.querySelectorAll('.hsi').forEach(d => d.onclick = () => { seciliHs = d.dataset.id; const x = s.hotspotlar.find(y => y.id === seciliHs); g.bak(x.yaw, Math.max(-60, Math.min(60, x.pitch))); hsSecimGoster(); });
  if (!h) return;
  const yenile = () => { hotspotlariCiz(); degisti(true); };
  bagla(k, {
    '#hTur': el => { h.tur = el.value; if (h.tur === 'soru' && !h.soru) h.soru = { metin: '', secenekler: ['', ''], dogru: 0 }; yenile(); },
    '#hBaslik': el => { h.baslik = el.value; g.hotspotlar.find(o => o.h.id === h.id)?.el.querySelector('span')?.replaceChildren(el.value); degisti(true); },
    '#hHedef': el => { h.hedef = el.value || null; if (!h.baslik) { h.baslik = P.sahneler.find(x => x.id === h.hedef)?.ad || ''; } yenile(); },
    '#hBakis': el => { h.hedefBakis = el.checked ? g.gorunum() : null; degisti(); },
    '#hMetin': el => { h.metin = el.value; degisti(); },
    '#hUrl': el => { h.url = el.value; degisti(); },
    '#qMetin': el => { h.soru.metin = el.value; degisti(); },
    '#qAciklama': el => { h.soru.aciklama = el.value; degisti(); },
  });
  k.querySelectorAll('[data-sec]').forEach(el => el.oninput = () => { h.soru.secenekler[+el.dataset.sec] = el.value; degisti(); });
  k.querySelectorAll('[name=dogru]').forEach(el => el.onchange = () => { h.soru.dogru = +el.value; degisti(); });
  k.querySelectorAll('[data-secsil]').forEach(el => el.onclick = () => { const j = +el.dataset.secsil; h.soru.secenekler.splice(j, 1); if (h.soru.dogru >= h.soru.secenekler.length) h.soru.dogru = 0; degisti(); hotspotPaneli(); });
  $('qEkle') && ($('qEkle').onclick = () => { h.soru.secenekler.push(''); degisti(); hotspotPaneli(); });
  $('hMedya') && ($('hMedya').onclick = async () => { const id = await medyaYukle(h.tur, { gorsel: 'image/*', video: 'video/*', ses: 'audio/*' }[h.tur]); if (id) { h.medya = id; degisti(); hotspotPaneli(); } });
  $('hBak').onclick = () => g.bak(h.yaw, Math.max(-60, Math.min(60, h.pitch)));
  $('hSil').onclick = () => hotspotSil(h.id);
}
function soruFormu(h) {
  const q = h.soru;
  return `<label class="alan"><span>Soru</span><textarea id="qMetin" rows="3">${esc(q.metin)}</textarea></label>
    <div class="not">Seçenekler — doğru olanı işaretleyin</div>
    ${q.secenekler.map((s, j) => `<div class="secenekSatir"><input type="radio" name="dogru" value="${j}" ${j === +q.dogru ? 'checked' : ''} title="Doğru cevap"><input type="text" data-sec="${j}" value="${esc(s)}" placeholder="Seçenek ${j + 1}">${q.secenekler.length > 2 ? `<button class="btn kucuk" data-secsil="${j}">✕</button>` : ''}</div>`).join('')}
    <button class="btn kucuk" id="qEkle" style="margin-top:8px">+ Seçenek</button>
    <label class="alan"><span>Cevaptan sonra gösterilecek açıklama</span><input type="text" id="qAciklama" value="${esc(q.aciklama || '')}"></label>`;
}

function turPaneli() {
  const k = $('pTur'), a = P.ayarlar;
  k.innerHTML = `
    <label class="alan"><span>Tur başlığı</span><input type="text" id="tBaslik" value="${esc(a.baslik)}"></label>
    <label class="alan"><span>Üst başlık (giriş ekranı)</span><input type="text" id="tAlt" value="${esc(a.altBaslik)}" placeholder="360° Sanal Tur"></label>
    <label class="alan"><span>Açıklama</span><textarea id="tAciklama" rows="3">${esc(a.aciklama)}</textarea></label>
    <label class="alan"><span>Vurgu rengi</span><input type="color" id="tRenk" value="${a.vurgu}" style="width:60px;height:32px;border:0;background:none;padding:0"></label>
    <h4>Logo ve müzik</h4>
    <div class="varlik">${varlikSatiri(a.logo, 'Logo yok')}<button class="btn kucuk" id="tLogo">Yükle</button>${a.logo ? '<button class="btn kucuk tehlike" id="tLogoSil">✕</button>' : ''}</div>
    <div class="varlik">${varlikSatiri(a.muzik, 'Fon müziği yok')}<button class="btn kucuk" id="tMuzik">Yükle</button>${a.muzik ? '<button class="btn kucuk tehlike" id="tMuzikSil">✕</button>' : ''}</div>
    <label class="alan"><span>Müzik seviyesi</span><input type="range" id="tMuzikSev" min="0" max="1" step="0.05" value="${a.muzikSeviye}"></label>
    <h4>Davranış</h4>
    <label class="onay"><input type="checkbox" id="tGiris" ${a.girisEkrani !== false ? 'checked' : ''}> Giriş ekranı göster</label>
    <label class="onay"><input type="checkbox" id="tOto" ${a.otoTur ? 'checked' : ''}> Otomatik tur (anlatım bitince sonraki sahne)</label>
    <label class="alan"><span>Boşta otomatik dönüş hızı: <b id="donusDeger">${a.otoDonus}</b>°/sn</span><input type="range" id="tDonus" min="0" max="10" step="0.5" value="${a.otoDonus}"></label>
    <label class="alan"><span>Yeni panoramalar için en büyük genişlik</span><select id="tMaks">${[[4096, '4K (4096 px) — hızlı'], [6144, '6K (6144 px) — önerilen'], [8192, '8K (8192 px) — en net'], [100000, 'Orijinal boyut']].map(([v, t]) => `<option value="${v}" ${+a.maksGenislik === v || (!a.maksGenislik && v === 6144) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <h4>SCORM / değerlendirme</h4>
    <label class="alan"><span>Tamamlanma ölçütü</span><select id="tTam"><option value="hepsi" ${a.tamamlanma.tur === 'hepsi' ? 'selected' : ''}>Tüm sahneler gezilince</option><option value="yuzde" ${a.tamamlanma.tur === 'yuzde' ? 'selected' : ''}>Sahnelerin belirli yüzdesi gezilince</option></select></label>
    <label class="alan ${a.tamamlanma.tur === 'yuzde' ? '' : 'gizli'}" id="tYuzdeK"><span>Gerekli yüzde: <b id="yuzdeDeger">${a.tamamlanma.yuzde}</b>%</span><input type="range" id="tYuzde" min="10" max="100" step="5" value="${a.tamamlanma.yuzde}"></label>
    <label class="alan"><span>Geçme notu (soru varsa): <b id="notDeger">${a.tamamlanma.gecmeNotu}</b></span><input type="range" id="tNot" min="0" max="100" step="5" value="${a.tamamlanma.gecmeNotu}"></label>
    <div class="not">Turdaki soru sayısı: ${P.sahneler.reduce((t, s) => t + s.hotspotlar.filter(h => h.tur === 'soru').length, 0)}. Soru varsa LMS'e puan yazılır ve geçti/kaldı bildirilir.</div>`;
  bagla(k, {
    '#tBaslik': el => { a.baslik = el.value; degisti(); }, '#tAlt': el => { a.altBaslik = el.value; degisti(); },
    '#tAciklama': el => { a.aciklama = el.value; degisti(); }, '#tRenk': el => { a.vurgu = el.value; degisti(); },
    '#tMuzikSev': el => { a.muzikSeviye = +el.value; degisti(); },
    '#tGiris': el => { a.girisEkrani = el.checked; degisti(); }, '#tOto': el => { a.otoTur = el.checked; degisti(); },
    '#tDonus': el => { a.otoDonus = +el.value; $('donusDeger').textContent = a.otoDonus; degisti(); },
    '#tMaks': el => { a.maksGenislik = +el.value; degisti(); },
    '#tTam': el => { a.tamamlanma.tur = el.value; $('tYuzdeK').classList.toggle('gizli', el.value !== 'yuzde'); degisti(); },
    '#tYuzde': el => { a.tamamlanma.yuzde = +el.value; $('yuzdeDeger').textContent = el.value; degisti(); },
    '#tNot': el => { a.tamamlanma.gecmeNotu = +el.value; $('notDeger').textContent = el.value; degisti(); },
  });
  $('tLogo').onclick = async () => { const id = await medyaYukle('gorsel', 'image/*'); if (id) { a.logo = id; degisti(); turPaneli(); } };
  $('tMuzik').onclick = async () => { const id = await medyaYukle('ses', 'audio/*'); if (id) { a.muzik = id; degisti(); turPaneli(); } };
  $('tLogoSil') && ($('tLogoSil').onclick = () => { a.logo = null; degisti(); turPaneli(); });
  $('tMuzikSil') && ($('tMuzikSil').onclick = () => { a.muzik = null; degisti(); turPaneli(); });
}

async function haritaPaneli() {
  const k = $('pHarita'); if (!P) return;
  const s = sahne();
  k.innerHTML = `<div class="not" style="margin-top:10px">Kat planı, vaziyet planı ya da harita görseli yükleyin; sonra görsele tıklayarak <b>aktif sahnenin</b> konumunu işaretleyin. Oynatıcıda bakış yönü radar konisiyle gösterilir.</div>
    <div class="varlik">${varlikSatiri(P.harita.gorsel, 'Harita yok')}<button class="btn kucuk" id="mYukle">Yükle</button>${P.harita.gorsel ? '<button class="btn kucuk tehlike" id="mSil">✕</button>' : ''}</div>
    ${P.harita.gorsel ? `<div id="haritaEdit"><img alt=""><div id="mNoktalar"></div></div>
      ${s ? `<label class="alan"><span>“${esc(s.ad)}” için kuzey/yön düzeltme: <b id="yonDeger">${s.harita?.yon || 0}°</b></span><input type="range" id="mYon" min="-180" max="180" step="1" value="${s.harita?.yon || 0}" ${s.harita ? '' : 'disabled'}></label>
      <div class="not">Panoramada açılış yönüne bakarken radar konisi haritada doğru yönü gösterene kadar kaydırın.</div>
      ${s.harita ? '<button class="btn kucuk tehlike" id="mKaldir" style="margin-top:8px">Bu sahneyi haritadan kaldır</button>' : ''}` : ''}` : ''}`;
  $('mYukle').onclick = async () => { const id = await medyaYukle('gorsel', 'image/*'); if (id) { P.harita.gorsel = id; degisti(); haritaPaneli(); } };
  $('mSil') && ($('mSil').onclick = () => { P.harita.gorsel = null; degisti(); haritaPaneli(); });
  if (!P.harita.gorsel) return;
  const kap = $('haritaEdit');
  kap.querySelector('img').src = await D.varlikUrl(P, P.harita.gorsel);
  const noktalar = () => {
    $('mNoktalar').innerHTML = P.sahneler.map((x, i) => x.harita ? `<div class="hn ${i === aktif ? 'aktif' : ''}" style="left:${x.harita.x * 100}%;top:${x.harita.y * 100}%">${i + 1}</div>` : '').join('');
  };
  noktalar();
  kap.onclick = e => {
    if (!s) return;
    const r = kap.getBoundingClientRect();
    s.harita = { x: +((e.clientX - r.left) / r.width).toFixed(4), y: +((e.clientY - r.top) / r.height).toFixed(4), yon: s.harita?.yon || 0 };
    degisti(); haritaPaneli();
  };
  $('mYon') && ($('mYon').oninput = () => { s.harita.yon = +$('mYon').value; $('yonDeger').textContent = s.harita.yon + '°'; degisti(); });
  $('mKaldir') && ($('mKaldir').onclick = () => { s.harita = null; degisti(); haritaPaneli(); });
}

// ---------- ÖNİZLEME ----------
async function projeBloblari(sadeceKullanilan = true) {
  const kullanilan = kullanilanVarliklar();
  const blobs = {};
  for (const id of Object.keys(P.varliklar)) {
    if (sadeceKullanilan && !kullanilan.has(id)) continue;
    const b = await D.varlikAl(P.id, id); if (b) blobs[id] = b;
  }
  return blobs;
}
function kullanilanVarliklar() {
  const k = new Set([P.ayarlar.logo, P.ayarlar.muzik, P.harita.gorsel]);
  for (const s of P.sahneler) { k.add(s.panorama); k.add(s.kucuk); k.add(s.anlatim); k.add(s.ortam); for (const h of s.hotspotlar) k.add(h.medya); }
  k.delete(null); k.delete(undefined); return k;
}
$('onizleBtn').onclick = async () => {
  if (!P.sahneler.length) return tost('Önce panorama ekleyin');
  await D.projeKaydet(P);
  const blobs = await projeBloblari();
  const al = e => {
    if (e.data?.tip !== 'm3-hazir') return;
    removeEventListener('message', al);
    $('onizFrame').contentWindow.postMessage({ tip: 'm3-proje', proje: P, blobs, baslangic: Math.max(0, aktif) }, '*');
  };
  addEventListener('message', al);
  $('onizFrame').src = 'oynatici/index.html?onizleme=1&t=' + Date.now();
  $('onizleme').classList.remove('gizli');
};
$('onizKapat').onclick = () => { $('onizleme').classList.add('gizli'); $('onizFrame').src = 'about:blank'; };

// ---------- DIŞA AKTARMA ----------
$('yayinBtn').onclick = e => { e.stopPropagation(); $('yayinMenu').classList.toggle('gizli'); };
addEventListener('click', () => $('yayinMenu').classList.add('gizli'));
$('yayinMenu').onclick = e => { const b = e.target.closest('button'); if (!b) return; $('yayinMenu').classList.add('gizli'); ({ web: () => disaAktar('web'), scorm: () => disaAktar('scorm'), yedek: yedekAl, bulut: bulutRehberi })[b.dataset.d](); };

async function metinAl(yol) { const r = await fetch(yol, { cache: 'no-cache' }); if (!r.ok) throw new Error(yol + ' alınamadı'); return r; }
async function oynaticiDosyalari(z) {
  const html = (await (await metinAl('oynatici/index.html')).text()).replaceAll('"../lib/', '"./lib/').replaceAll('"../js/"', '"./js/"');
  await z.ekle('index.html', html);
  await z.ekle('oynatici.js', await (await metinAl('oynatici/oynatici.js')).text());
  await z.ekle('js/viewer.js', await (await metinAl('js/viewer.js')).text());
  await z.ekle('lib/three.module.js', await (await metinAl('lib/three.module.js')).arrayBuffer());
  await z.ekle('lib/addons/webxr/VRButton.js', await (await metinAl('lib/addons/webxr/VRButton.js')).text());
  await z.ekle('lib/LICENSE-three.txt', await (await metinAl('lib/LICENSE-three.txt')).text());
}
function temizProje() {
  const p = structuredClone(P), k = kullanilanVarliklar();
  for (const id of Object.keys(p.varliklar)) if (!k.has(id)) delete p.varliklar[id];
  p.uretici = 'Mode 3D Sanal Tur ' + SURUM; return p;
}
async function disaAktar(tur) {
  if (!P.sahneler.length) return tost('Önce panorama ekleyin');
  try {
    await D.projeKaydet(P);
    const z = new ZipYazici(), p = temizProje(), dosyalar = [];
    ilerleme('Oynatıcı hazırlanıyor…', 0.02);
    await oynaticiDosyalari(z);
    dosyalar.push('index.html', 'oynatici.js', 'js/viewer.js', 'lib/three.module.js', 'lib/addons/webxr/VRButton.js', 'lib/LICENSE-three.txt');
    await z.ekle('tur.json', JSON.stringify(p)); dosyalar.push('tur.json');
    const ids = Object.keys(p.varliklar);
    for (let i = 0; i < ids.length; i++) {
      const v = p.varliklar[ids[i]], ad = `varliklar/${ids[i]}.${v.uz}`;
      ilerleme(`Dosyalar paketleniyor ${i + 1}/${ids.length}`, 0.05 + 0.9 * i / ids.length);
      await z.ekle(ad, await D.varlikAl(P.id, ids[i])); dosyalar.push(ad);
    }
    await z.ekle('OKU-BENI.txt', okuBeni(tur)); dosyalar.push('OKU-BENI.txt');
    if (tur === 'scorm') await z.ekle('imsmanifest.xml', scormManifest(p, dosyalar));
    ilerleme('ZIP oluşturuluyor…', 0.98);
    const blob = z.blob();
    indir(blob, `${dosyaAdi(P.ad)}${tur === 'scorm' ? '_SCORM12' : '_web'}.zip`);
    ilerleme(null);
    modal(`<h3>${tur === 'scorm' ? 'SCORM 1.2 paketi' : 'Web turu'} hazır</h3><p>${boyutYaz(blob.size)} · ${dosyalar.length} dosya indirildi.</p>
      <p>${tur === 'scorm' ? 'ZIP dosyasını LMS’inize (Moodle: “SCORM paketi” etkinliği) olduğu gibi yükleyin. Tamamlanma ve puan LMS’e otomatik yazılır.' : 'ZIP’i açıp tüm dosyaları herhangi bir web sunucusuna / buluta yükleyin. Ayrıntılar için menüdeki <b>Buluta yayınlama rehberi</b>ne bakın.'}</p>
      <button class="btn ana" data-kapat>Tamam</button>`);
  } catch (e) { ilerleme(null); console.error(e); modal(`<h3>Dışa aktarılamadı</h3><p>${esc(e.message)}</p><p class="not">Editör bir web sunucusu üzerinden (http/https) açılmalıdır.</p><button class="btn" data-kapat>Tamam</button>`); }
}
function okuBeni(tur) {
  return `${P.ayarlar.baslik} — Mode 3D Sanal Tur ile hazırlanmıştır.\r\n\r\n` +
    (tur === 'scorm' ? 'Bu bir SCORM 1.2 paketidir. ZIP dosyasını LMS’e olduğu gibi yükleyin.\r\n' :
      'Klasörün tamamını herhangi bir statik web sunucusuna yükleyin (GitHub Pages, Netlify, cPanel/Plesk…).\r\nindex.html dosyasını açın. VR gözlük modu yalnızca HTTPS adreste çalışır.\r\nNot: Dosyayı bilgisayarda çift tıklayarak (file://) açmak tarayıcı güvenliği nedeniyle çalışmaz; yerel deneme için bir sunucu kullanın.\r\n') +
    `\r\nKlavye: ← → sahne, M metin, H harita, F tam ekran, A otomatik tur.\r\n`;
}
function scormManifest(p, dosyalar) {
  const x = s => esc(s);
  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="M3_${p.id}" version="1.0" xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.imsproject.org/xsd/imscp_rootv1p1p2 imscp_rootv1p1p2.xsd http://www.imsglobal.org/xsd/imsmd_rootv1p2p1 imsmd_rootv1p2p1.xsd http://www.adlnet.org/xsd/adlcp_rootv1p2 adlcp_rootv1p2.xsd">
  <metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
  <organizations default="ORG1"><organization identifier="ORG1"><title>${x(p.ayarlar.baslik)}</title>
    <item identifier="ITEM1" identifierref="RES1" isvisible="true"><title>${x(p.ayarlar.baslik)}</title>${p.sahneler.some(s => s.hotspotlar.some(h => h.tur === 'soru')) ? `<adlcp:masteryscore>${p.ayarlar.tamamlanma.gecmeNotu}</adlcp:masteryscore>` : ''}</item>
  </organization></organizations>
  <resources><resource identifier="RES1" type="webcontent" adlcp:scormtype="sco" href="index.html">
${dosyalar.map(d => `    <file href="${x(d)}"/>`).join('\n')}
  </resource></resources>
</manifest>`;
}
async function yedekAl() {
  await D.projeKaydet(P);
  const z = new ZipYazici(), ids = Object.keys(P.varliklar);
  await z.ekle('proje.json', JSON.stringify({ ...P, uretici: 'Mode 3D Sanal Tur ' + SURUM }));
  for (let i = 0; i < ids.length; i++) {
    ilerleme(`Yedek hazırlanıyor ${i + 1}/${ids.length}`, i / ids.length);
    const b = await D.varlikAl(P.id, ids[i]); if (b) await z.ekle(`varliklar/${ids[i]}.${P.varliklar[ids[i]].uz}`, b);
  }
  ilerleme(null);
  indir(z.blob('application/octet-stream'), dosyaAdi(P.ad) + '.mode3d');
  tost('Yedek indirildi');
}
function bulutRehberi() {
  const site = location.origin + location.pathname.replace(/[^/]*$/, '');
  modal(`<h3>Buluta yayınlama</h3>
    <p><b>1. Yayınla → Web turu (.zip)</b> ile turu indirin ve ZIP'i açın.</p>
    <p><b>2a. GitHub Pages (ücretsiz):</b> github.com'da yeni bir public depo açın → <i>Add file › Upload files</i> ile klasörün içeriğini yükleyin → <i>Settings › Pages › Branch: main / root › Save</i>. Adres: <code>https://KULLANICI.github.io/DEPO/</code></p>
    <p><b>2b. Netlify Drop (ücretsiz):</b> app.netlify.com/drop sayfasına klasörü sürükleyip bırakın.</p>
    <p><b>2c. Kendi sunucunuz:</b> cPanel/Plesk dosya yöneticisiyle public_html altına yükleyin.</p>
    <p>VR gözlük modu için adresin <b>https</b> olması gerekir.</p>
    <h4>Gömme kodu (web sitenize)</h4>
    <pre>&lt;iframe src="https://SITENIZ/tur/" width="100%" height="600" style="border:0" allow="fullscreen; xr-spatial-tracking; autoplay" allowfullscreen&gt;&lt;/iframe&gt;</pre>
    <p class="not">Editörün kendisi de statik bir uygulamadır; bu klasörü aynı şekilde yükleyerek ekibinizle bulutta kullanabilirsiniz. Şu an çalışan adres: ${esc(site)}</p>
    <button class="btn ana" data-kapat>Tamam</button>`);
}

// ---------- İÇE AKTARMA ----------
async function iceAktar(dosya) {
  try {
    ilerleme('Açılıyor: ' + dosya.name, 0.1);
    const d = await zipOku(dosya);
    const jsonAd = d['proje.json'] ? 'proje.json' : d['tur.json'] ? 'tur.json' : null;
    if (!jsonAd) throw new Error('Bu dosyada proje.json / tur.json bulunamadı.');
    const p = JSON.parse(await d[jsonAd].text());
    const eskiId = p.id; p.id = D.kimlik('p');
    if ((await D.projeler()).some(x => x.ad === p.ad)) p.ad += ' (içe aktarıldı)';
    const ids = Object.keys(p.varliklar || {});
    for (let i = 0; i < ids.length; i++) {
      ilerleme(`Dosyalar aktarılıyor ${i + 1}/${ids.length}`, 0.1 + 0.85 * i / ids.length);
      const v = p.varliklar[ids[i]], b = d[`varliklar/${ids[i]}.${v.uz}`];
      if (b) await D.varlikKaydet(p.id, ids[i], new Blob([b], { type: v.mime }));
    }
    await D.projeKaydet(p); ilerleme(null); tost('Proje açıldı'); projeAc(p.id);
    void eskiId;
  } catch (e) { ilerleme(null); modal(`<h3>Açılamadı</h3><p>${esc(e.message)}</p><button class="btn" data-kapat>Tamam</button>`); }
}

// Klasörden aktarma: (1) duraklar.json içeren Mode/Aksa web turu, (2) yalnız panorama görselleri
async function klasordenAktar(dosyalar) {
  const yol = f => f.webkitRelativePath.split('/').slice(1).join('/');
  const harita = Object.fromEntries(dosyalar.map(f => [yol(f), f]));
  const p = D.yeniProje(dosyalar[0].webkitRelativePath.split('/')[0]);
  const ekle = async (f, tur) => f ? await D.varlikEkle(p, f, tur) : null;
  try {
    if (harita['duraklar.json']) {
      const duraklar = JSON.parse(await harita['duraklar.json'].text());
      for (let i = 0; i < duraklar.length; i++) {
        const d = duraklar[i];
        ilerleme(`Durak aktarılıyor ${i + 1}/${duraklar.length}: ${d.ad}`, i / duraklar.length);
        const pano = harita[`img_mono/${d.id}.jpg`] || harita[`img/${d.id}.jpg`];
        if (!pano) continue;
        const s = D.yeniSahne(d.ad, await ekle(pano, 'panorama'));
        s.kucuk = await ekle(harita[`img_kucuk/${d.id}.jpg`], 'kucuk');
        s.metin = d.metin || ''; s.anlatim = await ekle(harita[`ses/${d.ses}`], 'ses'); s.ortam = await ekle(harita[`sfx/${d.ortam}`], 'ses');
        if (d.ufuk != null && d.ufuk !== 0.5) s.ufuk = +((d.ufuk - 0.5) * 180).toFixed(1);
        p.sahneler.push(s);
      }
      p.ayarlar.muzik = await ekle(harita['muzik/fon.mp3'], 'ses');
      const kapak = harita['img_kucuk/kapak.jpg']; if (kapak) p.ayarlar.kapak = await ekle(kapak, 'gorsel');
      p.ayarlar.otoTur = true;
      // ardışık sahneler arasında geçiş noktaları
      p.sahneler.forEach((s, i) => { const n = p.sahneler[i + 1]; if (n) s.hotspotlar.push({ id: D.kimlik('h'), tur: 'gecis', yaw: 0, pitch: -12, baslik: n.ad, metin: '', hedef: n.id }); });
    } else {
      P = p; const imgs = dosyalar.filter(f => f.type.startsWith('image/')).sort((a, b) => a.name.localeCompare(b.name, 'tr', { numeric: true }));
      await D.projeKaydet(p); ilerleme(null); await projeAc(p.id); return panoramaEkle(imgs);
    }
    await D.projeKaydet(p); ilerleme(null); tost(`${p.sahneler.length} sahne aktarıldı`); projeAc(p.id);
  } catch (e) { ilerleme(null); console.error(e); modal(`<h3>Aktarılamadı</h3><p>${esc(e.message)}</p><button class="btn" data-kapat>Tamam</button>`); }
}

// Uygulama dışından açılan .mode3d dosyaları (PWA dosya işleyici)
if ('launchQueue' in window) launchQueue.setConsumer(async l => { for (const h of l.files || []) iceAktar(await h.getFile()); });
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
window.__m3 = { get P() { return P; }, get g() { return g; }, sahneSec, projeAc, projeListesi, klasordenAktar, iceAktar, panoramaEkle, disaAktar, yedekAl, hotspotEkle };
projeListesi();
