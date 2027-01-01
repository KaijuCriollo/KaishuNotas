// Kaishu — notas, proyectos y correo, sincronizados con Firebase.
const CFG = self.KAISHU_CONFIG || {};
const HAS_FB = !!(CFG.firebase && CFG.firebase.apiKey);
const HAS_GMAIL = !!CFG.googleClientId;
const FB = 'https://www.gstatic.com/firebasejs/10.14.1/';
const GMAIL_SCOPE = 'openid email https://www.googleapis.com/auth/gmail.metadata';

const $ = (id) => document.getElementById(id);
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} },
  json(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch (e) { return d; } }
};
const ss = {
  json(k, d) { try { const v = JSON.parse(sessionStorage.getItem(k)); return v ?? d; } catch (e) { return d; } },
  set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};

/* ---------- Fechas ---------- */
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const today = () => ymd(new Date());
const daysBetween = (a, b) => {
  const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
};
const hm = (d) => pad(d.getHours()) + ':' + pad(d.getMinutes());
const dayFmt = new Intl.DateTimeFormat('es-AR', { weekday: 'short', day: 'numeric', month: 'short' });
function dueLabel(ms) {
  const now = Date.now(), d = new Date(ms);
  if (ms < now) {
    const mins = Math.round((now - ms) / 60000);
    if (mins < 60) return 'vencida hace ' + Math.max(1, mins) + ' min';
    if (mins < 1440) return 'vencida hace ' + Math.round(mins / 60) + ' h';
    const dd = Math.round(mins / 1440);
    return 'vencida hace ' + dd + (dd === 1 ? ' día' : ' días');
  }
  const diff = daysBetween(today(), ymd(d));
  if (diff === 0) return 'vence hoy ' + hm(d);
  if (diff === 1) return 'vence mañana ' + hm(d);
  return 'vence ' + dayFmt.format(d).replace(/\./g, '') + ' ' + hm(d);
}
const toLocalInput = (ms) => { const d = new Date(ms); return ymd(d) + 'T' + hm(d); };
const fromLocalInput = (v) => { if (!v) return null; const t = new Date(v).getTime(); return isNaN(t) ? null : t; };
function ago(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'recién';
  if (m < 60) return 'hace ' + m + ' min';
  if (m < 1440) return 'hace ' + Math.round(m / 60) + ' h';
  return 'hace ' + Math.round(m / 1440) + ' d';
}

const REMIND = [['', 'Sin aviso'], ['0', 'Al vencer'], ['15', '15 min antes'], ['60', '1 hora antes'], ['1440', '1 día antes']];
const REPEAT = [['', 'No se repite'], ['d1', 'Todos los días'], ['wd', 'De lunes a viernes'], ['w1', 'Cada semana'], ['w2', 'Cada 2 semanas'], ['m1', 'Cada mes'], ['y1', 'Cada año']];
const repeatName = (c) => (REPEAT.find((x) => x[0] === c) || ['', ''])[1].toLowerCase();
const LINK_SVG = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"></path><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"></path></svg>';
const okLink = (u) => typeof u === 'string' && /^https?:\/\//i.test(u);
function normLink(v) { v = (v || '').trim(); if (!v) return ''; return /^https?:\/\//i.test(v) ? v : 'https://' + v; }
const effCreated = (i) => (i.start && i.start > i.created ? i.start : i.created);
const STATUS = [['idea', 'Idea'], ['marcha', 'En marcha'], ['pausa', 'En pausa'], ['hecho', 'Hecho']];
const statusName = (s) => (STATUS.find((x) => x[0] === s) || STATUS[0])[1];

/* ---------- Estado ---------- */
let items = new Map();
let meta = {};
let backend = null;
let user = null;
let pushOn = false;
let mkc = ls.get('kaishu2.mkc', '0') === '1';
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let typedGreeting = false, typing = null;
// En la compu saluda como Jarvis: según la hora y con nombre y apellido. En el celu, corto para que entre.
matchMedia('(min-width: 1000px)').addEventListener('change', () => { if (typeof render === 'function') render(); });
function greeting(name, small) {
  const parts = name.split(/\s+/).filter(Boolean);
  const first = parts[0] || name, last = parts.length > 1 ? parts[parts.length - 1] : '';
  // Modo personal: nombre y apellido. MKC: "Sr." y el apellido, como Jarvis
  const who = mkc && last ? 'Sr. ' + last : small || !last ? first : first + ' ' + last;
  if (small) return mkc && last ? who : 'Hola, ' + who;
  const h = new Date().getHours();
  const hi = h >= 6 && h < 12 ? 'Buenos días' : h >= 12 && h < 20 ? 'Buenas tardes' : 'Buenas noches';
  return hi + ', ' + who;
}
// Achica la letra del saludo lo justo para que el nombre entre completo (sin "…")
function fitBrand(text) {
  const b = $('brand');
  b.style.fontSize = '';
  if (!text.includes(' ', 6) || !matchMedia('(min-width: 1000px)').matches) return true;
  const keep = b.textContent;
  b.textContent = text;
  let size = parseFloat(getComputedStyle(b).fontSize);
  while (b.scrollWidth > b.clientWidth + 1 && size > 20) { size -= 1; b.style.fontSize = size + 'px'; }
  const fits = b.scrollWidth <= b.clientWidth + 1;
  b.textContent = keep;
  return fits;
}
let fittedFor = '', fitW = 0, fitText = '', shortGreet = '';
function setGreeting(text) {
  const key = text + '|' + innerWidth;
  fitText = text;
  if (fittedFor !== key) {
    fittedFor = key;
    // Si ni achicando entra (ventana muy angosta), se saca el "Buenas noches" y queda el nombre completo
    if (!fitBrand(text)) { const short = 'Hola, ' + text.split(', ').slice(1).join(', '); fitBrand(short); shortGreet = short; } else shortGreet = '';
    fitW = $('brand').clientWidth;
  }
  if (shortGreet) text = shortGreet;
  if (typedGreeting) $('brand').textContent = text;
  else typeGreeting(text);
}
addEventListener('resize', () => { fittedFor = ''; });
// Si el espacio del saludo cambia (cargan clima y dólar, se agranda la ventana), se vuelve a ajustar
if ('ResizeObserver' in window) new ResizeObserver(() => {
  const w = $('brand').clientWidth;
  if (fitText && Math.abs(w - fitW) > 2) { fitW = w; fittedFor = ''; setGreeting(fitText); }
}).observe($('brand'));
function typeGreeting(text) {
  if (typing === text) return;
  typing = text;
  const b = $('brand');
  if (calm()) { b.textContent = text; typedGreeting = true; return; }
  let i = 0;
  b.classList.add('typing');
  const step = () => {
    if (typing !== text) return;
    b.textContent = text.slice(0, ++i);
    if (text[i - 1] !== ' ') sfx('type');
    if (i < text.length) setTimeout(step, 55);
    else { b.classList.remove('typing'); typedGreeting = true; }
  };
  step();
}
/* ---------- Sonidos de interfaz (sintetizados, sin archivos) ---------- */
let audioCtx = null;
const sfxOn = () => ls.get('kaishu2.sfx', '1') === '1';
function audio() {
  if (!audioCtx) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; audioCtx = new C(); }
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}
// El navegador no deja sonar nada hasta que tocás algo: el primer toque "enciende" el audio
addEventListener('pointerdown', () => { if (sfxOn()) audio(); }, { capture: true });
function tone(f1, f2, dur, type, vol, delay, cut) {
  const a = audioCtx;
  if (!a || a.state !== 'running') return;
  const t = a.currentTime + (delay || 0);
  const o = a.createOscillator(), g = a.createGain();
  o.type = type || 'sine';
  o.frequency.setValueAtTime(f1, t);
  if (f2 !== f1) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let node = o;
  if (cut) { const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; o.connect(f); node = f; }
  node.connect(g).connect(a.destination);
  o.start(t); o.stop(t + dur + 0.03);
}
function hiss(dur, vol, freq, delay) {
  const a = audioCtx;
  if (!a || a.state !== 'running') return;
  const t = a.currentTime + (delay || 0);
  const buf = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * (Math.random() < 0.3 ? 1 : 0.2);
  const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  s.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(a.destination); s.start(t);
}
const SFX = {
  tick: () => tone(2300, 2300, 0.03, 'sine', 0.02),
  open: () => tone(900, 1700, 0.07, 'sine', 0.025),
  type: () => tone(1500 + Math.random() * 600, 1500, 0.018, 'square', 0.006, 0, 3000),
  add: () => { tone(520, 1040, 0.09, 'sine', 0.04); tone(1560, 1560, 0.05, 'sine', 0.02, 0.08); },
  done: () => { tone(880, 880, 0.07, 'triangle', 0.05); tone(1320, 1320, 0.11, 'triangle', 0.05, 0.07); },
  undo: () => { tone(660, 660, 0.06, 'triangle', 0.04); tone(440, 440, 0.09, 'triangle', 0.04, 0.06); },
  up: () => { tone(90, 720, 0.42, 'sawtooth', 0.03, 0, 1400); tone(1440, 1440, 0.08, 'sine', 0.03, 0.4); tone(2160, 2160, 0.1, 'sine', 0.02, 0.47); },
  down: () => { tone(720, 80, 0.4, 'sawtooth', 0.028, 0, 1200); },
  zap: () => { hiss(0.09, 0.06, 3200); hiss(0.06, 0.05, 1400, 0.11); tone(60, 40, 0.15, 'square', 0.02, 0, 400); }
};
function sfx(name) {
  const a = audioCtx;
  if (!sfxOn() || !a) return;
  const play = () => { try { SFX[name] && SFX[name](); } catch (e) { /* sin audio */ } };
  if (a.state === 'running') play();
  else if (navigator.userActivation && navigator.userActivation.isActive) a.resume().then(play).catch(() => {});
}

/* ---------- HUD vivo: barrido holográfico y fondo que sigue al mouse ---------- */
function holoSweep(panel) {
  if (calm() || document.hidden) return;
  if (!panel) {
    const list = [...document.querySelectorAll('.page > .panel')].filter((p) => { const r = p.getBoundingClientRect(); return r.width > 0 && r.left < innerWidth && r.right > 0; });
    panel = list[Math.floor(Math.random() * list.length)];
  }
  if (!panel || panel.querySelector('.holo')) return;
  const h = document.createElement('div');
  h.className = 'holo';
  h.setAttribute('aria-hidden', 'true');
  panel.append(h);
  setTimeout(() => h.remove(), 2200);
}
(function holoLoop() { setTimeout(() => { holoSweep(); holoLoop(); }, 16000 + Math.random() * 18000); })();
if (matchMedia('(pointer: fine)').matches) {
  let tx = 0, ty = 0, cx = 0, cy = 0, raf = 0;
  const bgEl = document.getElementById('bg');
  const step = () => {
    cx += (tx - cx) * 0.07; cy += (ty - cy) * 0.07;
    bgEl.style.transform = 'translate3d(' + cx.toFixed(2) + 'px,' + cy.toFixed(2) + 'px,0) scale(1.05)';
    raf = Math.abs(tx - cx) + Math.abs(ty - cy) > 0.05 ? requestAnimationFrame(step) : 0;
  };
  addEventListener('pointermove', (e) => {
    if (calm()) return;
    tx = (e.clientX / innerWidth - 0.5) * -22; ty = (e.clientY / innerHeight - 0.5) * -14;
    if (!raf) raf = requestAnimationFrame(step);
  }, { passive: true });
}

/* ---------- Consola HUD: los avisos se tipean como en una terminal ---------- */
function hudLog(msg) {
  const box = document.getElementById('hudlog');
  const line = document.createElement('div');
  line.className = 'hl-line';
  const now = new Date();
  const ts = document.createElement('span'); ts.className = 'hl-ts'; ts.textContent = hm(now) + ':' + pad(now.getSeconds());
  const pr = document.createElement('span'); pr.className = 'hl-pr'; pr.textContent = '›';
  const tx = document.createElement('span'); tx.className = 'hl-tx';
  line.append(pr, ts, tx);
  box.append(line);
  while (box.children.length > 2) box.firstElementChild.remove();
  if (calm()) tx.textContent = msg;
  else {
    let i = 0;
    tx.classList.add('typing');
    const step = () => { tx.textContent = msg.slice(0, ++i); if (i < msg.length) setTimeout(step, 16); else tx.classList.remove('typing'); };
    step();
  }
  setTimeout(() => { line.classList.add('out'); setTimeout(() => line.remove(), 450); }, 4500 + msg.length * 16);
}
function drawFx() {
  const s = sfxOn(), c = ls.get('kaishu2.console', '1') === '1';
  $('sfxToggle').textContent = s ? 'Sonidos: sí' : 'Sonidos: no';
  $('conToggle').textContent = c ? 'Avisos: consola' : 'Avisos: cartel';
  $('fxState').textContent = 'Bips al completar, agregar y cambiar de modo. Los avisos pueden salir tipeados como consola o en el cartel clásico.';
}
$('sfxToggle').addEventListener('click', () => { ls.set('kaishu2.sfx', sfxOn() ? '0' : '1'); if (sfxOn()) { audio(); setTimeout(() => sfx('done'), 60); } drawFx(); });
$('conToggle').addEventListener('click', () => { ls.set('kaishu2.console', ls.get('kaishu2.console', '1') === '1' ? '0' : '1'); drawFx(); toast('Así se ven los avisos ahora'); });

const curArea = () => (mkc ? 'laboral' : 'personal');
const inArea = (i) => (i.area || 'personal') === curArea();

/* Calcula cuándo debe salir la notificación push (la lee la tarea de GitHub). */
function computeNotify(it) {
  if (it.kind !== 'nota' || it.doneOn || !it.due || it.remind === '' || it.remind == null) return null;
  let due = it.due;
  if (farDue(it)) { const h = new Date(it.due), d = new Date(effCreated(it) + 'T00:00'); d.setHours(h.getHours(), h.getMinutes(), 0, 0); due = d.getTime(); }
  const t = due - Number(it.remind) * 60000;
  if (it.notifiedFor === t) return null;
  if (t < Date.now() - 6 * 3600e3) return null;
  return t;
}
function saveItem(id, patch) {
  const merged = { ...items.get(id), ...patch };
  const full = { ...patch, notifyAt: computeNotify(merged), updatedAt: Date.now() };
  items.set(id, { ...merged, ...full });
  backend.update(id, full);
  render();
}
function addItem(data) {
  const it = { createdAt: Date.now(), created: today(), updatedAt: Date.now(), doneOn: null, doneAt: null, ...data };
  it.notifyAt = computeNotify(it);
  const id = backend.add(it);
  items.set(id, { ...it, id });
  render();
  return id;
}
function removeItem(id) { items.delete(id); backend.remove(id); render(); }

/* ---------- Backend local (sin Firebase) ---------- */
function LocalBackend() {
  const KEY = 'kaishu2.local';
  const data = ls.json(KEY, { items: {}, meta: {} });
  const persist = () => { if (!ls.set(KEY, JSON.stringify(data))) toast('No se pudo guardar en este dispositivo'); };
  let emit = () => {};
  const list = () => Object.entries(data.items).map(([id, v]) => ({ ...v, id }));
  return {
    mode: 'local',
    start(onItems, onMeta) {
      emit = () => onItems(list());
      emit();
      onMeta(data.meta);
      setSync('local', 'Modo local: solo en este dispositivo');
    },
    add(it) { const id = 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); data.items[id] = it; persist(); return id; },
    update(id, patch) { data.items[id] = { ...data.items[id], ...patch }; persist(); },
    remove(id) { delete data.items[id]; persist(); },
    saveMeta(patch) { Object.assign(data.meta, patch); persist(); },
    importMany(arr) { arr.forEach((it) => { data.items['m' + Math.random().toString(36).slice(2, 10)] = it; }); persist(); emit(); }
  };
}

/* ---------- Backend Firebase ---------- */
async function CloudBackend() {
  const [appM, A, F] = await Promise.all([import(FB + 'firebase-app.js'), import(FB + 'firebase-auth.js'), import(FB + 'firebase-firestore.js')]);
  const app = appM.initializeApp(CFG.firebase);
  const auth = A.getAuth(app);
  let db;
  try {
    db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
  } catch (e) {
    db = F.getFirestore(app);
  }
  let uid = null;
  const col = () => F.collection(db, 'users', uid, 'items');
  const fail = (e) => { console.error(e); toast('No se pudo guardar: ' + (e.code || e.message)); };

  const api = {
    mode: 'cloud', app, auth, A, F, db,
    get uid() { return uid; },
    start(onItems, onMeta) {
      A.onAuthStateChanged(auth, async (u) => {
        if (!u) { user = null; $('gate').hidden = false; setSync('off', 'Sin sesión'); return; }
        user = u; uid = u.uid;
        $('gate').hidden = true;
        F.setDoc(F.doc(db, 'users', uid), { lastSeen: Date.now(), email: u.email || '' }, { merge: true }).catch(() => {});
        F.onSnapshot(col(), { includeMetadataChanges: true }, (snap) => {
          onItems(snap.docs.map((d) => ({ ...d.data(), id: d.id })));
          if (snap.metadata.hasPendingWrites) setSync('off', 'Sincronizando…');
          else if (snap.metadata.fromCache) setSync('off', 'Sin conexión: se guarda y sincroniza al volver');
          else setSync('ok', 'Sincronizado');
        }, (e) => { console.error(e); setSync('off', 'Error de sincronización: ' + e.code); });
        F.onSnapshot(F.doc(db, 'users', uid), (s) => onMeta(s.data() || {}));
        afterLogin();
      });
    },
    async login() {
      const prov = new A.GoogleAuthProvider();
      try { await A.signInWithPopup(auth, prov); }
      catch (e) {
        if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') await A.signInWithRedirect(auth, prov);
        else throw e;
      }
    },
    logout() { return A.signOut(auth); },
    add(it) { const ref = F.doc(col()); F.setDoc(ref, it).catch(fail); return ref.id; },
    update(id, patch) { F.setDoc(F.doc(col(), id), patch, { merge: true }).catch(fail); },
    remove(id) { F.deleteDoc(F.doc(col(), id)).catch(fail); },
    saveMeta(patch) { F.setDoc(F.doc(db, 'users', uid), patch, { merge: true }).catch(fail); },
    importMany(list) {
      for (let i = 0; i < list.length; i += 400) {
        const b = F.writeBatch(db);
        list.slice(i, i + 400).forEach((it) => b.set(F.doc(col()), it));
        b.commit().catch(fail);
      }
    },
    saveDevice(id, data) { return F.setDoc(F.doc(db, 'users', uid, 'devices', id), data, { merge: true }); }
  };
  return api;
}

/* ---------- Importar notas de la versión anterior ---------- */
function migrateLegacy() {
  const list = [];
  if (!ls.get('kaishu2.migratedV1')) {
    const old = ls.json('kaishu.items.v1', []);
    const hist = ls.json('kaishu.history.v1', []);
    old.forEach((o) => list.push({
      kind: 'nota', text: String(o.text || ''), created: o.created || today(), createdAt: Number(o.id) || Date.now(),
      doneOn: o.doneOn || null, doneAt: o.doneAt || null, due: null, remind: '', notifyAt: null, updatedAt: Date.now()
    }));
    hist.forEach((h) => list.push({
      kind: 'nota', text: String(h.text || ''), created: h.created || h.doneOn, createdAt: Date.now(),
      doneOn: h.doneOn, doneAt: null, due: null, remind: '', notifyAt: null, updatedAt: Date.now()
    }));
    ls.set('kaishu2.migratedV1', '1');
  }
  if (backend.mode === 'cloud' && !ls.get('kaishu2.localImported')) {
    const loc = ls.json('kaishu2.local', null);
    if (loc && loc.items) Object.values(loc.items).forEach((it) => list.push({ ...it, notifyAt: null }));
    ls.set('kaishu2.localImported', '1');
  }
  const clean = list.filter((x) => x.text);
  if (clean.length) {
    backend.importMany(clean);
    toast('Importé ' + clean.length + (clean.length === 1 ? ' nota' : ' notas') + ' de la versión anterior');
  }
}

/* ---------- Render ---------- */
let raf = 0, holdUntil = 0, holdT = 0;
function render() {
  // Durante la escritura de apertura no se redibuja (se aplica al terminar)
  const wait = holdUntil - Date.now();
  if (wait > 0) { clearTimeout(holdT); holdT = setTimeout(render, wait + 30); return; }
  cancelAnimationFrame(raf); raf = requestAnimationFrame(draw);
}

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
function chip(text, tone) { return el('span', 'chip' + (tone ? ' ' + tone : ''), text); }

function draw() {
  const t = today(), now = Date.now();
  const small = !window.matchMedia('(min-width: 1000px)').matches;
  const s = new Intl.DateTimeFormat('es-AR', small ? { weekday: 'short', day: 'numeric', month: 'short' } : { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()).replace(',', '').replace(/\./g, '');
  $('date').textContent = s.charAt(0).toUpperCase() + s.slice(1);

  const all = [...items.values()];
  const notas = all.filter((i) => i.kind === 'nota' && inArea(i));
  const proys = all.filter((i) => i.kind === 'proyecto' && inArea(i));
  const name = (meta.name || ls.get('kaishu2.name', '') || 'Kaishu').trim();
  const greet = greeting(name, small);
  setGreeting(greet);
  const pendingAll = notas.filter((i) => !i.doneOn);
  const sched = pendingAll.filter((i) => i.start && i.start > t).sort((a, b) => a.start.localeCompare(b.start));
  const pending = pendingAll.filter((i) => !(i.start && i.start > t));
  const over = pending.filter((i) => i.due && i.due < now).sort((a, b) => a.due - b.due);
  const rest = pending.filter((i) => !(i.due && i.due < now));
  const old = rest.filter((i) => effCreated(i) < t).sort((a, b) => (a.due || 9e15) - (b.due || 9e15) || effCreated(a).localeCompare(effCreated(b)));
  const fresh = rest.filter((i) => effCreated(i) >= t).sort((a, b) => (a.due || 9e15) - (b.due || 9e15) || a.createdAt - b.createdAt);
  const doneToday = notas.filter((i) => i.doneOn === t).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  const mailTotal = (meta.gmail || []).reduce((n, g) => n + (Number(g.unread) || 0), 0);

  // Núcleo
  $('coreNum').textContent = pending.length;
  $('coreLbl').textContent = pending.length === 1 ? 'pendiente' : 'pendientes';
  const tot = pending.length + doneToday.length;
  const C = 2 * Math.PI * 45;
  $('arc').setAttribute('stroke-dashoffset', String(C * (1 - (tot ? doneToday.length / tot : 0))));

  const st = $('stats');
  st.replaceChildren();
  const stat = (n, txt, cls) => { const sp = el('span', cls || ''); sp.append(el('b', null, String(n)), document.createTextNode(txt)); st.append(sp); };
  stat(doneToday.length, tot ? ' de ' + tot + ' hechas hoy' : ' hechas hoy');
  if (over.length) stat(over.length, over.length === 1 ? ' vencida' : ' vencidas', 'bad');
  if (old.length) stat(old.length, old.length === 1 ? ' arrastrada' : ' arrastradas', 'warn');
  const activos = proys.filter((p) => p.status !== 'hecho');
  const enMarcha = activos.filter((p) => p.status === 'marcha').length;
  gauge('gProy', activos.length, activos.length ? enMarcha / activos.length : 0, activos.length === 1 ? 'proyecto' : 'proyectos');
  const third = mkc ? workToday().left : mailTotal;
  if (mkc) { const w = workToday(); gauge('gMail', w.left, w.all.length ? w.left / w.all.length : 0, w.left === 1 ? 'evento' : 'eventos'); }
  else gauge('gMail', mailTotal, Math.min(1, mailTotal / 20), mailTotal === 1 ? 'mail' : 'mails');
  $('gMail').setAttribute('aria-label', mkc ? 'Ver agenda laboral' : 'Ver correo');
  const tc = $('tabMailCount');
  tc.hidden = !third; tc.textContent = third > 99 ? '99+' : String(third);

  // Notas
  $('notasMeta').textContent = pending.length ? pending.length + ' pendientes' : '';
  const nl = $('notasList');
  nl.replaceChildren();
  const group = (cls, title, list, kind) => {
    if (!list.length) return;
    const g = el('div', 'group ' + cls);
    const h = el('div', 'group-head');
    h.append(document.createTextNode(title + ' '), el('span', 'n', String(list.length)));
    const ul = el('ul', 'list');
    list.forEach((i) => ul.append(notaRow(i, kind, t)));
    g.append(h, ul);
    nl.append(g);
  };
  if (!mkc) drawAgenda(nl);
  group('g-over', 'Vencidas', over, 'over');
  if (over.length && !sessionStorage.getItem('kaishu2.zapOver')) {
    try { sessionStorage.setItem('kaishu2.zapOver', '1'); } catch (e) {}
    setTimeout(shortCircuit, 1600);
  }
  group('g-old', 'Arrastradas', old, 'old');
  group('g-new', old.length || over.length ? 'Nuevas' : 'Para hoy', fresh, 'new');
  if (!pending.length) {
    const e = el('div', 'empty');
    e.append(el('strong', null, doneToday.length ? 'Todo hecho por hoy' : 'Sin pendientes'),
      document.createTextNode(doneToday.length ? 'Bien ahí.' : 'Anotá abajo lo que no te querés olvidar.'));
    nl.append(e);
  }
  group('g-done', 'Hechas hoy', doneToday, 'done');
  if (sched.length) {
    const d = el('details', 'group g-sched');
    d.open = ls.get('kaishu2.schedOpen', '0') === '1';
    d.addEventListener('toggle', () => ls.set('kaishu2.schedOpen', d.open ? '1' : '0'));
    const sm = el('summary', 'group-head');
    sm.append(document.createTextNode('Programadas '), el('span', 'n', String(sched.length)));
    const ul = el('ul', 'list');
    sched.forEach((i) => ul.append(notaRow(i, 'sched', t)));
    d.append(sm, ul);
    nl.append(d);
  }

  // Proyectos
  const f = ls.get('kaishu2.filter', 'activos');
  const fl = $('filters');
  fl.replaceChildren();
  [['activos', 'Activos'], ...STATUS, ['todos', 'Todos']].forEach(([k, n]) => {
    const b = el('button', 'filter', n);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(f === k));
    b.addEventListener('click', () => { ls.set('kaishu2.filter', k); render(); });
    fl.append(b);
  });
  const order = { marcha: 0, idea: 1, pausa: 2, hecho: 3 };
  const shown = proys.filter((p) => f === 'todos' ? true : f === 'activos' ? p.status !== 'hecho' : (p.status || 'idea') === f)
    .sort((a, b) => order[a.status || 'idea'] - order[b.status || 'idea'] || (b.updatedAt || 0) - (a.updatedAt || 0));
  $('proyMeta').textContent = proys.length ? proys.filter((p) => p.status !== 'hecho').length + ' activos' : '';
  const pl = $('proyList');
  pl.replaceChildren();
  shown.forEach((p) => {
    const b = el('button', 'proj');
    b.type = 'button';
    b.dataset.status = p.status || 'idea';
    b.append(el('h3', null, p.text));
    if (p.body) b.append(el('p', null, p.body));
    const sub = el('div', 'row-sub');
    const cms = p.comments || [];
    sub.append(chip(statusName(p.status), p.status === 'marcha' ? 'or' : p.status === 'pausa' ? 'amber' : ''));
    if (cms.length) sub.append(chip(cms.length + (cms.length === 1 ? ' comentario' : ' comentarios'), ''));
    if (okLink(p.link)) sub.append(chip('enlace', ''));
    sub.append(el('span', null, 'anotado ' + ago(p.createdAt)));
    b.append(sub);
    if (cms.length) b.append(el('p', 'last', cms[cms.length - 1].t));
    b.addEventListener('click', () => openEditor(p.id));
    pl.append(b);
  });
  if (!shown.length) {
    const e = el('div', 'empty');
    e.append(el('strong', null, proys.length ? 'Nada en este filtro' : 'Sin ideas todavía'),
      document.createTextNode(proys.length ? 'Probá con otro estado.' : 'Anotá abajo la próxima idea antes de que se te escape.'));
    pl.append(e);
  }

  drawMail();
  drawWork();
}

function gauge(id, n, frac, label) {
  const g = $(id);
  g.classList.toggle('zero', !n);
  g.querySelector('.mg-num').textContent = n > 99 ? '99+' : String(n);
  g.querySelector('.mg-lbl').textContent = label;
  g.querySelector('.mg-arc').setAttribute('stroke-dashoffset', String(113.1 * (1 - Math.max(0, Math.min(1, frac)))));
}
function goPanel(idx, id) {
  if (window.matchMedia('(min-width: 1000px)').matches) {
    const p = $(id).querySelector('.panel');
    p.classList.remove('ping'); void p.offsetWidth; p.classList.add('ping');
    sfx('tick');
  } else {
    $('pager').scrollTo({ left: idx * $('pager').clientWidth, behavior: 'smooth' });
  }
}
$('gProy').addEventListener('click', () => goPanel(1, 'p-proy'));
$('gMail').addEventListener('click', () => goPanel(2, 'p-mail'));

const openBodies = new Set();
function notaRow(i, kind, t) {
  const li = el('li', 'row' + (kind === 'done' ? ' is-done' : ''));
  const tick = el('button', 'tick' + (kind === 'done' ? ' on' : ''));
  tick.type = 'button';
  tick.setAttribute('aria-label', (kind === 'done' ? 'Desmarcar: ' : 'Marcar como hecha: ') + i.text);
  tick.addEventListener('click', () => toggle(i.id, tick));
  const main = el('button', 'row-main');
  main.type = 'button';
  main.setAttribute('aria-label', 'Editar: ' + i.text);
  main.append(el('span', 'row-text', i.text));
  const sub = el('span', 'row-sub');
  const until = untilOf(i);
  if (i.due && kind !== 'done' && !farDue(i)) {
    const soon = i.due - Date.now() < 86400000;
    sub.append(chip(dueLabel(i.due), i.due < Date.now() ? 'red' : soon ? 'amber' : 'cy'));
  }
  if (kind === 'old') {
    const d = daysBetween(effCreated(i), t);
    sub.append(chip(d === 1 ? 'desde ayer' : 'hace ' + d + ' días', 'amber'));
  }
  if (kind === 'sched') sub.append(chip('aparece ' + dayFmt.format(new Date(i.start + 'T12:00')).replace(/\./g, ''), 'cy'));
  if (i.repeat && kind !== 'done') sub.append(chip('↻ ' + repeatName(i.repeat), ''));
  if (until && kind !== 'done') sub.append(chip('hasta ' + dayFmt.format(new Date(until + 'T12:00')).replace(/\./g, ''), ''));
  if (i.remind !== '' && i.remind != null && i.due && kind !== 'done') sub.append(chip('aviso', ''));
  if (i.calEventId && kind !== 'done') sub.append(chip('en agenda', 'cy'));
  if (sub.childNodes.length) main.append(sub);
  main.addEventListener('click', () => openEditor(i.id));
  li.append(tick, main);
  const body = (i.body || '').trim();
  let bodyBox = null;
  if (body) {
    // Detalle plegado: se despliega con la flechita y queda abierto mientras uses la app
    const mb = el('button', 'row-more');
    mb.type = 'button';
    const open = openBodies.has(i.id);
    mb.setAttribute('aria-expanded', String(open));
    mb.setAttribute('aria-label', (open ? 'Ocultar' : 'Ver') + ' el detalle de: ' + i.text);
    mb.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"></path></svg>';
    bodyBox = el('div', 'row-body', body);
    bodyBox.hidden = !open;
    mb.addEventListener('click', () => {
      const now = bodyBox.hidden;
      bodyBox.hidden = !now;
      if (now) openBodies.add(i.id); else openBodies.delete(i.id);
      mb.setAttribute('aria-expanded', String(now));
      mb.setAttribute('aria-label', (now ? 'Ocultar' : 'Ver') + ' el detalle de: ' + i.text);
    });
    li.append(mb);
  }
  if (okLink(i.link)) {
    const a = el('a', 'row-link');
    a.href = i.link; a.target = '_blank'; a.rel = 'noopener';
    a.setAttribute('aria-label', 'Abrir el enlace de: ' + i.text);
    a.innerHTML = LINK_SVG;
    li.append(a);
  }
  if (bodyBox) li.append(bodyBox);
  return li;
}

function addPeriod(ms, code, repDay) {
  const d = new Date(ms);
  if (code === 'd1') d.setDate(d.getDate() + 1);
  else if (code === 'wd') { d.setDate(d.getDate() + 1); while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1); }
  else if (code === 'w1') d.setDate(d.getDate() + 7);
  else if (code === 'w2') d.setDate(d.getDate() + 14);
  else if (code === 'm1' || code === 'y1') {
    d.setDate(1);
    if (code === 'm1') d.setMonth(d.getMonth() + 1); else d.setFullYear(d.getFullYear() + 1);
    const dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(repDay, dim));
  }
  return d.getTime();
}
const PERIOD_DAYS = { d1: 1, wd: 1, w1: 7, w2: 14, m1: 28, y1: 365 };
// Una fecha límite más lejana que el período (ej. "todos los días" con fecha el 12/1) se toma como "repetir hasta"
function farDue(it) { return !!(!it.sv && !it.until && it.repeat && it.due && daysBetween(effCreated(it), ymd(new Date(it.due))) > (PERIOD_DAYS[it.repeat] || 1)); }
function untilOf(it) { return it.repeat ? (it.until || (farDue(it) ? ymd(new Date(it.due)) : null)) : null; }
function nextOccurrence(it) {
  const hasDue = !!it.due;
  const far = farDue(it);
  const until = untilOf(it);
  let base = hasDue ? it.due : new Date(effCreated(it) + 'T09:00').getTime();
  if (far) {
    // La fecha era el final de la repetición: se repite desde el día de la nota, a la misma hora
    const h = new Date(it.due), b = new Date(effCreated(it) + 'T00:00');
    b.setHours(h.getHours(), h.getMinutes(), 0, 0);
    base = b.getTime();
  }
  const repDay = it.repDay || new Date(base).getDate();
  // Cuántos días antes del vencimiento aparece (se copia de la nota original)
  const lead = far ? 0 : it.leadDays ?? (hasDue ? Math.max(0, daysBetween(effCreated(it), ymd(new Date(it.due)))) : 0);
  const leadDays = Math.min(lead, Math.max(0, (PERIOD_DAYS[it.repeat] || 1) - 1), 60);
  const tomorrow = new Date(); tomorrow.setHours(0, 0, 0, 0); tomorrow.setDate(tomorrow.getDate() + 1);
  let next = addPeriod(base, it.repeat, repDay);
  let guard = 0;
  while ((hasDue ? next <= Date.now() || ymd(new Date(next)) <= today() : next < tomorrow.getTime()) && guard++ < 1000) next = addPeriod(next, it.repeat, repDay);
  if (until && ymd(new Date(next)) > until) return null;
  const start = ymd(new Date(next - leadDays * 86400000));
  return { due: hasDue ? next : null, start: start < today() ? today() : start, repDay, leadDays, until };
}

function descendants(id) {
  const out = [], seen = new Set([id]), queue = [id];
  while (queue.length) {
    const cur = queue.shift();
    const node = items.get(cur);
    for (const x of items.values()) {
      if (seen.has(x.id)) continue;
      if (x.spawnedFrom === cur || (node && node.spawnedId === x.id)) { seen.add(x.id); out.push(x); queue.push(x.id); }
    }
  }
  return out;
}

function toggle(id, btn) {
  const it = items.get(id);
  if (!it) return;
  if (!it.doneOn && btn && !calm()) {
    btn.classList.add('burst');
    blink(2);
    btn.closest('.row')?.classList.add('flash');
    setTimeout(() => toggle(id), 380);
    return;
  }
  if (it.doneOn) {
    // Al desmarcar se deshace toda la cadena: se borran las repeticiones que salieron de esta tarea
    descendants(id).forEach((x) => removeItem(x.id));
    saveItem(id, { doneOn: null, doneAt: null, spawnedId: null });
    sfx('undo');
  } else {
    sfx('done');
    // Una tarea nunca genera dos "próximas": si ya hay una pendiente, se reutiliza
    const prev = descendants(id).find((x) => !x.doneOn);
    let spawnedId = prev ? prev.id : null;
    const nx = it.repeat && !prev ? nextOccurrence(it) : null;
    if (nx) {
      spawnedId = addItem({ kind: 'nota', area: it.area || 'personal', text: it.text, body: it.body || '', link: it.link || '', due: nx.due, remind: nx.due ? (it.remind ?? '') : '',
        repeat: it.repeat, repDay: nx.repDay, leadDays: nx.leadDays, until: nx.until || null, sv: it.sv || null, start: nx.start, created: nx.start, spawnedFrom: id });
    }
    saveItem(id, { doneOn: today(), doneAt: Date.now(), spawnedId });
    if (it.repeat && !prev && !nx) toast('Era la última repetición');
    if (spawnedId && !prev) toast('Vuelve ' + dayFmt.format(new Date(items.get(spawnedId).start + 'T12:00')).replace(/\./g, ''));
    if (navigator.vibrate) navigator.vibrate(12);
  }
}

/* ---------- Altas ---------- */
function fillRemind(sel, val) {
  sel.replaceChildren(...REMIND.map(([v, n]) => { const o = el('option', null, n); o.value = v; return o; }));
  sel.value = val;
}
function fillRepeat(sel, val) {
  sel.replaceChildren(...REPEAT.map(([v, n]) => { const o = el('option', null, n); o.value = v; return o; }));
  sel.value = val;
}
/* ---------- Fecha, repetición y aviso: opciones guiadas + resumen en palabras ---------- */
const REP_OPTS = [['', 'No'], ['d1', 'Todos los días'], ['wd', 'Lun a vie'], ['w1', 'Cada semana'], ['w2', 'Cada 2 semanas'], ['m1', 'Cada mes'], ['y1', 'Cada año']];
const REM_OPTS = [['', 'Sin aviso'], ['0', 'A la hora'], ['15', '15 min antes'], ['60', '1 h antes'], ['1440', '1 día antes']];
const REP_TXT = { d1: 'todos los días', wd: 'de lunes a viernes', w1: 'cada semana', w2: 'cada 2 semanas', m1: 'cada mes', y1: 'cada año' };
const REM_TXT = { 0: 'a la hora', 15: '15 min antes', 60: '1 hora antes', 1440: '1 día antes' };
function Sched(root, onChange) {
  let st;
  const plusDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
  const defTime = (day) => {
    if (day !== today()) return '09:00';
    const d = new Date(); d.setMinutes(0, 0, 0); d.setHours(d.getHours() + 1);
    return ymd(d) === today() ? hm(d) : '23:59';
  };
  const dayTxt = (d) => (d === today() ? 'hoy' : d === plusDays(1) ? 'mañana' : 'el ' + dayFmt.format(new Date(d + 'T12:00')).replace(/\./g, '').replace(',', ''));
  const chips = (list, key) => list.map(([v, n]) => {
    const b = el('button', 'filter', n);
    b.type = 'button'; b.dataset.v = v;
    b.addEventListener('click', () => { pick(key, v); sync(); });
    return b;
  });
  const mk = (type, label) => { const i = el('input', 'field sc-in'); i.type = type; i.setAttribute('aria-label', label); return i; };
  const row = (label, ...kids) => { const r = el('div', 'sc-row'); const o = el('div', 'sc-opts'); o.append(...kids); r.append(el('span', 'sc-lbl', label), o); return r; };
  const dayBtns = chips([['', 'Sin fecha'], ['t', 'Hoy'], ['m', 'Mañana'], ['o', 'Otro día']], 'day');
  const dateIn = mk('date', 'Elegir el día');
  const timeIn = mk('time', 'Hora');
  const repBtns = chips(REP_OPTS, 'repeat');
  const untilBtns = chips([['', 'Para siempre'], ['1', 'Hasta el día…']], 'untilOn');
  const untilIn = mk('date', 'Último día que se repite');
  const remBtns = chips(REM_OPTS, 'remind');
  const laterBtns = chips([['', 'Desde ya'], ['1', 'Recién ese día']], 'later');
  const rDay = row('¿Para cuándo?', ...dayBtns, dateIn);
  const rTime = row('Hora', timeIn);
  const rRep = row('¿Se repite?', ...repBtns);
  const rUntil = row('¿Hasta cuándo?', ...untilBtns, untilIn);
  const rRem = row('Aviso', ...remBtns);
  const rLater = row('¿Desde cuándo la ves?', ...laterBtns);
  const sum = el('p', 'sc-sum'), err = el('p', 'sc-err');
  sum.setAttribute('aria-live', 'polite');
  root.replaceChildren(rDay, rTime, rRep, rUntil, rRem, rLater, sum, err);
  dateIn.addEventListener('change', () => { st.day = dateIn.value || ''; if (st.day && !st.time) st.time = defTime(st.day); sync(); });
  timeIn.addEventListener('input', () => { st.time = timeIn.value; sync(); });
  untilIn.addEventListener('change', () => { st.until = untilIn.value; sync(); });
  function pick(key, v) {
    if (key === 'day') {
      st.other = v === 'o';
      st.day = v === 't' ? today() : v === 'm' ? plusDays(1) : v === 'o' ? (st.day && st.day > plusDays(1) ? st.day : plusDays(2)) : '';
      if (st.day && !st.time) st.time = defTime(st.day);
      if (v === 'o') setTimeout(() => { try { dateIn.showPicker(); } catch (e) { dateIn.focus(); } }, 0);
    } else if (key === 'untilOn') {
      st.untilOn = v === '1';
      if (st.untilOn && !st.until) setTimeout(() => { try { untilIn.showPicker(); } catch (e) { untilIn.focus(); } }, 0);
    } else if (key === 'later') st.later = v === '1';
    else st[key] = v;
  }
  function get() {
    const due = st.day && st.time ? new Date(st.day + 'T' + st.time).getTime() : null;
    const until = st.repeat && st.untilOn && st.until ? st.until : null;
    const first = st.day || st.keepStart || today();
    let error = '';
    if (st.day && !st.time) error = 'Poné la hora (o elegí "Sin fecha").';
    else if (st.repeat && st.untilOn && !st.until) error = 'Elegí hasta qué día se repite.';
    else if (until && until < first) error = 'El último día es anterior al primero: revisá "¿Hasta cuándo?".';
    const later = !!(st.day && st.day > today() && st.later);
    return { due, remind: due ? st.remind : '', repeat: st.repeat, until, start: later ? st.day : st.day ? null : st.keepStart || null, leadDays: later ? 0 : null, sv: 2, error };
  }
  function summary(g) {
    const rep = st.repeat;
    let s;
    if (!st.day && !rep) s = st.keepStart ? 'Sin fecha límite. Aparece ' + dayTxt(st.keepStart) + '.' : 'Sin fecha: queda como un pendiente común.';
    else if (!st.day) s = 'Aparece ' + REP_TXT[rep] + ', sin horario, desde ' + dayTxt(st.keepStart && st.keepStart > today() ? st.keepStart : today());
    else if (!rep) s = 'Vence ' + dayTxt(st.day) + (st.time ? ' a las ' + st.time : '') + '.';
    else {
      let extra = '';
      const dt = new Date(st.day + 'T12:00');
      if (rep === 'w1' || rep === 'w2') { const w = new Intl.DateTimeFormat('es-AR', { weekday: 'long' }).format(dt); extra = ' (los ' + w.replace(/(sábado|domingo)$/, '$1s') + ')'; }
      if (rep === 'm1') extra = ' (el día ' + dt.getDate() + ')';
      if (rep === 'y1') extra = ' (el ' + new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'long' }).format(dt) + ')';
      s = 'Se repite ' + REP_TXT[rep] + extra + (st.time ? ' a las ' + st.time : '') + ', desde ' + dayTxt(st.day);
    }
    if (rep) s += g.until ? ' hasta ' + dayTxt(g.until) + '.' : st.untilOn ? '…' : ', sin fecha de fin.';
    if (g.due && g.remind !== '') s += ' Te aviso ' + REM_TXT[g.remind] + (rep ? ' en cada una' : '') + '.';
    if (st.day && st.day > today()) s += st.later ? (rep ? ' La primera aparece ese día.' : ' Queda oculta hasta ese día.') : ' La ves en la lista desde ya.';
    if (g.due && g.due < Date.now()) s += rep ? ' Ojo: la primera (' + dayTxt(st.day) + ' a las ' + st.time + ') ya pasó, va a quedar como vencida.' : ' Ojo: esa fecha y hora ya pasaron, va a quedar como vencida.';
    return s;
  }
  function sync() {
    const dayKey = !st.day ? '' : st.other || (st.day !== today() && st.day !== plusDays(1)) ? 'o' : st.day === today() ? 't' : 'm';
    const press = (btns, v) => btns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
    press(dayBtns, dayKey); press(repBtns, st.repeat); press(untilBtns, st.untilOn ? '1' : '');
    press(remBtns, st.remind); press(laterBtns, st.later ? '1' : '');
    dateIn.hidden = dayKey !== 'o'; dateIn.value = st.day; dateIn.min = '';
    timeIn.value = st.time;
    untilIn.hidden = !st.untilOn; untilIn.value = st.until; untilIn.min = st.day || today();
    rTime.hidden = !st.day; rRem.hidden = !st.day;
    rUntil.hidden = !st.repeat;
    rLater.hidden = !(st.day && st.day > today());
    const g = get();
    sum.textContent = summary(g);
    err.textContent = g.error; err.hidden = !g.error;
    if (onChange) onChange(g);
  }
  function set(it, preset) {
    st = { day: '', time: '', repeat: '', untilOn: false, until: '', remind: '0', later: false, other: false, keepStart: null };
    if (it) {
      const far = farDue(it);
      // Si la fecha era el "hasta" (notas viejas), la serie sigue desde hoy
      if (it.due) { const d = new Date(it.due); st.time = hm(d); st.day = far ? (effCreated(it) < today() ? today() : effCreated(it)) : ymd(d); }
      st.repeat = it.repeat || '';
      const u = untilOf(it); st.untilOn = !!u; st.until = u || '';
      st.remind = it.due ? String(it.remind ?? '') : '0';
      st.later = !!(it.due && it.start && it.start >= ymd(new Date(it.due)));
      if (!it.due && it.start) st.keepStart = it.start;
    } else if (preset === 'today') { st.day = today(); st.time = defTime(st.day); }
    sync();
  }
  set(null);
  return { get, set, active: () => !!(st.day || st.repeat) };
}
const notaSched = Sched($('notaSched'));
function closeSched() { $('dueRow').classList.remove('open'); $('dueToggle').setAttribute('aria-pressed', 'false'); notaSched.set(null); }
$('dueToggle').addEventListener('click', () => {
  const open = !$('dueRow').classList.contains('open');
  if (!open) { closeSched(); return; }
  sfx('open');
  notaSched.set(null, 'today');
  $('dueRow').classList.add('open');
  $('dueToggle').setAttribute('aria-pressed', 'true');
});
$('notaForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('notaText').value.trim();
  if (!text) return;
  const open = $('dueRow').classList.contains('open');
  const g = open ? notaSched.get() : null;
  if (g && g.error) { toast(g.error); return; }
  addItem(g ? { kind: 'nota', area: curArea(), text, due: g.due, remind: g.remind, repeat: g.repeat, until: g.until, start: g.start, leadDays: g.leadDays, sv: 2 }
    : { kind: 'nota', area: curArea(), text, due: null, remind: '', repeat: '', sv: 2 });
  sfx('add'); holoSweep($('p-notas').querySelector('.panel'));
  $('notaText').value = '';
  if (open) closeSched();
  $('notaText').focus();
});
$('proyForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('proyText').value.trim();
  if (!text) return;
  addItem({ kind: 'proyecto', area: curArea(), text, body: '', status: 'idea', comments: [] });
  sfx('add'); holoSweep($('p-proy').querySelector('.panel'));
  $('proyText').value = '';
  const f = ls.get('kaishu2.filter', 'activos');
  if (f !== 'activos' && f !== 'idea') ls.set('kaishu2.filter', 'activos');
  render();
});

/* ---------- Editor ---------- */
const ed = $('editor');
let edId = null, edStatus = 'idea', edArea = 'personal';
function calUrl(text, due) {
  const f = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const p = new URLSearchParams({ action: 'TEMPLATE', text, dates: f(due) + '/' + f(due + 30 * 60000), details: 'Desde KNotas' });
  return 'https://calendar.google.com/calendar/render?' + p.toString();
}
function updateCal() {
  const g = edSched.get();
  const due = g.due;
  const it = items.get(edId);
  const isNota = it?.kind === 'nota';
  const b = $('edCal');
  b.parentElement.hidden = !isNota || !due;
  b.textContent = it?.calEventId ? 'Agendado ✓ · Ver en Calendar' : calConnected() ? 'Agendar en mi Calendar' : 'Agendar en Calendar';
  const lk = normLink($('edLink').value);
  $('edLinkOpen').hidden = !okLink(lk);
  if (okLink(lk)) $('edLinkOpen').href = lk;
  const r = g.remind;
  let hint = '';
  if (due && r !== '') {
    if (backend.mode === 'local') hint = 'Las notificaciones push necesitan Firebase configurado. Mientras tanto, usá Agendar en Calendar.';
    else if (!pushOn) hint = 'Para recibir el aviso en este dispositivo, activá las notificaciones en Ajustes.';
    else hint = 'Te llega una notificación aunque la app esté cerrada (puede demorar hasta unos 15 min).';
  }
  $('edPushHint').textContent = hint;
}
function drawStatus() {
  const box = $('edStatus');
  box.replaceChildren(...STATUS.map(([k, n]) => {
    const b = el('button', 'filter', n);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(edStatus === k));
    b.addEventListener('click', () => { edStatus = k; drawStatus(); });
    return b;
  }));
}
function drawArea() {
  $('edArea').replaceChildren(...[['personal', 'Personal'], ['laboral', 'Laboral (MKC)']].map(([k, n]) => {
    const b = el('button', 'filter', n);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(edArea === k));
    b.addEventListener('click', () => { edArea = k; drawArea(); });
    return b;
  }));
}
const fmtWhen = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
function drawComments() {
  const it = items.get(edId);
  const list = (it && it.comments) || [];
  const ul = $('edComments');
  ul.replaceChildren();
  if (!list.length) { ul.append(el('li', null, 'Todavía no hay comentarios.')); ul.firstChild.style.borderLeftColor = 'var(--line-2)'; return; }
  list.slice().reverse().forEach((c) => {
    const li = el('li');
    const del = el('button', 'del'); del.type = 'button'; del.setAttribute('aria-label', 'Borrar comentario');
    del.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>';
    del.addEventListener('click', () => askConfirm([{ title: '¿Borrar este comentario?', txt: c.t.slice(0, 120), no: 'Cancelar', yes: 'Borrar' }], () => {
      const cur = (items.get(edId).comments || []).filter((x) => !(x.at === c.at && x.t === c.t));
      saveItem(edId, { comments: cur }); drawComments();
    }));
    li.append(del, el('span', 'when', fmtWhen.format(new Date(c.at))), el('span', 'txt', c.t));
    ul.append(li);
  });
}
function addComment() {
  const t = $('edComment').value.trim();
  if (!t || !items.get(edId)) return;
  const cur = (items.get(edId).comments || []).concat([{ t, at: Date.now() }]);
  saveItem(edId, { comments: cur });
  $('edComment').value = '';
  drawComments();
}
$('edCommentAdd').addEventListener('click', addComment);
$('edComment').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addComment(); } });
function openEditor(id) {
  sfx('open');
  const it = items.get(id);
  if (!it) return;
  edId = id;
  const nota = it.kind === 'nota';
  $('edNota').hidden = !nota;
  $('edProy').hidden = nota;
  $('edCommentsBox').hidden = nota;
  edArea = it.area || 'personal';
  $('edLink').value = it.link || '';
  drawArea();
  if (!nota) drawComments();
  $('edTitle').textContent = nota ? 'Editar nota' : 'Editar proyecto';
  if (nota) {
    $('edText').value = it.text;
    edSched.set(it);
    $('edNotaBody').value = it.body || '';
  } else {
    $('edName').value = it.text;
    $('edBody').value = it.body || '';
    edStatus = it.status || 'idea';
    drawStatus();
  }
  updateCal();
  ed.showModal();
}
['edText', 'edLink'].forEach((k) => $(k).addEventListener('input', updateCal));
const edSched = Sched($('edSched'), () => { if (edId) updateCal(); });
$('edCal').addEventListener('click', () => {
  const it = items.get(edId);
  const due = edSched.get().due;
  if (!it || !due) return;
  const text = $('edText').value.trim() || it.text;
  if (it.calEventId && okLink(it.calLink)) { window.open(it.calLink, '_blank', 'noopener'); return; }
  if (calConnected()) calCreate(it.id, text, due);
  else window.open(calUrl(text, due), '_blank', 'noopener');
});
$('edCancel').addEventListener('click', () => ed.close());
ed.addEventListener('click', (e) => { if (e.target === ed) ed.close(); });
$('edSave').addEventListener('click', () => {
  const it = items.get(edId);
  if (!it) return ed.close();
  if (it.kind === 'nota') {
    const text = $('edText').value.trim();
    if (!text) return toast('La nota no puede quedar vacía');
    const g = edSched.get();
    if (g.error) return toast(g.error);
    saveItem(edId, { text, body: $('edNotaBody').value.trim(), due: g.due, remind: g.remind, area: edArea, repeat: g.repeat, start: g.start, until: g.until, leadDays: g.leadDays, sv: 2, link: normLink($('edLink').value) });
  } else {
    const text = $('edName').value.trim();
    if (!text) return toast('El proyecto necesita un nombre');
    saveItem(edId, { text, body: $('edBody').value.trim(), status: edStatus, area: edArea, link: normLink($('edLink').value) });
  }
  ed.close();
  toast(edArea !== curArea() ? (edArea === 'laboral' ? 'Guardado y movido al Modo Kaishu Chambeador' : 'Guardado y movido a lo personal') : 'Guardado');
});
$('edDelete').addEventListener('click', () => {
  const it = items.get(edId);
  if (!it) return;
  ed.close();
  askConfirm([
    { title: '¿Eliminar “' + it.text + '”?', txt: it.kind === 'nota' ? 'Vas a borrar esta nota.' : 'Vas a borrar este proyecto y su descripción.', no: 'Cancelar', yes: 'Sí, eliminar' },
    { title: '¿Seguro?', txt: 'No se puede deshacer.', no: 'No', yes: 'Sí, seguro' },
    { title: 'Última: ¿segurísimo?', txt: 'Se borra para siempre, en todos tus dispositivos.', no: 'Mejor no', yes: 'Eliminar' }
  ], () => { removeItem(it.id); shortCircuit(); toast('Eliminado'); });
});

/* ---------- Confirmación por pasos ---------- */
const cf = $('confirm');
function askConfirm(steps, onYes) {
  let i = 0;
  const bars = cf.querySelectorAll('.steps span');
  cf.querySelector('.steps').hidden = steps.length === 1;
  const draw = () => {
    const s = steps[i];
    $('cfTitle').textContent = s.title;
    $('cfTxt').textContent = s.txt;
    bars.forEach((b, j) => b.classList.toggle('on', j <= i));
    const no = el('button', 'btn', s.no); no.type = 'button';
    no.addEventListener('click', () => cf.close());
    const yes = el('button', 'btn danger solid', s.yes); yes.type = 'button';
    yes.addEventListener('click', () => {
      if (i < steps.length - 1) { i++; draw(); return; }
      cf.close(); onYes();
    });
    // El botón de confirmar cambia de lado en cada paso
    $('cfBtns').replaceChildren(...(i % 2 === 0 ? [no, yes] : [yes, no]));
    no.focus();
  };
  draw();
  cf.showModal();
}
cf.addEventListener('click', (e) => { if (e.target === cf) cf.close(); });

/* ---------- Correo (Gmail, varias cuentas) ---------- */
let gisReady = null;
function loadGis() {
  if (!HAS_GMAIL) return Promise.resolve(false);
  if (!gisReady) gisReady = new Promise((res) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => res(true);
    s.onerror = () => res(false);
    document.head.append(s);
  });
  return gisReady;
}
const tokens = () => ss.json('kaishu2.gtok', {});
function tokenFor(email) { const t = tokens()[email]; return t && t.exp > Date.now() + 60000 ? t.t : null; }
function storeToken(email, resp) { const all = tokens(); all[email] = { t: resp.access_token, exp: Date.now() + (Number(resp.expires_in) || 3600) * 1000 }; ss.set('kaishu2.gtok', all); }
function setGmail(list) { meta.gmail = list; backend.saveMeta({ gmail: list }); render(); }

async function gfetch(url, token) {
  const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
  if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
  return r.json();
}
/* Nombre del remitente para agrupar: "Mercado Pago <info@mercadopago.com>" → "Mercado Pago" */
function senderName(from) {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>/.exec(from || '');
  const name = m ? m[1].trim() : '';
  const addr = (m ? m[2] : from || '').trim().toLowerCase();
  if (name && !name.includes('@')) return name;
  const dom = addr.split('@')[1] || addr;
  return dom.replace(/^(mail|email|e|info|news|noreply|no-reply|notificaciones)\./, '') || 'Desconocido';
}
async function pool(list, n, fn) {
  const out = new Array(list.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => {
    while (i < list.length) { const k = i++; try { out[k] = await fn(list[k]); } catch (e) { out[k] = null; } }
  }));
  return out;
}
const MAX_SCAN = 200;
async function fetchUnread(email, token) {
  const G = 'https://gmail.googleapis.com/gmail/v1/users/me/';
  const lab = await gfetch(G + 'labels/INBOX', token);
  const unread = Number(lab.messagesUnread) || 0;
  // Solo los sin leer de Recibidos: se leen únicamente los encabezados (remitente), nunca el contenido
  const ids = [];
  let page = '';
  while (unread && ids.length < MAX_SCAN) {
    const r = await gfetch(G + 'messages?labelIds=INBOX&labelIds=UNREAD&maxResults=100' + (page ? '&pageToken=' + page : ''), token);
    (r.messages || []).forEach((m) => ids.push(m.id));
    if (!r.nextPageToken) break;
    page = r.nextPageToken;
  }
  const froms = await pool(ids.slice(0, MAX_SCAN), 8, async (id) => {
    const m = await gfetch(G + 'messages/' + id + '?format=metadata&metadataHeaders=From&fields=payload%2Fheaders', token);
    return ((m.payload && m.payload.headers) || []).find((h) => h.name.toLowerCase() === 'from')?.value || '';
  });
  const counts = new Map();
  froms.forEach((f) => { if (f == null) return; const k = senderName(f); counts.set(k, (counts.get(k) || 0) + 1); });
  const senders = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 30).map(([n, c]) => ({ n, c }));
  const scanned = froms.filter((f) => f != null).length;
  const list = (meta.gmail || []).slice();
  const i = list.findIndex((g) => g.email === email);
  const rec = { email, unread, at: Date.now(), senders, rest: ids.length >= MAX_SCAN ? Math.max(0, unread - scanned) : 0 };
  if (i >= 0) list[i] = rec; else list.push(rec);
  setGmail(list);
}
function requestToken(hint, onToken) {
  const opts = {
    client_id: CFG.googleClientId,
    scope: GMAIL_SCOPE,
    callback: (resp) => { if (resp.error) { toast('Google no dio acceso: ' + resp.error); return; } onToken(resp); },
    error_callback: (err) => { if (err && err.type !== 'popup_closed') toast('No se pudo abrir la ventana de Google'); }
  };
  if (hint) { opts.hint = hint; opts.prompt = ''; } else opts.prompt = 'select_account consent';
  window.google.accounts.oauth2.initTokenClient(opts).requestAccessToken();
}
function gisOk() { if (window.google?.accounts?.oauth2) return true; toast('Cargando Google, probá de nuevo en un segundo'); loadGis(); return false; }

$('mailAdd').addEventListener('click', () => {
  if (!HAS_GMAIL) return toast('Falta configurar el ID de cliente de Google (ver README)');
  if (!gisOk()) return;
  requestToken(null, async (resp) => {
    try {
      const who = await gfetch('https://www.googleapis.com/oauth2/v3/userinfo', resp.access_token);
      storeToken(who.email, resp);
      await fetchUnread(who.email, resp.access_token);
      toast('Cuenta conectada: ' + who.email);
    } catch (e) { toast('No pude leer la cuenta (' + e.message + ')'); }
  });
});
async function refreshOne(email, interactive) {
  const tk = tokenFor(email);
  if (tk) {
    try { await fetchUnread(email, tk); return true; }
    catch (e) { if (e.status !== 401) { toast('Error con ' + email + ': ' + e.message); return false; } }
  }
  if (!interactive || !gisOk()) return false;
  requestToken(email, async (resp) => {
    storeToken(email, resp);
    try { await fetchUnread(email, resp.access_token); } catch (e) { toast('Error con ' + email + ': ' + e.message); }
  });
  return true;
}
$('mailRefresh').addEventListener('click', async () => {
  const list = meta.gmail || [];
  if (!list.length) return toast('Todavía no conectaste ninguna cuenta');
  let asked = false, pending = 0;
  for (const g of list) {
    if (tokenFor(g.email)) await refreshOne(g.email, false);
    else if (!asked) { asked = true; refreshOne(g.email, true); }
    else pending++;
  }
  if (pending) toast('Tocá el botón de actualizar de cada cuenta que falte');
});

function drawMail() {
  const list = meta.gmail || [];
  const box = $('mailList');
  box.replaceChildren();
  const total = list.reduce((n, g) => n + (Number(g.unread) || 0), 0);
  $('mailMeta').textContent = list.length ? total + ' sin leer' : '';
  $('mailAdd').disabled = !HAS_GMAIL;
  $('mailRefresh').disabled = !HAS_GMAIL || !list.length;
  if (!HAS_GMAIL) {
    box.append(el('div', 'notice', 'Para ver tus correos sin leer falta configurar el ID de cliente de Google. Está explicado en el README, paso 4.'));
    return;
  }
  if (!list.length) {
    const e = el('div', 'empty');
    e.append(el('strong', null, 'Sin cuentas conectadas'), document.createTextNode('Conectá tus Gmail para ver cuántos mails sin leer tenés en cada uno. Se ve el remitente de los sin leer, nunca el contenido de tus mails.'));
    box.append(e);
    return;
  }
  list.forEach((g) => {
    const live = !!tokenFor(g.email);
    const row = el('div', 'mail');
    const n = el('div', 'mail-n' + (!g.unread ? ' zero' : '') + (!live ? ' stale' : ''), String(g.unread ?? '–'));
    const info = el('div', 'mail-info');
    info.append(el('div', 'email', g.email), el('div', 'when', (live ? 'actualizado ' : 'último dato ') + ago(g.at) + (live ? '' : ' · tocá ↻ para reconectar')));
    const acts = el('div', 'mail-actions');
    const rf = el('button', 'mini'); rf.type = 'button'; rf.setAttribute('aria-label', 'Actualizar ' + g.email);
    rf.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"></path><path d="M21 3v5h-5"></path></svg>';
    rf.addEventListener('click', () => refreshOne(g.email, true));
    const op = el('a', 'mini'); op.href = 'https://mail.google.com/mail/u/?authuser=' + encodeURIComponent(g.email); op.target = '_blank'; op.rel = 'noopener'; op.setAttribute('aria-label', 'Abrir Gmail de ' + g.email);
    op.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"></path></svg>';
    const rm = el('button', 'mini danger'); rm.type = 'button'; rm.setAttribute('aria-label', 'Quitar ' + g.email);
    rm.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg>';
    rm.addEventListener('click', () => askConfirm([{ title: '¿Quitar ' + g.email + '?', txt: 'Deja de mostrarse acá. Podés volver a conectarla cuando quieras.', no: 'Cancelar', yes: 'Quitar' }],
      () => { setGmail((meta.gmail || []).filter((x) => x.email !== g.email)); const all = tokens(); delete all[g.email]; ss.set('kaishu2.gtok', all); }));
    acts.append(rf, op, rm);
    row.append(n, info, acts);
    box.append(row);
    const snd = g.senders || [];
    if (snd.length) {
      const open = ls.get('kaishu2.sendersOpen.' + g.email, '0') === '1';
      const shown = open ? snd : snd.slice(0, 6);
      const ul = el('ul', 'senders');
      shown.forEach((x) => { const li = el('li'); li.append(el('span', 'sn', x.n), el('b', null, String(x.c))); ul.append(li); });
      const hidden = snd.slice(shown.length).reduce((a, x) => a + x.c, 0);
      box.append(ul);
      if (snd.length > 6 || g.rest) {
        const more = el('button', 'senders-more');
        more.type = 'button';
        const extra = snd.length > 6 ? (open ? 'Ver menos' : 'Ver ' + (snd.length - 6) + ' remitentes más (' + hidden + ' mails)') : '';
        more.textContent = extra;
        if (extra) { more.addEventListener('click', () => { ls.set('kaishu2.sendersOpen.' + g.email, open ? '0' : '1'); render(); }); box.append(more); }
        if (g.rest) box.append(el('div', 'senders-note', 'Y ' + g.rest + ' más sin agrupar (se revisan los ' + MAX_SCAN + ' más recientes).'));
      }
    }
  });
}

/* ---------- Notificaciones push ---------- */
let messaging = null, M = null;
async function initPush() {
  if (backend.mode !== 'cloud' || !CFG.vapidKey) return;
  try {
    M = await import(FB + 'firebase-messaging.js');
    if (!(await M.isSupported())) { M = null; return; }
    messaging = M.getMessaging(backend.app);
    M.onMessage(messaging, (p) => toast((p.notification?.title || 'Kaishu') + ': ' + (p.notification?.body || '')));
    if (Notification.permission === 'granted' && ls.get('kaishu2.pushId')) await registerDevice(false);
  } catch (e) { console.warn('push', e); }
  drawPushState();
}
async function registerDevice(ask) {
  if (!messaging) return false;
  if (ask) {
    const p = await Notification.requestPermission();
    if (p !== 'granted') { drawPushState(); return false; }
  }
  const reg = await navigator.serviceWorker.ready;
  const token = await M.getToken(messaging, { vapidKey: CFG.vapidKey, serviceWorkerRegistration: reg });
  if (!token) return false;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const id = [...new Uint8Array(buf)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
  await backend.saveDevice(id, { token, ua: navigator.userAgent.slice(0, 140), at: Date.now() });
  ls.set('kaishu2.pushId', id);
  pushOn = true;
  drawPushState();
  return true;
}
function drawPushState() {
  const s = $('pushState'), b = $('pushBtn');
  b.hidden = false;
  pushOn = backend?.mode === 'cloud' && typeof Notification !== 'undefined' && Notification.permission === 'granted' && !!ls.get('kaishu2.pushId');
  if (!backend || backend.mode !== 'cloud') { s.textContent = 'Necesitan Firebase configurado (README, paso 5).'; b.hidden = true; return; }
  if (!CFG.vapidKey) { s.textContent = 'Falta la clave VAPID en firebase-config.js (README, paso 5).'; b.hidden = true; return; }
  if (!messaging) { s.textContent = 'Este navegador no permite notificaciones push. En iPhone, instalá la app en la pantalla de inicio primero.'; b.hidden = true; return; }
  if (Notification.permission === 'denied') { s.textContent = 'Bloqueadas: habilitalas desde la configuración del sitio en el navegador.'; b.hidden = true; return; }
  if (pushOn) { s.textContent = 'Activas en este dispositivo.'; b.textContent = 'Enviar una de prueba'; }
  else { s.textContent = 'Apagadas en este dispositivo.'; b.textContent = 'Activar notificaciones'; }
}
$('pushBtn').addEventListener('click', async () => {
  if (pushOn) {
    const reg = await navigator.serviceWorker.ready;
    reg.showNotification('Kaishu', { body: 'Así te van a llegar los avisos.', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png' });
    return;
  }
  try { if (await registerDevice(true)) toast('Notificaciones activadas'); }
  catch (e) { toast('No se pudieron activar: ' + (e.code || e.message)); }
});

/* ---------- Fondo y paneles ---------- */
function applyBg() {
  const data = ls.get('kaishu.bg', '');
  const dim = Number(ls.get('kaishu.dim', data ? '45' : '10'));
  const alpha = Number(ls.get('kaishu2.alpha', '55'));
  document.documentElement.style.setProperty('--panel-a', alpha / 100);
  document.body.classList.toggle('has-bg', !!data);
  $('bg').style.backgroundImage = data ? 'url("' + data + '")' : '';
  $('bg').classList.toggle('is-default', !data);
  $('shade').style.opacity = dim / 100;
  $('preview').style.backgroundImage = 'url("' + (data || 'bg/hud.webp') + '")';
  $('pshade').style.opacity = dim / 100;
  $('previewTxt').hidden = true;
  $('dim').value = dim; $('dimVal').textContent = dim + '%';
  $('alpha').value = alpha; $('alphaVal').textContent = alpha + '%';
  $('removeBg').disabled = !data;
}
async function useImage(file) {
  if (!file) return;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    for (const [max, q] of [[1920, 0.82], [1600, 0.78], [1280, 0.72], [960, 0.68]]) {
      const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      if (ls.set('kaishu.bg', c.toDataURL('image/jpeg', q))) { applyBg(); toast('Fondo actualizado'); return; }
    }
    toast('No entró la imagen, probá con otra');
  } catch (e) { toast('No pude abrir esa imagen'); }
  finally { URL.revokeObjectURL(url); }
}
const stg = $('settings');
$('openSettings').addEventListener('click', () => { sfx('open'); drawFx(); applyBg(); drawPushState(); drawCalState(); drawReadouts(); $('nameInput').value = meta.name || ls.get('kaishu2.name', ''); stg.showModal(); });
$('closeSettings').addEventListener('click', () => stg.close());
stg.addEventListener('click', (e) => { if (e.target === stg) stg.close(); });
$('pickBtn').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', (e) => { useImage(e.target.files[0]); e.target.value = ''; });
$('removeBg').addEventListener('click', () => { ls.del('kaishu.bg'); applyBg(); });
$('dim').addEventListener('input', (e) => { ls.set('kaishu.dim', e.target.value); applyBg(); });
$('alpha').addEventListener('input', (e) => { ls.set('kaishu2.alpha', e.target.value); applyBg(); });

let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; $('installBtn').hidden = false; });
$('installBtn').addEventListener('click', async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('installBtn').hidden = true; });
$('logoutBtn').addEventListener('click', async () => { stg.close(); await backend.logout(); items = new Map(); render(); });

/* ---------- Pestañas ---------- */
const pager = $('pager');
const tabs = [...document.querySelectorAll('.tab')];
tabs.forEach((b) => b.addEventListener('click', () => pager.scrollTo({ left: Number(b.dataset.go) * pager.clientWidth, behavior: 'smooth' })));
let sraf = 0;
pager.addEventListener('scroll', () => {
  cancelAnimationFrame(sraf);
  sraf = requestAnimationFrame(() => {
    const i = Math.round(pager.scrollLeft / Math.max(1, pager.clientWidth));
    tabs.forEach((t, j) => t.setAttribute('aria-current', String(i === j)));
  });
}, { passive: true });

/* ---------- Varios ---------- */
let tt;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  if (ls.get('kaishu2.console', '1') === '1') { hudLog(msg); return; }
  t.classList.add('show');
  clearTimeout(tt);
  tt = setTimeout(() => t.classList.remove('show'), 2600);
}
function setSync(kind, txt) { const s = $('sync'); s.className = 'sync ' + (kind === 'ok' ? 'ok' : kind === 'off' || kind === 'local' ? 'off' : ''); s.textContent = txt; }

let migrated = false;
let calAutoDone = false;
function afterLogin() {
  $('logoutBtn').hidden = false;
  $('accountInfo').textContent = user ? 'Sesión: ' + (user.email || user.displayName || '') : '';
  if (!migrated) { migrated = true; migrateLegacy(); }
  initPush();
  setTimeout(() => { maybeShare(); refreshCal(false); }, 400);
}

function applyMode(animate) {
  document.body.classList.toggle('mkc', mkc);
  const core = $('coreBtn');
  core.setAttribute('aria-pressed', String(mkc));
  core.setAttribute('aria-label', mkc ? 'Salir del Modo Kaishu Chambeador' : 'Activar el Modo Kaishu Chambeador');
  core.title = mkc ? 'Salir del Modo Kaishu Chambeador' : 'Modo Kaishu Chambeador';
  document.querySelector('meta[name=theme-color]').setAttribute('content', mkc ? '#0B0304' : '#040A12');
  $('notaText').placeholder = mkc ? 'Anotar un pendiente laboral…' : 'Anotar un pendiente…';
  $('h-mail').textContent = mkc ? 'Agenda laboral' : 'Correo';
  $('proyText').placeholder = mkc ? 'Anotar un proyecto laboral…' : 'Anotar una idea de proyecto…';
  if (animate) {
    typedGreeting = false; typing = ''; fittedFor = '';
    sfx(mkc ? 'up' : 'down');
    core.classList.remove('kick'); void core.offsetWidth; core.classList.add('kick');
    blink(1);
    if (!calm()) {
      const sw = document.createElement('div');
      sw.className = 'sweep';
      document.body.append(sw);
      sw.addEventListener('animationend', () => sw.remove());
    }
  }
  render();
}
$('coreBtn').addEventListener('click', () => {
  mkc = !mkc;
  ls.set('kaishu2.mkc', mkc ? '1' : '0');
  applyMode(true);
});
$('coreBtn').addEventListener('animationend', () => $('coreBtn').classList.remove('kick'));
$('nameInput').addEventListener('change', () => {
  const v = $('nameInput').value.trim().slice(0, 24);
  ls.set('kaishu2.name', v);
  if (backend) backend.saveMeta({ name: v });
  render();
});

/* ---------- Ojo robot ---------- */
const eye = { el: $('eye'), iris: $('iris'), t: 0 };
function blink(times) {
  if (calm()) return;
  let n = times || 1;
  const once = () => {
    eye.el.classList.add('blink');
    setTimeout(() => { eye.el.classList.remove('blink'); if (--n > 0) setTimeout(once, 130); }, 120);
  };
  once();
}
function scheduleBlink() {
  clearTimeout(eye.t);
  eye.t = setTimeout(() => { blink(Math.random() < 0.22 ? 2 : 1); scheduleBlink(); }, 2600 + Math.random() * 4200);
}
function look(dx, dy) { eye.iris.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)'; }
let lastMove = 0;
window.addEventListener('pointermove', (e) => {
  if (calm() || e.pointerType === 'touch') return;
  lastMove = Date.now();
  const r = eye.el.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const ax = e.clientX - cx, ay = e.clientY - cy, d = Math.hypot(ax, ay) || 1;
  const k = Math.min(1, d / 400);
  look((ax / d) * 24 * k, (ay / d) * 9 * k);
}, { passive: true });
setInterval(() => {
  if (calm() || Date.now() - lastMove < 4000) return;
  // Sin mouse (o en el celu) mira de reojo cada tanto
  const r = Math.random();
  look(r < 0.33 ? -20 : r < 0.66 ? 20 : 0, (Math.random() - 0.5) * 8);
}, 3500);
scheduleBlink();

/* Cortocircuito: rayos, chispas e interferencia */
const SVGNS = 'http://www.w3.org/2000/svg';
const mk = (tag, attrs) => { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
function boltPath(x, y, ang, len) {
  const segs = 7 + Math.floor(Math.random() * 4);
  let d = 'M' + x.toFixed(1) + ' ' + y.toFixed(1);
  const pts = [];
  for (let i = 1; i <= segs; i++) {
    const t = i / segs, j = (Math.random() - 0.5) * 16;
    const px = x + Math.cos(ang) * len * t - Math.sin(ang) * j;
    const py = y + Math.sin(ang) * len * t + Math.cos(ang) * j;
    pts.push([px, py]);
    d += ' L' + px.toFixed(1) + ' ' + py.toFixed(1);
  }
  return { d, pts };
}
function zapFrame(g) {
  g.replaceChildren();
  const n = 1 + Math.floor(Math.random() * 3);
  for (let k = 0; k < n; k++) {
    const ang = (Math.random() * 2 - 1) * Math.PI;
    const b = boltPath(160 + (Math.random() - 0.5) * 10, 90 + (Math.random() - 0.5) * 6, ang, 70 + Math.random() * 60);
    g.append(mk('path', { class: 'bolt-glow', d: b.d, filter: 'url(#eyeBlur)' }), mk('path', { class: 'bolt', d: b.d }));
    // Rama secundaria
    if (Math.random() < 0.6) {
      const p = b.pts[2 + Math.floor(Math.random() * (b.pts.length - 3))];
      const br = boltPath(p[0], p[1], ang + (Math.random() - 0.5) * 1.6, 25 + Math.random() * 30);
      g.append(mk('path', { class: 'bolt', d: br.d, opacity: '.8' }));
    }
    const end = b.pts[b.pts.length - 1];
    g.append(mk('circle', { class: 'spark', cx: end[0].toFixed(1), cy: end[1].toFixed(1), r: (1.5 + Math.random() * 2).toFixed(1), filter: 'url(#eyeBlur)' }));
    for (let s = 0; s < 5; s++) {
      g.append(mk('circle', { class: 'spark', cx: (end[0] + (Math.random() - 0.5) * 18).toFixed(1), cy: (end[1] + (Math.random() - 0.5) * 18).toFixed(1), r: (0.5 + Math.random()).toFixed(1) }));
    }
  }
  // Interferencia: franjas horizontales desplazadas
  for (let k = 0; k < 2 + Math.floor(Math.random() * 3); k++) {
    g.append(mk('rect', { class: 'glitch', x: (150 + Math.random() * 120).toFixed(0), y: (40 + Math.random() * 100).toFixed(0), width: (14 + Math.random() * 40).toFixed(0), height: (1 + Math.random() * 2.5).toFixed(1) }));
  }
}
function shortCircuit() {
  if (calm() || eye.busy) return;
  eye.busy = true;
  if (navigator.userActivation && navigator.userActivation.isActive) sfx('zap');
  const g = $('zap');
  eye.el.classList.remove('shorting'); void eye.el.offsetWidth; eye.el.classList.add('shorting');
  let n = 0;
  const step = () => {
    if (n < 14) {
      if (Math.random() < 0.75) zapFrame(g); else g.replaceChildren();
      if (n === 4 || n === 9) blink(1);
      look((Math.random() - 0.5) * 30, (Math.random() - 0.5) * 12);
      n++;
      setTimeout(step, 45 + Math.random() * 55);
    } else {
      g.replaceChildren();
      eye.el.classList.remove('shorting');
      look(0, 0);
      eye.busy = false;
    }
  };
  step();
}
eye.el.addEventListener('click', shortCircuit);
// Cada tanto, si la app está a la vista, hace un pequeño cortocircuito solo
setInterval(() => { if (!document.hidden && Math.random() < 0.5) shortCircuit(); }, 9 * 60000);

/* Texto que se escribe al abrir cada panel (PC) */
const GLYPHS = '#%&*+=<>/\\|01';
function typeIn(el, speed, delay) {
  const full = el.textContent;
  if (!full || el.dataset.typing) return;
  el.dataset.typing = '1';
  el.textContent = '';
  setTimeout(() => {
    let i = 0;
    const step = () => {
      if (!el.isConnected) return;
      i++;
      el.textContent = full.slice(0, i) + (i < full.length ? GLYPHS[Math.floor(Math.random() * GLYPHS.length)] : '');
      if (i < full.length) setTimeout(step, speed);
      else delete el.dataset.typing;
    };
    step();
  }, delay);
}
function typePanel(id) {
  const p = $(id);
  if (!p) return;
  const h = p.querySelector('.page-head h2');
  if (h) typeIn(h, 45, 0);
  const sel = '.row-text, .proj h3, .proj p, .mail-info .email, .senders .sn, .empty strong';
  [...p.querySelectorAll(sel)].slice(0, 14).forEach((el, k) => typeIn(el, 11, 180 + k * 70));
}
let seqDone = false;
function bootSequence() {
  if (seqDone) return;
  seqDone = true;
  if (calm() || !window.matchMedia('(min-width: 1000px)').matches) return;
  draw();
  const now = performance.now();
  holdUntil = Date.now() + Math.max(0, 1970 - now) + 1500;
  [['p-notas', 450], ['p-proy', 1150], ['p-mail', 1850]].forEach(([id, t]) => setTimeout(() => typePanel(id), Math.max(0, t + 120 - now)));
}

/* ---------- Compartir desde otras apps (Android) ---------- */
(function readShare() {
  const q = new URLSearchParams(location.search);
  const title = q.get('title') || '', text = q.get('text') || '', url = q.get('url') || '';
  if (!title && !text && !url) return;
  try { sessionStorage.setItem('kaishu2.share', JSON.stringify({ title, text, url })); } catch (e) {}
  history.replaceState(null, '', location.pathname);
})();
let shKind = 'nota', shAreaV = 'personal', shUrl = '';
const shDlg = $('shareDlg');
function drawShSeg() {
  const seg = (box, opts, cur, set) => box.replaceChildren(...opts.map(([k, n]) => {
    const b = el('button', 'filter', n);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(cur === k));
    b.addEventListener('click', () => { set(k); drawShSeg(); });
    return b;
  }));
  seg($('shKind'), [['nota', 'Nota'], ['proyecto', 'Proyecto']], shKind, (k) => { shKind = k; });
  seg($('shArea'), [['personal', 'Personal'], ['laboral', 'Laboral (MKC)']], shAreaV, (k) => { shAreaV = k; });
}
function maybeShare() {
  const sh = ss.json('kaishu2.share', null);
  if (!sh) return;
  try { sessionStorage.removeItem('kaishu2.share'); } catch (e) {}
  let { title, text, url } = sh;
  if (!url) { const m = (text || '').match(/https?:\/\/\S+/); if (m) { url = m[0]; text = text.replace(m[0], '').trim(); } }
  const parts = [title, text].map((x) => (x || '').trim()).filter(Boolean).filter((v, i, a) => a.indexOf(v) === i);
  shUrl = okLink(url) ? url : '';
  $('shText').value = parts.join('\n') || '';
  $('shLink').textContent = shUrl;
  $('shLinkBox').hidden = !shUrl;
  shKind = 'nota';
  shAreaV = curArea();
  drawShSeg();
  shDlg.showModal();
}
$('shCancel').addEventListener('click', () => shDlg.close());
$('shSave').addEventListener('click', () => {
  const txt = $('shText').value.trim();
  if (!txt && !shUrl) return toast('No hay nada para guardar');
  if (shKind === 'nota') {
    addItem({ kind: 'nota', area: shAreaV, text: (txt.replace(/\s*\n+\s*/g, ' — ') || shUrl).slice(0, 240), link: shUrl, due: null, remind: '', repeat: '' });
  } else {
    const lines = txt.split('\n');
    addItem({ kind: 'proyecto', area: shAreaV, text: (lines[0] || shUrl).slice(0, 120), body: lines.slice(1).join('\n').trim(), link: shUrl, status: 'idea', comments: [] });
  }
  shDlg.close();
  const where = shKind === 'nota' ? 'Notas' : 'Proyectos';
  toast(shAreaV !== curArea() ? 'Guardado en ' + where + (shAreaV === 'laboral' ? ' del MKC' : ' personales') : 'Guardado en ' + where);
});

/* ---------- Dictado por voz ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
document.querySelectorAll('.mic').forEach((b) => {
  if (!SR) return;
  b.hidden = false;
  b.setAttribute('aria-pressed', 'false');
  b.addEventListener('click', () => {
    if (rec) { rec.stop(); return; }
    const input = $(b.dataset.mic);
    const base = input.value.trim();
    rec = new SR();
    rec.lang = 'es-AR';
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (e) => {
      let txt = '';
      for (let i = 0; i < e.results.length; i++) txt += e.results[i][0].transcript;
      txt = txt.trim();
      if (!base && txt) txt = txt.charAt(0).toUpperCase() + txt.slice(1);
      input.value = (base ? base + ' ' : '') + txt;
    };
    rec.onerror = (e) => {
      if (e.error === 'aborted') return;
      toast(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'Permití el micrófono para dictar'
        : e.error === 'no-speech' ? 'No te escuché, probá de nuevo' : 'No se pudo dictar (' + e.error + ')');
    };
    rec.onend = () => {
      b.classList.remove('rec');
      b.setAttribute('aria-pressed', 'false');
      eye.el.classList.remove('listening');
      rec = null;
      input.focus();
    };
    try {
      rec.start();
      b.classList.add('rec');
      b.setAttribute('aria-pressed', 'true');
      eye.el.classList.add('listening');
    } catch (e) { rec = null; toast('No se pudo usar el micrófono'); }
  });
});

/* ---------- Clima y dólar ---------- */
const GEO_DEF = { lat: -34.6, lon: -58.38, name: 'CABA' };
const WX_SVG = {
  sun: '<circle cx="12" cy="12" r="4"></circle><path d="M12 2v2.5M12 19.5V22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M2 12h2.5M19.5 12H22M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"></path>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"></path>',
  partly: '<path d="M8 3v1.5M3.3 5.3l1 1M2 10h1.5M12.7 5.3l-1 1"></path><path d="M5.5 11.5A3.5 3.5 0 0 1 11.7 9"></path><path d="M9 20h8.5a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.6 1.3A3 3 0 0 0 9 20z"></path>',
  cloud: '<path d="M7 19h10a4 4 0 0 0 .6-8A6 6 0 0 0 6.2 10.5 4.3 4.3 0 0 0 7 19z"></path>',
  rain: '<path d="M7 15h10a4 4 0 0 0 .6-8A6 6 0 0 0 6.2 6.5 4.3 4.3 0 0 0 7 15z"></path><path d="M8 18l-1 3M12 18l-1 3M16 18l-1 3"></path>',
  storm: '<path d="M7 14h10a4 4 0 0 0 .6-8A6 6 0 0 0 6.2 5.5 4.3 4.3 0 0 0 7 14z"></path><path d="M12 15l-2 4h3l-2 4"></path>',
  fog: '<path d="M4 10h16M6 14h12M4 18h16M8 6h8"></path>',
  snow: '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"></path>'
};
function wxInfo(code, day) {
  if (code === 0) return { k: day ? 'sun' : 'moon', t: 'Despejado' };
  if (code <= 2) return { k: day ? 'partly' : 'moon', t: 'Algo nublado' };
  if (code === 3) return { k: 'cloud', t: 'Nublado' };
  if (code === 45 || code === 48) return { k: 'fog', t: 'Niebla' };
  if (code >= 51 && code <= 57) return { k: 'rain', t: 'Llovizna' };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { k: 'rain', t: code >= 80 ? 'Chaparrones' : 'Lluvia' };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { k: 'snow', t: 'Nieve' };
  if (code >= 95) return { k: 'storm', t: 'Tormenta' };
  return { k: 'cloud', t: 'Nublado' };
}
const money = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
async function loadWx(force) {
  const geo = ls.json('kaishu2.geo', GEO_DEF);
  const c = ls.json('kaishu2.wx', null);
  if (!force && c && Date.now() - c.at < 30 * 60000 && c.lat === geo.lat) { drawReadouts(); return; }
  try {
    const u = 'https://api.open-meteo.com/v1/forecast?latitude=' + geo.lat + '&longitude=' + geo.lon +
      '&current=temperature_2m,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=1&timezone=auto';
    const r = await fetch(u);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    ls.set('kaishu2.wx', JSON.stringify({ at: Date.now(), lat: geo.lat, t: d.current.temperature_2m, code: d.current.weather_code, day: d.current.is_day,
      max: d.daily.temperature_2m_max[0], min: d.daily.temperature_2m_min[0], rain: d.daily.precipitation_probability_max[0] }));
  } catch (e) { console.warn('clima', e); }
  drawReadouts();
}
async function loadUsd(force) {
  const c = ls.json('kaishu2.usd', null);
  if (!force && c && Date.now() - c.at < 30 * 60000) { drawReadouts(); return; }
  try {
    const [b, o] = await Promise.all(['blue', 'oficial'].map((k) => fetch('https://dolarapi.com/v1/dolares/' + k).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })));
    ls.set('kaishu2.usd', JSON.stringify({ at: Date.now(), blue: Number(b.venta), oficial: Number(o.venta) }));
  } catch (e) {
    try {
      const d = await fetch('https://api.bluelytics.com.ar/v2/latest').then((r) => r.json());
      ls.set('kaishu2.usd', JSON.stringify({ at: Date.now(), blue: Number(d.blue.value_sell), oficial: Number(d.oficial.value_sell) }));
    } catch (e2) { console.warn('dólar', e2); }
  }
  drawReadouts();
}
async function loadMkt(force) {
  const c = ls.json('kaishu2.mkt', null);
  if (!force && c && Date.now() - c.at < 15 * 60000) { drawReadouts(); return; }
  const j = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  const [rp, btc] = await Promise.allSettled([
    j('https://api.argentinadatos.com/v1/finanzas/indices/riesgo-pais/ultimo'),
    j('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd&include_24hr_change=true')
      .then((d) => ({ p: Number(d.bitcoin.usd), ch: Number(d.bitcoin.usd_24h_change) }))
      .catch(() => j('https://api.binance.com/api/v3/ticker/24hr?symbol=BTCUSDT').then((d) => ({ p: Number(d.lastPrice), ch: Number(d.priceChangePercent) })))
  ]);
  const next = { at: Date.now(), rp: c && c.rp, rpDate: c && c.rpDate, btc: c && c.btc, btcCh: c && c.btcCh };
  if (rp.status === 'fulfilled' && rp.value && rp.value.valor) { next.rp = Number(rp.value.valor); next.rpDate = rp.value.fecha || ''; }
  if (btc.status === 'fulfilled' && btc.value.p) { next.btc = btc.value.p; next.btcCh = isFinite(btc.value.ch) ? btc.value.ch : null; }
  ls.set('kaishu2.mkt', JSON.stringify(next));
  drawReadouts();
}
function drawReadouts() {
  const show = ls.get('kaishu2.ro', '1') === '1';
  const wx = ls.json('kaishu2.wx', null), usd = ls.json('kaishu2.usd', null);
  const geo = ls.json('kaishu2.geo', GEO_DEF);
  document.querySelectorAll('.readouts').forEach((box) => {
    box.replaceChildren();
    box.hidden = !show || (!wx && !usd);
    if (wx && typeof wx.t === 'number') {
      const info = wxInfo(wx.code, wx.day);
      const d = el('div', 'ro ro-wx');
      d.title = geo.name + ': máx ' + Math.round(wx.max) + '° / mín ' + Math.round(wx.min) + '°' + (wx.rain != null ? ' · lluvia ' + wx.rain + '%' : '');
      const ic = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      ic.setAttribute('viewBox', '0 0 24 24'); ic.setAttribute('width', '20'); ic.setAttribute('height', '20'); ic.setAttribute('aria-hidden', 'true');
      ic.setAttribute('fill', 'none'); ic.setAttribute('stroke', 'currentColor'); ic.setAttribute('stroke-width', '1.8'); ic.setAttribute('stroke-linecap', 'round'); ic.setAttribute('stroke-linejoin', 'round');
      ic.innerHTML = WX_SVG[info.k];
      d.append(ic, el('b', null, Math.round(wx.t) + '°'), el('span', null, info.t + (wx.rain >= 40 ? ' · lluvia ' + wx.rain + '%' : '')));
      box.append(d);
    }
    const mk = ls.json('kaishu2.mkt', null);
    if (usd && usd.blue) {
      const d = el('div', 'ro ro-usd');
      d.append(el('span', 'ro-k', 'USD'), el('b', null, '$' + money.format(usd.blue)), el('span', null, 'blue'));
      if (usd.oficial) { const of = el('span', 'ro-of'); of.append(el('span', 'ro-sep', '·'), el('b', null, '$' + money.format(usd.oficial)), el('span', null, 'oficial')); d.append(of); }
      box.append(d);
    }
    if (mk && (mk.rp || mk.btc)) {
      const d = el('div', 'ro ro-mkt');
      if (mk.rp) { d.append(el('span', 'ro-k', 'RIESGO'), el('b', null, money.format(mk.rp))); d.title = 'Riesgo país' + (mk.rpDate ? ' al ' + mk.rpDate.split('-').reverse().join('/') : ''); }
      if (mk.btc) {
        const w = el('span', 'ro-of');
        if (mk.rp) w.append(el('span', 'ro-sep', '·'));
        const up = (mk.btcCh || 0) >= 0;
        w.append(el('span', 'ro-k', 'BTC'), el('b', null, 'US$' + money.format(mk.btc)));
        if (mk.btcCh != null) w.append(el('span', 'ro-ch ' + (up ? 'up' : 'dn'), (up ? '▲' : '▼') + Math.abs(mk.btcCh).toFixed(1).replace('.', ',') + '%'));
        d.append(w);
      }
      box.append(d);
    }
  });
  $('wxState').textContent = 'Clima de ' + geo.name + (wx ? ' (actualizado ' + ago(wx.at) + ')' : '') + '. Dólar blue y oficial (venta). En la compu también riesgo país y bitcoin.';
  $('roToggle').textContent = show ? 'Ocultar' : 'Mostrar';
}
$('roToggle').addEventListener('click', () => { ls.set('kaishu2.ro', ls.get('kaishu2.ro', '1') === '1' ? '0' : '1'); drawReadouts(); });
$('geoBtn').addEventListener('click', () => {
  if (!navigator.geolocation) return toast('Este dispositivo no da la ubicación');
  navigator.geolocation.getCurrentPosition((p) => {
    ls.set('kaishu2.geo', JSON.stringify({ lat: Number(p.coords.latitude.toFixed(2)), lon: Number(p.coords.longitude.toFixed(2)), name: 'tu ubicación' }));
    loadWx(true);
    toast('Clima de tu ubicación');
  }, () => toast('No pude obtener tu ubicación'), { timeout: 10000, maximumAge: 3600000 });
});

/* ---------- Google Calendar (cuenta personal) ---------- */
const CAL_SCOPE = 'openid email https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/calendar.events';
const CAL_API = 'https://www.googleapis.com/calendar/v3/';
function calConnected() { return !!(meta.cal && meta.cal.email); }
function calToken() { const t = ss.json('kaishu2.ctok', null); return t && t.exp > Date.now() + 60000 ? t.t : null; }
function storeCalToken(resp) { ss.set('kaishu2.ctok', { t: resp.access_token, exp: Date.now() + (Number(resp.expires_in) || 3600) * 1000 }); }
function requestCal(hint, onToken) {
  if (!HAS_GMAIL) { toast('Falta configurar el ID de cliente de Google'); return; }
  if (!gisOk()) return;
  const opts = {
    client_id: CFG.googleClientId,
    scope: CAL_SCOPE,
    callback: (resp) => { if (resp.error) { toast('Google no dio acceso: ' + resp.error); return; } storeCalToken(resp); onToken(resp.access_token); },
    error_callback: (err) => { if (err && err.type !== 'popup_closed') toast('No se pudo abrir la ventana de Google'); }
  };
  if (hint) { opts.hint = hint; opts.prompt = ''; } else opts.prompt = 'select_account consent';
  window.google.accounts.oauth2.initTokenClient(opts).requestAccessToken();
}
function withCal(fn) {
  const tk = calToken();
  if (tk) return fn(tk);
  requestCal(meta.cal && meta.cal.email, fn);
}
async function fetchCal(token) {
  const s = new Date(); s.setHours(0, 0, 0, 0);
  const e = new Date(s); e.setDate(e.getDate() + 1);
  const cl = await gfetch(CAL_API + 'users/me/calendarList?minAccessRole=freeBusyReader&maxResults=100', token);
  const all = (cl.items || []).filter((c) => !c.deleted);
  const workId = (meta.cal && meta.cal.work) || '';
  const workCal = workId && all.find((c) => c.id === workId);
  const cals = all.filter((c) => c.id !== workId && c.selected !== false && !c.hidden && c.accessRole !== 'freeBusyReader').slice(0, 10);
  const fetchEv = (c, from, to, max, busy) => gfetch(CAL_API + 'calendars/' + encodeURIComponent(c.id) + '/events?singleEvents=true&orderBy=startTime&maxResults=' + max + '&timeMin=' +
    encodeURIComponent(from.toISOString()) + '&timeMax=' + encodeURIComponent(to.toISOString()), token)
    .then((r) => (r.items || []).filter((ev) => ev.status !== 'cancelled' && ev.start).map((ev) => ({
      t: ev.summary || (busy ? 'Ocupado' : '(sin título)'), s: ev.start.dateTime || ev.start.date, e: (ev.end && (ev.end.dateTime || ev.end.date)) || '',
      d: ev.start.date || ymd(new Date(ev.start.dateTime)),
      all: !ev.start.dateTime, cal: c.primary || busy ? '' : (c.summaryOverride || c.summary || ''), link: okLink(ev.htmlLink) ? ev.htmlLink : ''
    })));
  const byTime = (a, b) => (a.d !== b.d ? a.d.localeCompare(b.d) : a.all === b.all ? a.s.localeCompare(b.s) : a.all ? -1 : 1);
  const lists = await pool(cals, 4, (c) => fetchEv(c, s, e, 25, false));
  const events = lists.flat().filter(Boolean).sort(byTime).slice(0, 30);
  let workEvents = null;
  if (workCal) {
    const we = new Date(s); we.setDate(we.getDate() + 7);
    if (workCal.accessRole === 'freeBusyReader') {
      // Solo libre/ocupado: Google no da los títulos, solo los horarios
      const r = await fetch(CAL_API + 'freeBusy', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ timeMin: s.toISOString(), timeMax: we.toISOString(), items: [{ id: workCal.id }] }) }).then((x) => (x.ok ? x.json() : {})).catch(() => ({}));
      const busy = (r.calendars && r.calendars[workCal.id] && r.calendars[workCal.id].busy) || [];
      workEvents = busy.map((x) => ({ t: 'Ocupado', s: x.start, e: x.end, d: ymd(new Date(x.start)), all: false, cal: '', link: '' }));
    } else workEvents = (await fetchEv(workCal, s, we, 60, true).catch(() => []));
    workEvents.sort(byTime);
  }
  const calList = all.map((c) => ({ id: c.id, name: c.summaryOverride || c.summary || c.id, primary: !!c.primary })).slice(0, 60);
  meta.cal = { ...(meta.cal || {}), at: Date.now(), day: today(), events, workEvents, cals: calList };
  backend.saveMeta({ cal: meta.cal });
  render();
}
function refreshCal(interactive) {
  if (!calConnected()) return;
  const tk = calToken();
  const run = (t) => fetchCal(t).catch((e) => { if (e.status === 401) ss.set('kaishu2.ctok', null); toast('No pude leer el calendario (' + e.message + ')'); });
  if (tk) return run(tk);
  if (interactive) requestCal(meta.cal.email, run);
}
async function calCreate(id, text, due) {
  withCal(async (token) => {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const r = await fetch(CAL_API + 'calendars/primary/events', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ summary: text, description: 'Desde KNotas', start: { dateTime: new Date(due).toISOString(), timeZone: tz },
          end: { dateTime: new Date(due + 30 * 60000).toISOString(), timeZone: tz }, reminders: { useDefault: true } })
      });
      if (!r.ok) { const er = new Error('HTTP ' + r.status); er.status = r.status; throw er; }
      const ev = await r.json();
      saveItem(id, { calEventId: ev.id, calLink: okLink(ev.htmlLink) ? ev.htmlLink : '' });
      toast('Agendado en tu Calendar');
      updateCal();
      if (meta.cal && meta.cal.day === today() && ymd(new Date(due)) === today()) refreshCal(false);
    } catch (e) {
      if (e.status === 401) ss.set('kaishu2.ctok', null);
      toast('No pude agendarlo (' + e.message + ')');
    }
  });
}
function drawCalState() {
  const s = $('calState'), b = $('calBtn');
  if (!HAS_GMAIL) { s.textContent = 'Falta configurar el ID de cliente de Google.'; b.hidden = true; $('calOff').hidden = true; return; }
  b.hidden = false;
  drawWorkPick();
  if (calConnected()) {
    s.textContent = 'Conectado: ' + meta.cal.email + '. Tu agenda de hoy aparece arriba de las notas.';
    b.textContent = 'Actualizar agenda';
    $('calOff').hidden = false;
  } else {
    s.textContent = 'Mostrá tu agenda del día en KNotas y agendá notas directo en tu calendario.';
    b.textContent = 'Conectar Calendar';
    $('calOff').hidden = true;
  }
}
$('calBtn').addEventListener('click', () => {
  if (calConnected()) { refreshCal(true); return; }
  requestCal(null, async (token) => {
    try {
      const who = await gfetch('https://www.googleapis.com/oauth2/v3/userinfo', token);
      meta.cal = { email: who.email };
      backend.saveMeta({ cal: meta.cal });
      await fetchCal(token);
      toast('Calendar conectado: ' + who.email);
      drawCalState();
    } catch (e) { toast('No pude conectar el calendario (' + e.message + ')'); }
  });
});
$('calOff').addEventListener('click', () => askConfirm([{ title: '¿Desconectar Google Calendar?', txt: 'Tu agenda deja de mostrarse en KNotas. Lo que ya agendaste sigue en tu calendario.', no: 'Cancelar', yes: 'Desconectar' }],
  () => { meta.cal = null; backend.saveMeta({ cal: null }); ss.set('kaishu2.ctok', null); drawCalState(); render(); }));
function workToday() {
  const c = meta.cal;
  const all = (c && c.work && c.day === today() ? (c.workEvents || []) : []).filter((ev) => ev.d === today());
  const now = Date.now();
  return { all, left: all.filter((ev) => ev.all || new Date(ev.e || ev.s).getTime() > now).length };
}
function drawWorkPick() {
  const box = $('calWorkBox'), sel = $('calWork');
  box.hidden = !calConnected();
  if (box.hidden) return;
  const cals = (meta.cal.cals || []);
  sel.replaceChildren();
  const add = (v, t) => { const o = el('option', null, t); o.value = v; sel.append(o); };
  add('', cals.length ? 'Ninguno' : 'Tocá "Actualizar agenda" para ver tus calendarios');
  cals.filter((c) => !c.primary).forEach((c) => add(c.id, c.name));
  sel.value = meta.cal.work || '';
}
$('calWork').addEventListener('change', (e) => {
  meta.cal = { ...meta.cal, work: e.target.value, workEvents: null };
  backend.saveMeta({ cal: meta.cal });
  render();
  if (e.target.value) { refreshCal(true); toast('Listo: lo vas a ver en el modo MKC'); }
});
$('workRefresh').addEventListener('click', () => refreshCal(true));
$('workPick').addEventListener('click', () => $('openSettings').click());
function drawWork() {
  const box = $('workList');
  box.replaceChildren();
  const c = meta.cal;
  const help = (html) => { const d = el('div', 'work-help'); d.innerHTML = html; box.append(d); };
  $('workMeta').textContent = '';
  $('workRefresh').disabled = !(c && c.work);
  if (!c || !c.email) {
    help('Primero conectá tu Google Calendar personal en <b>Ajustes</b>. Después sumás el del laburo desde ahí.');
    return;
  }
  if (!c.work) {
    help('<p style="margin:0">Para ver tu agenda del laburo sin conectar la cuenta laboral:</p><ol>' +
      '<li>En el Calendar del laburo, abrí la configuración de tu calendario y compartilo con <b>' + c.email.replace(/[<>&]/g, '') + '</b> (con "Ver todos los detalles" si te deja; si no, solo vas a ver "Ocupado").</li>' +
      '<li>Aceptá la invitación que te llega a ese Gmail.</li>' +
      '<li>Volvé acá, tocá <b>Elegir calendario</b> y elegilo en "Calendario laboral".</li></ol>');
    return;
  }
  if (c.day !== today() || !c.workEvents) { help('Tocá <b>Actualizar</b> para traer tu agenda laboral.'); return; }
  const evs = c.workEvents;
  const w = workToday();
  $('workMeta').textContent = w.left ? w.left + (w.left === 1 ? ' pendiente hoy' : ' pendientes hoy') : '';
  if (!evs.length) { help('Nada agendado en los próximos 7 días.'); return; }
  const fmt = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'short' });
  const tm = new Date(); tm.setDate(tm.getDate() + 1);
  const days = [...new Set(evs.map((ev) => ev.d))];
  if (!days.includes(today())) days.unshift(today());
  const now = Date.now();
  days.forEach((d) => {
    const label = d === today() ? 'Hoy' : d === ymd(tm) ? 'Mañana' : fmt.format(new Date(d + 'T12:00'));
    box.append(el('div', 'work-day', label.charAt(0).toUpperCase() + label.slice(1)));
    const list = evs.filter((ev) => ev.d === d);
    if (!list.length) { box.append(el('p', 'agenda-empty', 'Nada más por hoy.')); return; }
    const ul = el('ul', 'agenda');
    list.forEach((ev) => {
      const li = el(ev.link ? 'a' : 'li', 'ev');
      if (ev.link) { li.href = ev.link; li.target = '_blank'; li.rel = 'noopener'; }
      const st = new Date(ev.s).getTime(), en = ev.e ? new Date(ev.e).getTime() : st;
      if (!ev.all && en < now) li.classList.add('past');
      if (!ev.all && st <= now && now < en) li.classList.add('now');
      li.append(el('span', 'ev-time', ev.all ? 'Todo el día' : hm(new Date(ev.s))), el('span', 'ev-text', ev.t));
      if (ev.link) { const x = el('li'); x.append(li); ul.append(x); } else ul.append(li);
    });
    box.append(ul);
  });
}

function drawAgenda(nl) {
  const c = meta.cal;
  if (!c || !c.email) return;
  const fresh = c.day === today();
  const evs = fresh ? (c.events || []) : [];
  const g = el('div', 'group g-agenda');
  const h = el('div', 'group-head');
  h.append(document.createTextNode('Agenda de hoy '), el('span', 'n', String(evs.length)));
  const rf = el('button', 'agenda-rf');
  rf.type = 'button';
  rf.setAttribute('aria-label', 'Actualizar agenda');
  rf.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"></path><path d="M21 3v5h-5"></path></svg>';
  rf.addEventListener('click', () => refreshCal(true));
  h.append(rf);
  g.append(h);
  if (!fresh) g.append(el('p', 'agenda-empty', 'Tocá ↻ para traer los eventos de hoy.'));
  else if (!evs.length) g.append(el('p', 'agenda-empty', 'Nada agendado para hoy.'));
  else {
    const ul = el('ul', 'agenda');
    const now = Date.now();
    evs.forEach((ev) => {
      const li = el(ev.link ? 'a' : 'li', 'ev');
      if (ev.link) { li.href = ev.link; li.target = '_blank'; li.rel = 'noopener'; }
      const st = new Date(ev.s).getTime(), en = ev.e ? new Date(ev.e).getTime() : st;
      if (!ev.all && en < now) li.classList.add('past');
      if (!ev.all && st <= now && now < en) li.classList.add('now');
      li.append(el('span', 'ev-time', ev.all ? 'Todo el día' : hm(new Date(ev.s))), el('span', 'ev-text', ev.t));
      if (ev.cal) li.append(el('span', 'ev-cal', ev.cal));
      if (ev.link) { const w = el('li'); w.append(li); ul.append(w); } else ul.append(li);
    });
    g.append(ul);
  }
  nl.append(g);
}

async function boot() {
  applyBg();
  applyMode(false);
  setTimeout(() => { if (backend && backend.mode === 'local') bootSequence(); }, 0);
  setTimeout(() => { seqDone = true; }, 2500);
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('sw', e));
  }
  try { backend = HAS_FB ? await CloudBackend() : LocalBackend(); }
  catch (e) { console.error(e); toast('No se pudo conectar con Firebase, uso modo local'); backend = LocalBackend(); }
  backend.start(
    (list) => { items = new Map(list.map((i) => [i.id, i])); if (!seqDone && list.length) bootSequence(); else render(); },
    (m) => {
      meta = m || {};
      if (meta.name) ls.set('kaishu2.name', meta.name);
      // La primera vez que llega la agenda guardada, la refresca si hay permiso vigente
      if (!calAutoDone && calConnected()) { calAutoDone = true; if (meta.cal.day !== today() || Date.now() - (meta.cal.at || 0) > 15 * 60000) refreshCal(false); }
      render();
    }
  );
  if (backend.mode === 'local') { migrateLegacy(); drawPushState(); setTimeout(() => { maybeShare(); refreshCal(false); }, 400); }
  $('loginBtn').addEventListener('click', async () => {
    $('gateMsg').textContent = '';
    try { await backend.login(); } catch (e) { $('gateMsg').textContent = 'No se pudo entrar: ' + (e.code || e.message); }
  });
  loadGis();
  drawReadouts();
  loadWx(false); loadUsd(false); loadMkt(false);
  setInterval(() => { if (!document.hidden) { loadWx(false); loadUsd(false); loadMkt(false); refreshCal(false); } }, 15 * 60000);
  setInterval(render, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
}
boot();
