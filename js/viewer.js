// Mode 3D Sanal Tur — ortak 360° görüntüleyici motoru (editör ve oynatıcı aynı motoru kullanır).
// Açılar derece: yaw (sağa +), pitch (yukarı +). yaw=0 panoramanın tam ortası (u=0.5).
import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';

const D2R = Math.PI / 180;

export function yonVektor(yaw, pitch, r = 1) {
  const y = yaw * D2R, p = pitch * D2R;
  return new THREE.Vector3(Math.sin(y) * Math.cos(p) * r, Math.sin(p) * r, -Math.cos(y) * Math.cos(p) * r);
}

export const IKONLAR = {
  gecis: '<svg viewBox="0 0 24 24"><path d="M12 4l7 8h-4v8H9v-8H5z"/></svg>',
  bilgi: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M11 10h2v8h-2zM11 6h2v2h-2z"/></svg>',
  gorsel: '<svg viewBox="0 0 24 24"><path d="M4 5h16v14H4z" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M6 17l4-5 3 3 2-2 3 4z"/></svg>',
  video: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>',
  ses: '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 8a5 5 0 0 1 0 8" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  link: '<svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.6 0l3-3a4 4 0 0 0-5.6-5.6l-1 1M14 10a4 4 0 0 0-5.6 0l-3 3a4 4 0 0 0 5.6 5.6l1-1" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>',
  soru: '<svg viewBox="0 0 24 24"><path d="M9 9a3 3 0 1 1 4 2.8c-.8.4-1 1-1 1.7V15" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M11 17h2v2h-2z"/></svg>',
};
export const TUR_ADLARI = { gecis: 'Geçiş', bilgi: 'Bilgi', gorsel: 'Görsel', video: 'Video', ses: 'Ses', link: 'Bağlantı', soru: 'Soru' };

export class Goruntuleyici {
  constructor(kap, { vr = true, katman = null } = {}) {
    this.kap = kap;
    this.yaw = 0; this.pitch = 0; this.fov = 75;
    this.hedefFov = 75; this.hiz = 0; this.otoDonus = 0; this.sonEtkilesim = performance.now();
    this.hotspotlar = []; this.onHotspot = null; this.onTikla = null; this.onKare = null;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.xr.enabled = vr;
    this.renderer.xr.setReferenceSpaceType('local');
    kap.appendChild(this.renderer.domElement);
    this.maksDoku = this.renderer.capabilities.maxTextureSize;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(75, 1, 0.1, 1000);
    this.rig = new THREE.Group(); this.rig.add(this.camera); this.scene.add(this.rig);
    const geo = new THREE.SphereGeometry(50, 96, 64); geo.scale(-1, 1, 1);
    this.malzeme = new THREE.MeshBasicMaterial({ color: 0x111111 });
    this.kure = new THREE.Mesh(geo, this.malzeme);
    this.kure.rotation.order = 'YXZ'; this.kure.rotation.y = -Math.PI / 2;
    this.scene.add(this.kure);
    this.spriteGrup = new THREE.Group(); this.scene.add(this.spriteGrup);
    // DOM katmanı: hotspot simgeleri
    this.katman = katman || Object.assign(document.createElement('div'), { className: 'm3-katman' });
    if (!katman) kap.appendChild(this.katman);
    this.perde = Object.assign(document.createElement('div'), { className: 'm3-perde' });
    kap.appendChild(this.perde);
    if (vr && navigator.xr) {
      this.vrDugme = VRButton.createButton(this.renderer);
      this.vrDugme.classList.add('m3-vr');
      // Yalnız VR destekleyen cihazlarda (gözlük/Quest tarayıcısı) göster
      navigator.xr.isSessionSupported('immersive-vr').then(ok => { if (ok) kap.appendChild(this.vrDugme); }).catch(() => {});
      this._kumandalar();
    }
    this._girdi();
    new ResizeObserver(() => this.boyutla()).observe(kap); this.boyutla();
    this.renderer.setAnimationLoop(t => this._kare(t));
    this._onceki = performance.now();
  }

  boyutla() {
    const w = this.kap.clientWidth || 1, h = this.kap.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%'; this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  // Görseli yükle; GPU sınırını aşarsa küçült. kaynak: URL veya Blob
  async dokuYukle(kaynak) {
    const blob = kaynak instanceof Blob ? kaynak : await (await fetch(kaynak)).blob();
    // ImageBitmap'te WebGL flipY uygulanmaz; dikey çevirmeyi çözerken yapıyoruz (tuval yolu da aynı içeriği kullanır).
    let bmp = await createImageBitmap(blob, { imageOrientation: 'flipY' });
    const maks = Math.min(this.maksDoku, 8192);
    if (bmp.width > maks) {
      const c = document.createElement('canvas'); c.width = maks; c.height = Math.round(maks * bmp.height / bmp.width);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.(); bmp = c;
    }
    const t = new THREE.Texture(bmp); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
    t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    return t;
  }

  async sahneAc(kaynak, { yaw = 0, pitch = 0, fov = 75, egim = 0, gecis = true } = {}) {
    if (gecis) await this.karart(1, 350);
    const t = await this.dokuYukle(kaynak);
    const eski = this.malzeme.map;
    this.malzeme.map = t; this.malzeme.color.set(0xffffff); this.malzeme.needsUpdate = true;
    eski?.dispose();
    this.kure.rotation.x = egim * D2R;
    this.yaw = yaw; this.pitch = pitch; this.fov = this.hedefFov = fov; this.hiz = 0;
    if (gecis) await this.karart(0, 500);
  }

  karart(hedef, ms) {
    return new Promise(r => {
      this.perde.style.transition = `opacity ${ms}ms`; this.perde.style.opacity = hedef;
      setTimeout(r, ms);
    });
  }

  hotspotlariKur(liste, ikonFn) {
    this.katman.innerHTML = ''; this.spriteGrup.clear();
    this.hotspotlar = liste.map(h => {
      const el = document.createElement('button');
      el.className = 'm3-hs m3-hs-' + h.tur; el.dataset.id = h.id;
      el.innerHTML = (ikonFn ? ikonFn(h) : IKONLAR[h.tur] || IKONLAR.bilgi) + (h.baslik ? `<span>${esc(h.baslik)}</span>` : '');
      el.addEventListener('pointerdown', e => e.stopPropagation());
      el.addEventListener('click', e => { e.stopPropagation(); this.onHotspot?.(h, el); });
      this.katman.appendChild(el);
      const sp = this._sprite(h); this.spriteGrup.add(sp);
      return { h, el, sp };
    });
  }

  _sprite(h) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(11,13,16,.72)'; g.beginPath(); g.arc(64, 64, 58, 0, 7); g.fill();
    g.strokeStyle = '#e9c46a'; g.lineWidth = 6; g.stroke();
    g.fillStyle = '#e9c46a'; g.font = 'bold 64px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText({ gecis: '➜', bilgi: 'i', gorsel: '▣', video: '▶', ses: '♪', link: '↗', soru: '?' }[h.tur] || 'i', 64, 68);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
    sp.position.copy(yonVektor(h.yaw, h.pitch, 20)); sp.scale.set(1.6, 1.6, 1); sp.userData.h = h; sp.renderOrder = 2;
    return sp;
  }

  ekrandanAci(x, y) {   // istemci koordinatı → yaw/pitch
    const r = this.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector3(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1, 0.5).unproject(this.camera).sub(this.camera.getWorldPosition(new THREE.Vector3())).normalize();
    return { yaw: norm(Math.atan2(v.x, -v.z) / D2R), pitch: Math.asin(Math.max(-1, Math.min(1, v.y))) / D2R };
  }

  bak(yaw, pitch, fov) { this.yaw = yaw; this.pitch = pitch; if (fov) this.fov = this.hedefFov = fov; }
  gorunum() { return { yaw: +norm(this.yaw).toFixed(2), pitch: +this.pitch.toFixed(2), fov: +this.fov.toFixed(1) }; }

  _girdi() {
    const cv = this.renderer.domElement; let surukle = null, iki = null, tiklama = null;
    cv.style.touchAction = 'none'; cv.style.cursor = 'grab';
    const isaretler = new Map();
    cv.addEventListener('pointerdown', e => {
      cv.setPointerCapture(e.pointerId); isaretler.set(e.pointerId, e); this._surukleniyor = true;
      this.sonEtkilesim = performance.now(); this.hiz = 0;
      if (isaretler.size === 2) { const [a, b] = [...isaretler.values()]; iki = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), fov: this.hedefFov }; surukle = null; return; }
      surukle = { x: e.clientX, y: e.clientY, yaw: this.yaw, pitch: this.pitch, t: performance.now() };
      tiklama = { x: e.clientX, y: e.clientY, t: performance.now() };
      cv.style.cursor = 'grabbing';
    });
    cv.addEventListener('pointermove', e => {
      if (!isaretler.has(e.pointerId)) return;
      isaretler.set(e.pointerId, e); this.sonEtkilesim = performance.now();
      if (iki && isaretler.size === 2) { const [a, b] = [...isaretler.values()]; const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); this.hedefFov = sinir(iki.fov * iki.d / d, 30, 100); return; }
      if (!surukle) return;
      const k = this.fov / this.kap.clientHeight;
      const yeniYaw = surukle.yaw - (e.clientX - surukle.x) * k, yeniPitch = sinir(surukle.pitch + (e.clientY - surukle.y) * k, -89, 89);
      const dt = Math.max(1, performance.now() - surukle.t);
      this.hiz = (yeniYaw - this.yaw) / dt * 1000; this.yaw = yeniYaw; this.pitch = yeniPitch;
    });
    const birak = e => {
      isaretler.delete(e.pointerId); cv.style.cursor = 'grab';
      if (tiklama && Math.hypot(e.clientX - tiklama.x, e.clientY - tiklama.y) < 6 && performance.now() - tiklama.t < 400) {
        this.hiz = 0; this.onTikla?.(this.ekrandanAci(e.clientX, e.clientY), e);
      }
      tiklama = null; if (isaretler.size < 2) iki = null; if (!isaretler.size) { surukle = null; this._surukleniyor = false; }
    };
    cv.addEventListener('pointerup', birak); cv.addEventListener('pointercancel', birak);
    cv.addEventListener('wheel', e => { e.preventDefault(); this.sonEtkilesim = performance.now(); this.hedefFov = sinir(this.hedefFov + e.deltaY * 0.04, 30, 100); }, { passive: false });
  }

  _kumandalar() {
    const ray = new THREE.Raycaster();
    for (let i = 0; i < 2; i++) {
      const k = this.renderer.xr.getController(i);
      const cizgi = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: 0xe9c46a }));
      cizgi.scale.z = 30; k.add(cizgi); this.rig.add(k);
      k.addEventListener('selectstart', () => {
        const m = new THREE.Matrix4().extractRotation(k.matrixWorld);
        ray.ray.origin.setFromMatrixPosition(k.matrixWorld); ray.ray.direction.set(0, 0, -1).applyMatrix4(m);
        const vur = ray.intersectObjects(this.spriteGrup.children)[0];
        if (vur) this.onHotspot?.(vur.object.userData.h, null);
        else this.onVrTetik?.();
      });
    }
  }

  _kare() {
    const simdi = performance.now(), dt = Math.min(0.1, (simdi - this._onceki) / 1000); this._onceki = simdi;
    const xr = this.renderer.xr.isPresenting;
    if (!xr) {
      if (Math.abs(this.hiz) > 0.5 && !this._surukleniyor) { this.yaw += this.hiz * dt; this.hiz *= Math.pow(0.03, dt); }
      if (this.otoDonus && simdi - this.sonEtkilesim > 5000) this.yaw += this.otoDonus * dt * Math.min(1, (simdi - this.sonEtkilesim - 5000) / 2500);
      this.fov += (this.hedefFov - this.fov) * Math.min(1, dt * 10);
      this.camera.fov = this.fov; this.camera.updateProjectionMatrix();
      this.camera.rotation.set(this.pitch * D2R, -this.yaw * D2R, 0, 'YXZ');
    }
    this.spriteGrup.visible = xr;
    this.katman.style.display = xr ? 'none' : '';
    if (!xr) {
      const w = this.kap.clientWidth, h = this.kap.clientHeight;
      this.camera.updateMatrixWorld();
      const v = new THREE.Vector3();
      for (const o of this.hotspotlar) {
        v.copy(yonVektor(o.h.yaw, o.h.pitch, 10)).applyMatrix4(this.camera.matrixWorldInverse);
        if (v.z >= -0.1) { o.el.style.visibility = 'hidden'; continue; }
        v.applyMatrix4(this.camera.projectionMatrix);
        o.el.style.visibility = 'visible';
        o.el.style.transform = `translate(${(v.x + 1) / 2 * w}px, ${(1 - v.y) / 2 * h}px) translate(-50%, -50%)`;
      }
    }
    this.onKare?.(dt);
    this.renderer.render(this.scene, this.camera);
  }
}

export function norm(a) { a = ((a + 180) % 360 + 360) % 360 - 180; return a; }
export function sinir(x, a, b) { return Math.max(a, Math.min(b, x)); }
export function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

export const TEMEL_CSS = `
.m3-katman{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.m3-hs{position:absolute;left:0;top:0;pointer-events:auto;display:flex;align-items:center;gap:6px;padding:0;border:0;background:none;cursor:pointer;color:var(--m3-vurgu,#e9c46a);font:600 13px/1.2 system-ui,sans-serif}
.m3-hs svg{width:38px;height:38px;padding:8px;border-radius:50%;background:rgba(11,13,16,.68);border:2px solid currentColor;fill:currentColor;box-shadow:0 2px 10px rgba(0,0,0,.45);transition:transform .2s}
.m3-hs:hover svg{transform:scale(1.15)}
.m3-hs-gecis svg{animation:m3nabiz 2s infinite}
.m3-hs span{background:rgba(11,13,16,.72);color:#fff;padding:4px 9px;border-radius:999px;white-space:nowrap;opacity:0;transition:opacity .2s;pointer-events:none}
.m3-hs:hover span,.m3-hs.secili span{opacity:1}
.m3-hs.secili svg{outline:3px solid #fff;outline-offset:2px}
@keyframes m3nabiz{0%,100%{box-shadow:0 0 0 0 rgba(233,196,106,.55)}50%{box-shadow:0 0 0 10px rgba(233,196,106,0)}}
.m3-perde{position:absolute;inset:0;background:#000;opacity:0;pointer-events:none}
.m3-vr{position:absolute!important;top:auto!important;bottom:150px!important;left:auto!important;right:12px!important;z-index:5!important;width:auto!important;padding:8px 14px!important;font:600 13px system-ui!important;border-radius:999px!important;background:rgba(11,13,16,.7)!important;border:1px solid rgba(255,255,255,.3)!important}
`;
