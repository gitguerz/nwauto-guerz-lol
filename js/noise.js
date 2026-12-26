// New Windsor Auto Repair Center: "What's that noise?"
// A car drawn like a service manual, five parts marked. Tap a part (or a noise button, or point with
// your hand on camera) and it plays a rough version of that noise, made live with the Web Audio API,
// draws the sound as a waveform, and says what usually causes it. No recordings: every sound is built here.

const canvas = document.getElementById('car');                       // the drawing
const ctx = canvas.getContext('2d');                                 // its pen
const hint = document.getElementById('hint');                        // the line that says what to do
const handBtn = document.getElementById('hand-on');                  // "Point with my hand"
const chips = [...document.querySelectorAll('.chip')];               // the five noise buttons
const prefersReduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
let motionPaused = prefersReduced;
window.__nwautoMotionPaused = motionPaused;
const R = { part: document.getElementById('r-part'), title: document.getElementById('r-title'), body: document.getElementById('r-body'), wait: document.getElementById('r-wait') }; // the readout's lines

// The car lives in a 1000 x 420 drawing; it is scaled to fit the canvas.
const PARTS = {                                                      // each noise: where it is, what to say
  pads:    { x: 800, y: 286, n: 1, label: 'Brake pads', title: 'Probably worn brake pads.', body: 'Most pads have a small metal tab that squeals on purpose when they wear thin. It is the car asking for new pads.', wait: 'Wait too long and the squeal turns into a grind.' },
  rotor:   { x: 250, y: 320, n: 2, label: 'Rotors', title: 'Likely metal on metal.', body: 'A grind when you brake usually means the pads are gone and their steel backing is scraping the rotor.', wait: 'Don’t wait on this one. It cuts stopping power and adds rotors to the bill.' },
  cv:      { x: 680, y: 334, n: 3, label: 'CV joint', title: 'Often a worn CV joint.', body: 'Clicking that gets louder in tight turns usually comes from the joint that lets a front wheel steer while it drives the car, often after its rubber boot tears.', wait: 'Left alone, the joint can fail and that wheel stops driving the car.' },
  starter: { x: 812, y: 214, n: 4, label: 'Starter and battery', title: 'A weak battery or a tired starter.', body: 'One click and nothing means power reached the starter but the engine didn’t turn. A low battery, a loose cable or the starter itself are the usual suspects.', wait: 'It likes to happen at the worst time. Get it tested.' },
  tire:    { x: 188, y: 376, n: 5, label: 'Tire', title: 'Something’s off with a tire.', body: 'A thump that keeps time with your speed often points to a flat spot, a bulge in the sidewall or something stuck in the tread.', wait: 'A bulge can blow out. Get it looked at soon, scooters too.' },
};
let W = 0, H = 0, dpr = 1, s = 1, ox = 0, oy = 0;                    // canvas size and the drawing's scale and offset
let active = null, activeUntil = 0, wheelSpin = 0;                   // which part is playing, until when, wheel angle
let fingerPt = null, dwellPart = null, dwellStart = 0;               // hand-mode pointer and how long it has rested on a part

function size() {                                                    // fit to the canvas without blank-frame flashes
  const r = canvas.getBoundingClientRect();
  if (!r.width || !r.height) return;
  W = r.width; H = r.height; dpr = Math.min(devicePixelRatio || 1, 2);
  const bw = Math.round(W * dpr), bh = Math.round(H * dpr);
  if (canvas.width !== bw || canvas.height !== bh) {
    canvas.width = bw; canvas.height = bh;
  }
  s = Math.min(W / 1000, (H * .84) / 420); ox = (W - 1000 * s) / 2; oy = 6;
}
const X = x => ox + x * s, Y = y => oy + y * s;                      // drawing units to canvas pixels

// ---------- sound ----------
let ac = null, analyser = null, master = null, wave = null;          // audio context, its waveform reader, volume
function audio() {                                                   // make the audio graph on first use (browsers need a tap first)
  if (ac) return ac;
  ac = new (window.AudioContext || window.webkitAudioContext)();     // the sound engine
  master = ac.createGain(); master.gain.value = .5;                  // overall volume, kept polite
  analyser = ac.createAnalyser(); analyser.fftSize = 1024; wave = new Uint8Array(analyser.fftSize); // to draw the sound
  master.connect(analyser); analyser.connect(ac.destination);        // sounds → volume → waveform → speakers
  return ac;
}
function noiseBuffer(sec) {                                          // a few seconds of white noise to shape
  const b = ac.createBuffer(1, ac.sampleRate * sec, ac.sampleRate), d = b.getChannelData(0); // one channel
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;  // random samples
  return b;
}
function env(g, t, a, peak, hold, rel) {                             // a volume shape: rise, hold, fall
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + a); // rise
  g.gain.setValueAtTime(peak, t + a + hold); g.gain.exponentialRampToValueAtTime(.0001, t + a + hold + rel); // hold, then fall
}
function burst(t, len, freq, q, peak, type = 'bandpass') {           // a short filtered noise hit (a click or a scrape)
  const src = ac.createBufferSource(); src.buffer = noiseBuffer(len + .05); // noise
  const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; // shaped
  const g = ac.createGain(); env(g, t, .002, peak, len * .2, len * .8); // short envelope
  src.connect(f); f.connect(g); g.connect(master); src.start(t); src.stop(t + len + .05); // play
}
function thump(t, freq, peak, len) {                                 // a low hit (a tire flat spot, a starter's clunk)
  const o = ac.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(freq * 1.6, t); o.frequency.exponentialRampToValueAtTime(freq, t + len * .6); // a drop in pitch reads as a thud
  const g = ac.createGain(); env(g, t, .004, peak, .01, len);        // short
  o.connect(g); g.connect(master); o.start(t); o.stop(t + len + .1); // play
}
const SOUNDS = {                                                     // each noise, built from parts; returns how long it lasts
  pads(t) {                                                          // a high squeal that pulses as the wheel turns
    const o = ac.createOscillator(); o.frequency.value = 3150;       // the squeal
    const lfo = ac.createOscillator(); lfo.frequency.value = 7; const lg = ac.createGain(); lg.gain.value = 70; lfo.connect(lg); lg.connect(o.frequency); // a wobble in pitch
    const am = ac.createOscillator(); am.frequency.value = 1.6; const ag = ac.createGain(); ag.gain.value = .5; am.connect(ag); // pulses as the wheel turns
    const g = ac.createGain(); g.gain.value = .5; ag.connect(g.gain); // pulse the volume
    const e = ac.createGain(); env(e, t, .15, .16, 2, .5);           // overall shape
    o.connect(g); g.connect(e); e.connect(master); [o, lfo, am].forEach(n => { n.start(t); n.stop(t + 2.8); }); // play
    return 2.7;
  },
  rotor(t) {                                                         // a rough grind: shaped noise plus a low growl
    const src = ac.createBufferSource(); src.buffer = noiseBuffer(3); // the scrape
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 700; f.Q.value = 1.1; // its color
    const am = ac.createOscillator(); am.type = 'square'; am.frequency.value = 11; const ag = ac.createGain(); ag.gain.value = .35; am.connect(ag); // a rough judder
    const g = ac.createGain(); g.gain.value = .55; ag.connect(g.gain); // judder the volume
    const growl = ac.createOscillator(); growl.type = 'sawtooth'; growl.frequency.value = 82; const gg = ac.createGain(); gg.gain.value = .12; growl.connect(gg); // the low metal note
    const e = ac.createGain(); env(e, t, .2, .7, 1.9, .5);           // overall shape
    src.connect(f); f.connect(g); g.connect(e); gg.connect(e); e.connect(master); [src, am, growl].forEach(n => { n.start(t); n.stop(t + 3); }); // play
    return 2.8;
  },
  cv(t) {                                                            // clicks that speed up into a turn, then hold
    let at = t, gap = .2;                                            // first click, time between clicks
    while (at < t + 2.6) { burst(at, .018, 2600, 6, .9); at += gap; gap = Math.max(.085, gap * .9); } // each click
    return 2.7;
  },
  starter(t) {                                                       // one sharp click, nothing, try again
    [0, .9, 1.8].forEach(d => { burst(t + d, .03, 3200, 3, 1); thump(t + d + .005, 110, .5, .12); }); // click and clunk, three tries
    return 2.3;
  },
  tire(t) {                                                          // thumps that speed up with the car
    let at = t, gap = .55;                                           // first thump, time between thumps
    while (at < t + 3) { thump(at, 62, .9, .14); burst(at, .05, 300, .7, .18, 'lowpass'); at += gap; gap = Math.max(.14, gap * .86); } // each thump
    return 3.1;
  },
};

function play(key) {                                                 // play a part's noise and explain it
  const p = PARTS[key]; if (!p) return;
  audio(); if (ac.state === 'suspended') ac.resume();               // wake the sound engine
  const len = SOUNDS[key](ac.currentTime + .03);                     // build and start the noise
  active = key; activeUntil = performance.now() + len * 1000;        // remember what's playing
  chips.forEach(c => c.setAttribute('aria-pressed', String(c.dataset.part === key))); // mark the button
  R.part.textContent = `${p.n}. ${p.label}`; R.title.textContent = p.title; R.body.textContent = p.body; // explain
  R.wait.textContent = `${p.wait} Carmine checks yours before any work starts.`; // what happens if you wait, and the honest bit
  hint.textContent = 'Try another, or call and describe yours.';
  window.dispatchEvent(new CustomEvent('nwauto:noise', { detail: { part: key } }));
}

// ---------- drawing ----------
function line(pts, w = 2.2) {                                        // an ink line through drawing points
  ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(X(pts[0][0]), Y(pts[0][1]));
  for (let i = 1; i < pts.length; i++) ctx.lineTo(X(pts[i][0]), Y(pts[i][1]));
  ctx.stroke();
}
function wheel(cx, cy, ang, hot) {                                   // a wheel with a rotor behind it
  ctx.lineWidth = 2.4; ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(X(cx), Y(cy), 70 * s, 0, 7); ctx.fill(); ctx.stroke(); // tire
  ctx.beginPath(); ctx.arc(X(cx), Y(cy), 46 * s, 0, 7); ctx.stroke(); // rim
  ctx.setLineDash([3 * s, 4 * s]); ctx.beginPath(); ctx.arc(X(cx), Y(cy), 38 * s, 0, 7); ctx.stroke(); ctx.setLineDash([]); // rotor, dashed like a hidden part in a manual
  for (let k = 0; k < 5; k++) {                                      // five spokes
    const a = ang + k * Math.PI * 2 / 5;
    ctx.beginPath(); ctx.moveTo(X(cx) + Math.cos(a) * 10 * s, Y(cy) + Math.sin(a) * 10 * s); ctx.lineTo(X(cx) + Math.cos(a) * 44 * s, Y(cy) + Math.sin(a) * 44 * s); ctx.stroke();
  }
  if (hot) { ctx.strokeStyle = '#ff6b1a'; ctx.beginPath(); ctx.arc(X(cx), Y(cy), 70 * s, 0, 7); ctx.stroke(); ctx.strokeStyle = '#13202a'; } // glow the tire when it's the one
}
function drawCar(t) {
  ctx.strokeStyle = '#13202a'; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; // ink
  ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(19,32,42,.25)'; line([[20, 392], [980, 392]], 1.2); ctx.strokeStyle = '#13202a'; // the ground line
  ctx.fillStyle = 'rgba(255,255,255,.7)';                            // the body, lightly filled
  ctx.beginPath();                                                    // a plain sedan, facing right
  ctx.moveTo(X(70), Y(320)); ctx.lineTo(X(70), Y(250)); ctx.quadraticCurveTo(X(80), Y(222), X(150), Y(214)); // tail
  ctx.lineTo(X(300), Y(204)); ctx.quadraticCurveTo(X(360), Y(130), X(450), Y(118)); // up the back window
  ctx.lineTo(X(610), Y(118)); ctx.quadraticCurveTo(X(680), Y(128), X(730), Y(196)); // roof, down the windshield
  ctx.lineTo(X(890), Y(216)); ctx.quadraticCurveTo(X(948), Y(226), X(950), Y(270)); ctx.lineTo(X(950), Y(320)); // hood and nose
  ctx.lineTo(X(840), Y(320)); ctx.arc(X(760), Y(320), 84 * s, 0, Math.PI, true); // front wheel arch
  ctx.lineTo(X(330), Y(320)); ctx.arc(X(250), Y(320), 84 * s, 0, Math.PI, true); // rear wheel arch
  ctx.closePath(); ctx.fill(); ctx.lineWidth = 2.6; ctx.stroke();
  line([[340, 204], [395, 140], [520, 132], [520, 204]], 1.8);       // rear window
  line([[540, 204], [540, 132], [610, 132], [690, 198]], 1.8);       // front window
  line([[530, 204], [530, 316]], 1.4); line([[300, 236], [880, 236]], 1.2); // door seam and body line
  ctx.setLineDash([5 * s, 5 * s]); line([[770, 198], [860, 206], [860, 252], [770, 252], [770, 198]], 1.3); ctx.setLineDash([]); // engine bay, dashed: hidden parts
  ctx.setLineDash([5 * s, 5 * s]); line([[660, 334], [760, 324]], 2); ctx.setLineDash([]); // the front axle under the car
  const spinning = active && (active === 'tire' || active === 'cv' || active === 'pads' || active === 'rotor') && !motionPaused; // wheels turn for the driving noises
  if (spinning) wheelSpin += .09;                                    // roll
  wheel(250, 320, wheelSpin, active === 'tire'); wheel(760, 320, wheelSpin, false); // both wheels
  ctx.fillStyle = '#13202a'; ctx.beginPath(); ctx.roundRect(X(782), Y(270), 26 * s, 34 * s, 5 * s); ctx.fill(); // the front brake caliper
}
function drawParts(t) {                                              // the numbered callouts
  for (const [key, p] of Object.entries(PARTS)) {
    const hot = active === key, x = X(p.x), y = Y(p.y), r = 15 * Math.max(s, .8); // where, and how big on this screen (never too small to tap)
    if (hot && !motionPaused) for (let k = 0; k < 2; k++) {                 // rings that spread out while it plays
      const ph = ((t / 900) + k / 2) % 1;
      ctx.strokeStyle = `rgba(255,107,26,${1 - ph})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, r + ph * 34 * Math.max(s, .55), 0, 7); ctx.stroke();
    }
    const near = dwellPart === key;                                  // the hand is resting on it
    ctx.fillStyle = hot ? '#ff6b1a' : near ? '#ffd2b8' : '#fff'; ctx.strokeStyle = '#ff6b1a'; ctx.lineWidth = 3; // the marker
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = hot ? '#fff' : '#13202a'; ctx.font = `800 ${Math.round(r * 1.15)}px "Chakra Petch", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(p.n, x, y + 1); // its number
    if (near) {                                                      // a ring that fills while the hand waits
      ctx.strokeStyle = '#13202a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, r + 6, -Math.PI / 2, -Math.PI / 2 + Math.min(1, (performance.now() - dwellStart) / 700) * Math.PI * 2); ctx.stroke();
    }
  }
}
function drawWave() {                                                // the sound, as a line along the bottom
  const top = H * .86, h = H * .12;                                  // a strip under the car
  ctx.strokeStyle = 'rgba(19,32,42,.18)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(10, top + h / 2); ctx.lineTo(W - 10, top + h / 2); ctx.stroke(); // the flat line
  if (!analyser || !active) return;                                  // nothing playing
  analyser.getByteTimeDomainData(wave);                              // the sound right now
  ctx.strokeStyle = '#ff6b1a'; ctx.lineWidth = 2; ctx.beginPath();
  for (let i = 0; i < wave.length; i++) { const x = 10 + (W - 20) * i / (wave.length - 1), y = top + h / 2 + (wave[i] - 128) / 128 * h * 1.6; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } // trace it
  ctx.stroke();
}
function frame(t) {                                                  // one frame
  if (active && performance.now() > activeUntil) { active = null; chips.forEach(c => c.setAttribute('aria-pressed', 'false')); } // the noise ended
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H); // fresh
  drawCar(t); drawParts(t); drawWave();                              // everything
  if (fingerPt) { ctx.fillStyle = 'rgba(19,32,42,.85)'; ctx.beginPath(); ctx.arc(fingerPt.x, fingerPt.y, 7, 0, 7); ctx.fill(); } // where the hand points
  requestAnimationFrame(frame);                                      // next
}

// ---------- picking a part ----------
function partAt(x, y) {                                              // which marker is under this canvas point
  let best = null, bd = Infinity;
  for (const [key, p] of Object.entries(PARTS)) { const d = Math.hypot(X(p.x) - x, Y(p.y) - y); if (d < bd) { bd = d; best = key; } } // nearest
  return bd < Math.max(34, 60 * s) ? best : null;                    // close enough to count
}
canvas.addEventListener('click', e => { const r = canvas.getBoundingClientRect(); const k = partAt(e.clientX - r.left, e.clientY - r.top); if (k) play(k); }); // tap a part
chips.forEach(c => c.addEventListener('click', () => {               // or a noise button
  play(c.dataset.part);                                              // play it
  const r = document.getElementById('readout').getBoundingClientRect(); // on a phone the explanation can be below the screen
  if (r.bottom > innerHeight) document.getElementById('readout').scrollIntoView({ block: 'end', behavior: motionPaused ? 'auto' : 'smooth' }); // bring it into view
}));

// ---------- hand tracking: point and hold (hardened instant shutoff) ----------
let landmarker = null, camOn = false, activeStream = null, camSession = 0, watchRaf = 0;

function stopStream(stream) {
  if (!stream) return;
  stream.getTracks().forEach(t => {
    try { t.enabled = false; t.stop(); } catch (_) {}
  });
}

function stopCam() {
  camSession++;
  camOn = false;
  if (watchRaf) { cancelAnimationFrame(watchRaf); watchRaf = 0; }
  fingerPt = null; dwellPart = null;
  const v = document.getElementById('cam');
  stopStream(activeStream);
  activeStream = null;
  if (v) {
    stopStream(v.srcObject);
    try { v.pause(); } catch (_) {}
    v.srcObject = null;
  }
  handBtn.textContent = 'Point with my hand';
  handBtn.setAttribute('aria-pressed', 'false');
}

handBtn.addEventListener('click', async () => {
  if (camOn || activeStream || handBtn.getAttribute('aria-pressed') === 'true') {
    stopCam();
    return;
  }
  const mySession = ++camSession;
  audio();
  handBtn.textContent = 'Starting camera…';
  handBtn.setAttribute('aria-pressed', 'true');
  try {
    const video = document.getElementById('cam');
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 } });
    if (mySession !== camSession) { stopStream(stream); return; }
    activeStream = stream;
    video.srcObject = stream;
    await video.play();
    if (mySession !== camSession) { stopCam(); return; }
    if (!landmarker) {
      const vision = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs');
      const files = await vision.FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm');
      landmarker = await vision.HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task', delegate: 'GPU' },
        runningMode: 'VIDEO',
        numHands: 1
      });
    }
    if (mySession !== camSession) { stopCam(); return; }
    camOn = true;
    handBtn.textContent = 'Turn camera off';
    handBtn.setAttribute('aria-pressed', 'true');
    hint.textContent = 'Point at a number and hold still.';
    watch(video, mySession);
  } catch (err) {
    if (mySession === camSession) {
      stopCam();
      handBtn.textContent = 'Camera unavailable';
      hint.textContent = 'No camera here. The mouse, a finger or the buttons all work.';
    }
  }
});

function watch(video, mySession) {
  if (!camOn || mySession !== camSession) return;
  if (video.readyState >= 2) {
    const res = landmarker.detectForVideo(video, performance.now());
    const h = res.landmarks && res.landmarks[0];
    if (h) {
      fingerPt = { x: (1 - h[8].x) * W, y: h[8].y * H };
      const k = partAt(fingerPt.x, fingerPt.y);
      if (k !== dwellPart) { dwellPart = k; dwellStart = performance.now(); }
      else if (k && performance.now() - dwellStart > 700 && active !== k) { play(k); dwellStart = performance.now() + 2500; }
    } else { fingerPt = null; dwellPart = null; }
  }
  watchRaf = requestAnimationFrame(() => watch(video, mySession));
}

addEventListener('pagehide', stopCam);
document.addEventListener('visibilitychange', () => { if (document.hidden) stopCam(); });

// ---------- open now, and today's row ----------
(function openState() {
  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' })); // shop time
  const d = now.getDay(), m = now.getHours() * 60 + now.getMinutes(); // weekday, minutes since midnight
  const close = d === 6 ? 720 : 1020;                                // noon Saturday, 5 PM weekdays
  const badge = document.getElementById('open-badge');
  if (d !== 0 && m >= 510 && m < close) { badge.classList.add('is-open'); badge.textContent = 'Open now'; } else badge.textContent = 'Closed now'; // 8:30 open
  document.querySelectorAll('.week tr').forEach(r => { if (r.dataset.days === String(d)) r.classList.add('is-today'); }); // today
})();

size(); addEventListener('resize', () => { if (canvas.getBoundingClientRect().width !== W) size(); }); // fit, refit when the width changes
requestAnimationFrame(frame);                                        // go


// ---------- mobile menu drawer & synced pause-motion toggle ----------
(function wireControls() {
  const menuBtn = document.getElementById('menu-btn');
  const drawer = document.getElementById('mobile-drawer');
  if (menuBtn && drawer) {
    const setOpen = open => {
      drawer.hidden = !open;
      menuBtn.setAttribute('aria-expanded', String(open));
      menuBtn.textContent = open ? 'Close' : 'Menu';
    };
    menuBtn.addEventListener('click', () => setOpen(drawer.hidden));
    drawer.querySelectorAll('a').forEach(a => a.addEventListener('click', () => setOpen(false)));
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !drawer.hidden) { setOpen(false); menuBtn.focus(); }
    });
  }

  const motionBtns = [...document.querySelectorAll('[data-motion-toggle]')];
  const syncMotionUI = () => {
    motionBtns.forEach(btn => {
      btn.setAttribute('aria-pressed', String(motionPaused));
      btn.textContent = motionPaused ? 'Resume motion' : 'Pause motion';
    });
  };
  syncMotionUI();
  motionBtns.forEach(btn => btn.addEventListener('click', () => {
    motionPaused = !motionPaused;
    window.__nwautoMotionPaused = motionPaused;
    syncMotionUI();
    window.dispatchEvent(new CustomEvent('nwauto:motion', { detail: { paused: motionPaused } }));
  }));
})();
