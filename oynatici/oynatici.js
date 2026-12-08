// Mode 3D Sanal Tur — oynatıcı. Yayınlanan turda tur.json'u okur; editör önizlemesinde veriyi postMessage ile alır.
// SCORM 1.2 LMS'i varsa (window.API) gezilen sahne, kalınan yer ve soru puanını LMS'e yazar.
import { Goruntuleyici, IKONLAR, TEMEL_CSS, esc } from 'm3/viewer.js';

const $ = id => document.getElementById(id);
document.head.appendChild(Object.assign(document.createElement('style'), { textContent: TEMEL_CSS }));
const ONIZLEME = new URLSearchParams(location.search).has('onizleme');

// ---------- VERİ ----------
async function veriYukle() {
  if (!ONIZLEME) {
    const proje = await (await fetch('tur.json', { cache: 'no-cache' })).json();
    return { proje, url: id => id && proje.varliklar[id] ? `varliklar/${id}.${proje.varliklar[id].uz}` : null };
  }
  const hedef = window.opener || window.parent;
  return new Promise(ok => {
    addEventListener('message', function al(e) {
      if (e.data?.tip !== 'm3-proje') return;
      removeEventListener('message', al);
      const urller = {};
      for (const [id, b] of Object.entries(e.data.blobs)) urller[id] = URL.createObjectURL(b);
      ok({ proje: e.data.proje, url: id => urller[id] || null, baslangic: e.data.baslangic });
    });
    hedef.postMessage({ tip: 'm3-hazir' }, '*');
  });
}
const { proje: P, url: URL_, baslangic: ONIZ_BAS } = await veriYukle();
const A = P.ayarlar, S = P.sahneler;
if (!S.length) { document.body.innerHTML = '<p style="padding:40px;font:18px system-ui;color:#fff">Bu turda henüz sahne yok.</p>'; throw new Error('bos'); }
document.title = A.baslik || 'Sanal Tur';
document.documentElement.style.setProperty('--vurgu', A.vurgu || '#e9c46a');
document.documentElement.style.setProperty('--m3-vurgu', A.vurgu || '#e9c46a');

// ---------- SCORM 1.2 ----------
const scorm = (() => {
  let api = null;
  const bul = w => { for (let i = 0; w && i < 12; i++) { try { if (w.API) return w.API; } catch { return null; } if (w.parent === w) break; w = w.parent; } return null; };
  api = bul(window) || (window.opener ? bul(window.opener) : null);
  if (!api || ONIZLEME) return null;
  try { if (String(api.LMSInitialize('')) !== 'true') return null; } catch { return null; }
  const al = k => { try { return String(api.LMSGetValue(k) || ''); } catch { return ''; } };
  const yaz = (k, v) => { try { api.LMSSetValue(k, String(v)); } catch {} };
  const t0 = Date.now(); let bitti = false;
  const durum = al('cmi.core.lesson_status');
  if (!durum || durum === 'not attempted') yaz('cmi.core.lesson_status', 'incomplete');
  yaz('cmi.core.score.min', 0); yaz('cmi.core.score.max', 100);
  const kapat = () => {
    if (bitti) return; bitti = true;
    let s = (Date.now() - t0) / 1000; const h = Math.floor(s / 3600); s -= h * 3600; const m = Math.floor(s / 60); s -= m * 60;
    yaz('cmi.core.session_time', `${String(h).padStart(4, '0')}:${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`);
    const d = al('cmi.core.lesson_status'); yaz('cmi.core.exit', d === 'completed' || d === 'passed' ? '' : 'suspend');
    try { api.LMSCommit(''); api.LMSFinish(''); } catch {}
  };
  addEventListener('pagehide', kapat); addEventListener('beforeunload', kapat);
  return { al, yaz, kaydet: () => { try { api.LMSCommit(''); } catch {} }, durum: () => al('cmi.core.lesson_status') };
})();

// Durum: gezilen sahneler + cevaplanan sorular (SCORM suspend_data veya localStorage)
const KAYIT_ANAHTAR = 'm3-ilerleme-' + P.id;
let kayit = { g: [], c: {} };
try { kayit = JSON.parse((scorm ? scorm.al('cmi.suspend_data') : localStorage.getItem(KAYIT_ANAHTAR)) || '') || kayit; } catch {}
const gezilen = new Set(kayit.g), cevaplar = kayit.c || {};
const sorular = S.flatMap(s => s.hotspotlar.filter(h => h.tur === 'soru').map(h => h.id));

function ilerlemeYaz(sira) {
  kayit = { g: [...gezilen], c: cevaplar };
  const ham = JSON.stringify(kayit);
  if (!scorm) { try { localStorage.setItem(KAYIT_ANAHTAR, ham); } catch {} return; }
  scorm.yaz('cmi.suspend_data', ham.slice(0, 4000));
  scorm.yaz('cmi.core.lesson_location', sira);
  const ziyaret = gezilen.size / S.length * 100;
  const tm = A.tamamlanma || { tur: 'hepsi' };
  const tamam = tm.tur === 'yuzde' ? ziyaret >= tm.yuzde : gezilen.size >= S.length;
  const dogru = sorular.filter(id => cevaplar[id] === true).length;
  const puan = sorular.length ? Math.round(dogru / sorular.length * 100) : Math.round(ziyaret);
  scorm.yaz('cmi.core.score.raw', puan);
  const hepsiCevap = sorular.every(id => id in cevaplar);
  if (tamam && (!sorular.length || hepsiCevap)) {
    scorm.yaz('cmi.core.lesson_status', sorular.length ? (puan >= (tm.gecmeNotu ?? 70) ? 'passed' : 'failed') : 'completed');
  }
  scorm.kaydet();
}

// ---------- GÖRÜNTÜLEYİCİ ----------
const g = new Goruntuleyici($('sahne'));
g.otoDonus = +A.otoDonus || 0;
let sira = -1, mesgul = false, bekleyen = null;

// ---------- SES ----------
const anlatici = new Audio(), ortam = new Audio(), muzik = new Audio();
ortam.loop = true; muzik.loop = true;
let sessiz = localStorage.getItem('m3-sessiz') === '1', basladi = false, otoTur = !!A.otoTur;
const SEV = { anlatici: 1, ortam: 0.35, muzik: +A.muzikSeviye || 0.25 };
function sesUygula() {
  anlatici.muted = ortam.muted = muzik.muted = sessiz;
  $('sesDalga').style.display = sessiz ? 'none' : '';
  $('sesBtn').classList.toggle('acik', !sessiz);
}
function oynat(a, src, sev) {
  if (!src) { a.pause(); a.removeAttribute('src'); return; }
  if (a.dataset.k !== src) { a.src = src; a.dataset.k = src; }
  a.volume = sev; if (basladi) a.play().catch(() => {});
}
if (A.muzik) { muzik.src = URL_(A.muzik); }

// ---------- ARAYÜZ ----------
$('ustBaslik').textContent = A.baslik || '';
if (A.logo) { for (const i of [$('logo'), $('girisLogo')]) { i.src = URL_(A.logo); i.classList.remove('gizli'); } }
$('girisBaslik').textContent = A.baslik || 'Sanal Tur';
$('girisUst').textContent = A.altBaslik || '360° Sanal Tur';
$('girisAciklama').textContent = A.aciklama || '';
$('girisBilgi').innerHTML = [`${S.length} sahne`, S.some(s => s.anlatim) && 'Sesli anlatım', sorular.length && `${sorular.length} soru`, P.harita?.gorsel && 'Etkileşimli harita', navigator.xr && 'VR gözlük desteği'].filter(Boolean).map(x => `<span>• ${x}</span>`).join('');

const kucukler = S.map((s, i) => {
  const b = document.createElement('button'); b.className = 'kucuk'; b.title = s.ad;
  b.innerHTML = `<img loading="lazy" alt="" src="${URL_(s.kucuk || s.panorama)}"><b>${i + 1}</b><span>${esc(s.ad)}</span>`;
  b.onclick = () => { etkilesim(); git(i); }; $('serit').appendChild(b); return b;
});
if (P.harita?.gorsel) {
  $('haritaImg').src = URL_(P.harita.gorsel);
  S.forEach((s, i) => {
    if (!s.harita) return;
    const n = document.createElement('button'); n.className = 'hn'; n.textContent = i + 1; n.title = s.ad;
    n.style.left = s.harita.x * 100 + '%'; n.style.top = s.harita.y * 100 + '%';
    n.onclick = () => git(i); n.dataset.i = i; $('noktalar').appendChild(n);
  });
} else $('haritaBtn').classList.add('gizli');

function bildir(m) { const b = $('bildirim'); b.textContent = m; b.classList.add('gor'); clearTimeout(bildir.t); bildir.t = setTimeout(() => b.classList.remove('gor'), 2600); }
let metinAcik = localStorage.getItem('m3-metin') !== '0';
function metin(acik = !metinAcik) {
  metinAcik = acik; localStorage.setItem('m3-metin', acik ? '1' : '0');
  const varMi = !!S[sira]?.metin;
  $('altyazi').classList.toggle('gizli', !acik || !varMi);
  $('altGoster').classList.toggle('gizli', acik || !varMi);
  $('yaziBtn').classList.toggle('acik', acik);
}
function harita(ac = $('harita').classList.contains('gizli')) { $('harita').classList.toggle('gizli', !ac); $('haritaBtn').classList.toggle('acik', ac); }
let kelimeler = [], agirlik = [];
function arayuz(s, i) {
  $('sahneAd').textContent = s.ad;
  $('sayac').textContent = `${i + 1} / ${S.length}`;
  $('ilerleme').firstElementChild.style.width = ((i + 1) / S.length * 100) + '%';
  $('altBaslik').textContent = `${i + 1}. ${s.ad}`;
  $('altMetin').innerHTML = '';
  const kel = (s.metin || '').split(/\s+/).filter(Boolean);
  let top = 0; agirlik = kel.map(k => (top += k.length + 1));
  agirlik = agirlik.map(x => x / (top || 1));
  kelimeler = kel.map(k => { const e = document.createElement('span'); e.textContent = k + ' '; $('altMetin').appendChild(e); return e; });
  if (!s.anlatim) kelimeler.forEach(e => e.classList.add('okundu'));
  $('sesCubuk').firstElementChild.style.width = '0';
  kucukler.forEach((k, j) => { k.classList.toggle('aktif', j === i); k.classList.toggle('gezildi', gezilen.has(j)); });
  kucukler[i].scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  document.querySelectorAll('.hn').forEach(n => n.classList.toggle('aktif', +n.dataset.i === i));
  $('radar').style.display = s.harita ? '' : 'none';
  if (s.harita) { $('radar').style.left = s.harita.x * 100 + '%'; $('radar').style.top = s.harita.y * 100 + '%'; }
  metin(metinAcik);
}
g.onKare = () => {
  if (anlatici.duration && !anlatici.paused) {
    const f = anlatici.currentTime / anlatici.duration;
    $('sesCubuk').firstElementChild.style.width = f * 100 + '%';
    kelimeler.forEach((e, j) => e.classList.toggle('okundu', agirlik[j] <= f + 0.02));
  }
  const s = S[sira];
  if (s?.harita) $('radar').style.transform = `rotate(${(s.harita.yon || 0) + g.yaw}deg)`;
  if (basladi && performance.now() - g.sonEtkilesim > 9000 && !$('harita').matches(':hover') && $('pencere').classList.contains('gizli')) document.body.classList.add('sakin');
};

// ---------- SAHNE GEÇİŞİ ----------
async function git(i) {
  i = (i + S.length) % S.length;
  if (mesgul) { bekleyen = i; return; }
  mesgul = true;
  try {
    clearTimeout(otoZ);
    const s = S[i];
    anlatici.pause();
    await g.sahneAc(URL_(s.panorama), { ...s.baslangic, egim: s.ufuk || 0, gecis: sira !== -1 });
    sira = i; gezilen.add(i);
    g.hotspotlariKur(s.hotspotlar);
    arayuz(s, i);
    oynat(ortam, URL_(s.ortam), SEV.ortam);
    if (s.anlatim) { anlatici.src = URL_(s.anlatim); anlatici.volume = SEV.anlatici; if (basladi) anlatici.play().catch(() => {}); }
    else if (basladi && otoTur) otoZ = setTimeout(() => git(sira + 1), 12000);
    ilerlemeYaz(i);
    onYukle(i + 1);
  } catch (e) { console.error(e); bildir('Görsel yüklenemedi.'); }
  finally { mesgul = false; if (bekleyen !== null) { const b = bekleyen; bekleyen = null; if (b !== sira) git(b); } }
}
const onbellek = new Set();
function onYukle(i) { const s = S[(i + S.length) % S.length]; const u = URL_(s.panorama); if (u && !onbellek.has(u)) { onbellek.add(u); fetch(u).catch(() => {}); } }
let otoZ = 0;
anlatici.addEventListener('ended', () => {
  kelimeler.forEach(e => e.classList.add('okundu'));
  if (otoTur && sira < S.length - 1) otoZ = setTimeout(() => git(sira + 1), 2500);
});

// ---------- HOTSPOT ----------
g.onHotspot = h => {
  etkilesim();
  if (h.tur === 'gecis') { const j = S.findIndex(s => s.id === h.hedef); if (j >= 0) { git(j); if (h.hedefBakis) setTimeout(() => g.bak(h.hedefBakis.yaw, h.hedefBakis.pitch), 600); } return; }
  if (h.tur === 'link') { if (h.url) open(h.url, '_blank', 'noopener'); return; }
  if (h.tur === 'ses') { const a = new Audio(URL_(h.medya)); a.muted = sessiz; a.play().catch(() => {}); bildir('▶ ' + (h.baslik || 'Ses')); return; }
  let ic = `<h3>${esc(h.baslik || '')}</h3>`;
  if (h.tur === 'gorsel' && h.medya) ic += `<img src="${URL_(h.medya)}" alt="">`;
  if (h.tur === 'video') ic += h.medya ? `<video src="${URL_(h.medya)}" controls autoplay playsinline></video>` : (h.url ? `<video src="${esc(h.url)}" controls autoplay playsinline></video>` : '');
  if (h.metin) ic += `<div class="metin">${esc(h.metin)}</div>`;
  if (h.tur === 'soru') {
    const q = h.soru || { metin: '', secenekler: [] };
    ic += `<div class="metin">${esc(q.metin)}</div>` + q.secenekler.map((s, j) => `<button class="secenek" data-j="${j}">${esc(s)}</button>`).join('') + '<div id="sonuc"></div>';
  }
  pencere(ic);
  if (h.tur === 'soru') {
    const q = h.soru; const onceki = h.id in cevaplar;
    document.querySelectorAll('.secenek').forEach(b => b.onclick = () => {
      const j = +b.dataset.j, dogru = j === +q.dogru;
      document.querySelectorAll('.secenek').forEach(x => { x.disabled = true; if (+x.dataset.j === +q.dogru) x.classList.add('dogru'); });
      if (!dogru) b.classList.add('yanlis');
      $('sonuc').textContent = (dogru ? '✓ Doğru! ' : '✗ Yanlış. ') + (q.aciklama || '');
      if (!onceki) { cevaplar[h.id] = dogru; ilerlemeYaz(sira); }
    });
  }
};
g.onVrTetik = () => git(sira + 1);
function pencere(html) {
  $('pIcerik').innerHTML = html; $('pencere').classList.remove('gizli');
  anlatici.dataset.devam = anlatici.paused ? '' : '1'; anlatici.pause();
}
function pencereKapat() {
  $('pencere').classList.add('gizli'); $('pIcerik').innerHTML = '';
  if (anlatici.dataset.devam) anlatici.play().catch(() => {});
}
$('pKapat').onclick = pencereKapat;
$('pencere').onclick = e => { if (e.target.id === 'pencere') pencereKapat(); };

// ---------- KONTROLLER ----------
function etkilesim() { g.sonEtkilesim = performance.now(); document.body.classList.remove('sakin'); }
addEventListener('pointermove', etkilesim);
$('onceki').onclick = () => git(sira - 1);
$('sonraki').onclick = () => git(sira + 1);
$('yaziBtn').onclick = () => metin();
$('altGizle').onclick = () => metin(false);
$('altGoster').onclick = () => metin(true);
$('haritaBtn').onclick = () => harita();
$('sesBtn').onclick = () => { sessiz = !sessiz; localStorage.setItem('m3-sessiz', sessiz ? '1' : '0'); sesUygula(); };
$('tamBtn').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
function otoAyarla(v) { otoTur = v; $('otoBtn').classList.toggle('acik', v); bildir(v ? 'Otomatik tur açık' : 'Otomatik tur kapalı'); if (v && anlatici.paused && basladi) otoZ = setTimeout(() => git(sira + 1), 3000); else clearTimeout(otoZ); }
$('otoBtn').onclick = () => otoAyarla(!otoTur);
$('otoBtn').classList.toggle('acik', otoTur);
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  etkilesim();
  if (e.key === 'Escape') pencereKapat();
  else if (e.key === 'ArrowRight') git(sira + 1);
  else if (e.key === 'ArrowLeft') git(sira - 1);
  else if (e.key === 'm' || e.key === 'M') metin();
  else if (e.key === 'h' || e.key === 'H') harita();
  else if (e.key === 'f' || e.key === 'F') $('tamBtn').click();
  else if (e.key === 'a' || e.key === 'A') otoAyarla(!otoTur);
});
sesUygula();

// ---------- BAŞLANGIÇ ----------
function basla() {
  if (basladi) return; basladi = true;
  $('giris').classList.add('kapan'); setTimeout(() => $('giris').remove(), 900);
  if (A.muzik) oynat(muzik, URL_(A.muzik), SEV.muzik);
  if (S[sira]?.anlatim) anlatici.play().catch(() => {});
  else if (otoTur) otoZ = setTimeout(() => git(sira + 1), 12000);
  if (ortam.src) ortam.play().catch(() => {});
  etkilesim();
}
$('basla').onclick = basla;
let ilk = 0;
if (ONIZ_BAS != null) ilk = ONIZ_BAS;
else if (scorm) { const l = parseInt(scorm.al('cmi.core.lesson_location'), 10); if (l > 0 && l < S.length) ilk = l; }
$('yuk').firstElementChild.style.width = '40%';
await git(ilk);
$('yuk').firstElementChild.style.width = '100%';
$('basla').disabled = false;
if (A.girisEkrani === false || ONIZLEME) basla();
