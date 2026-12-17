// Plow Patrol: Push and Salt
// Step 1: plowing feel (truck, snow grid, pile weight, stopping, bites, drop zones).
// Step 2: full level (job card, helper on the sidewalks, salt stage, sunrise clock,
//         store opening, stars, results).
(() => {
  'use strict';

  const C = window.CONFIG;
  const LEVELS = window.LEVELS;
  const DT = 1 / C.tickRate;
  const TAU = Math.PI * 2;

  const canvas = document.getElementById('game');
  let ctx = canvas.getContext('2d'); // swapped briefly to draw Garage pictures
  const $ = (id) => document.getElementById(id);

  // ---------- helpers ----------
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const angDiff = (a, b) => {
    let d = (a - b) % TAU;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    return d;
  };
  const hash = (x, y) => {
    let h = (x * 374761393 + y * 668265263) | 0;
    h = (h ^ (h >>> 13)) * 1274126177;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const fmtTime = (sec) => { const s = Math.round(sec); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  function roundRect(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  // ---------- storage ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem('snowplow.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('snowplow.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };
  // ---------- player slots ----------
  // Three slots, one per kid. Each holds money, upgrades, stars, best times and settings,
  // and is saved after every level and every purchase.
  const UPGRADE_KEYS = ['engine', 'plow', 'tires', 'saltHopper', 'saltSpreader', 'crewSize', 'snowTool', 'saltTool'];
  const AVATARS = [['🐻', 'Bear'], ['🦊', 'Fox'], ['🐧', 'Penguin'], ['🐰', 'Bunny'], ['🐸', 'Frog'], ['🦉', 'Owl'], ['🐶', 'Puppy'], ['🐱', 'Kitty']];
  function newSlot(avatar) {
    const upgrades = {};
    UPGRADE_KEYS.forEach((k) => { upgrades[k] = 0; });
    return { avatar, money: 0, upgrades, helperNames: [C.helpers.names[0]], levels: {}, settings: { muted: false } };
  }
  let slots = store.get('slots', null);
  if (!Array.isArray(slots) || slots.length !== 3) {
    slots = [null, null, null];
    const old = store.get('progress', null); // saved before player slots existed
    if (old && (old.money > 0 || Object.keys(old.levels || {}).length)) slots[0] = Object.assign(newSlot(0), { money: old.money, levels: old.levels || {} });
  }
  slots.forEach((sl) => { // fill in anything added since the slot was saved
    if (!sl) return;
    const d = newSlot(sl.avatar);
    for (const k in d) if (sl[k] === undefined) sl[k] = d[k];
    UPGRADE_KEYS.forEach((k) => { if (sl.upgrades[k] === undefined) sl.upgrades[k] = 0; });
  });
  let slotIdx = -1;
  let progress = newSlot(0); // the slot being played
  const saveProgress = () => store.set('slots', slots);

  // ---------- sound ----------
  const Sound = {
    ac: null,
    muted: store.get('muted', false),
    init() {
      if (this.ac) { if (this.ac.state === 'suspended') this.ac.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ac = (this.ac = new AC());
      this.master = ac.createGain();
      this.master.gain.value = this.muted ? 0 : 1;
      this.master.connect(ac.destination);

      // engine: two oscillators through a low-pass filter
      this.engGain = ac.createGain(); this.engGain.gain.value = 0;
      this.engFilter = ac.createBiquadFilter(); this.engFilter.type = 'lowpass'; this.engFilter.frequency.value = 380;
      this.eng1 = ac.createOscillator(); this.eng1.type = 'sawtooth'; this.eng1.frequency.value = 60;
      this.eng2 = ac.createOscillator(); this.eng2.type = 'square'; this.eng2.frequency.value = 30;
      const g2 = ac.createGain(); g2.gain.value = 0.5;
      this.eng1.connect(this.engFilter); this.eng2.connect(g2); g2.connect(this.engFilter);
      this.engFilter.connect(this.engGain); this.engGain.connect(this.master);
      this.eng1.start(); this.eng2.start();

      // scrape / salt hiss: looped noise through a band-pass filter
      const len = ac.sampleRate;
      const buf = ac.createBuffer(1, len, ac.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const noise = ac.createBufferSource(); noise.buffer = buf; noise.loop = true;
      this.noiseFilter = ac.createBiquadFilter(); this.noiseFilter.type = 'bandpass'; this.noiseFilter.frequency.value = 1100; this.noiseFilter.Q.value = 0.8;
      this.scrapeGain = ac.createGain(); this.scrapeGain.gain.value = 0;
      noise.connect(this.noiseFilter); this.noiseFilter.connect(this.scrapeGain); this.scrapeGain.connect(this.master);
      noise.start();
    },
    setMuted(m) {
      this.muted = m; store.set('muted', m);
      if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 1, this.ac.currentTime, 0.02);
    },
    update(active, speedRatio, load, scraping, salting) {
      if (!this.ac) return;
      const t = this.ac.currentTime;
      const vol = active ? 0.05 + 0.05 * load : 0;
      const f = 62 + 30 * speedRatio - 22 * load; // the hum deepens as the load grows
      this.engGain.gain.setTargetAtTime(vol, t, 0.08);
      this.eng1.frequency.setTargetAtTime(f, t, 0.1);
      this.eng2.frequency.setTargetAtTime(f / 2, t, 0.1);
      this.engFilter.frequency.setTargetAtTime(300 + 300 * speedRatio, t, 0.1);
      this.noiseFilter.frequency.setTargetAtTime(salting ? 4000 : 1100, t, 0.05);
      this.scrapeGain.gain.setTargetAtTime(active && (scraping || salting) ? (salting ? 0.025 : 0.05) : 0, t, 0.05);
    },
    tone(freqs, gap, vol, len, type) {
      if (!this.ac) return;
      const t0 = this.ac.currentTime;
      freqs.forEach((f, i) => {
        const o = this.ac.createOscillator(); o.type = type || 'sine'; o.frequency.value = f;
        const g = this.ac.createGain();
        const t = t0 + i * gap;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(vol, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t + len);
        o.connect(g); g.connect(this.master);
        o.start(t); o.stop(t + len + 0.05);
      });
    },
    chime() { this.tone([784, 988, 1175, 1568], 0.11, 0.18, 0.6); },
    star(n) { this.tone([880 * Math.pow(1.26, n)], 0, 0.2, 0.7); },
    ding() { this.tone([1320, 1760], 0.08, 0.12, 0.3); },
    honk() { this.tone([392, 392], 0.18, 0.08, 0.14, 'square'); },
    plop() {
      if (!this.ac) return;
      const t = this.ac.currentTime;
      const o = this.ac.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(320, t); o.frequency.exponentialRampToValueAtTime(110, t + 0.18);
      const g = this.ac.createGain();
      g.gain.setValueAtTime(0.15, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.25);
    },
  };

  // ---------- input ----------
  const keys = new Set();
  const stick = { id: null, ox: 0, oy: 0, cx: 0, cy: 0, dead: 10, max: 70 };
  const taps = new Map(); // pointerId -> {x, y, t}
  let reverseHeld = false;
  let lastInput = 'touch';

  // Controls are forward / backward / turn, relative to the truck.
  // Keyboard: up/W forward, down/S (or Space) back, left/A and right/D turn.
  // Touch: the stick's up/down is forward/back and its left/right turns; the Back button also backs up.
  // Returns mag (forward throttle 0..1), rev (backing up), back (reverse throttle 0..1), turn (-1..1).
  function readInput() {
    let thr = 0, turn = 0;
    if (stick.id !== null) {
      const ax = (v) => {
        const a = Math.abs(v);
        if (a < stick.dead * 1.5) return 0;
        return Math.sign(v) * (0.4 + 0.6 * clamp((a - stick.dead * 1.5) / (stick.max - stick.dead * 1.5), 0, 1));
      };
      thr = -ax(stick.cy - stick.oy);
      turn = ax(stick.cx - stick.ox);
    } else {
      thr = (keys.has('up') ? 1 : 0) - (keys.has('down') ? 1 : 0);
      turn = (keys.has('right') ? 1 : 0) - (keys.has('left') ? 1 : 0);
    }
    if (reverseHeld || keys.has('space')) thr = -1;
    return { mag: Math.max(0, thr), rev: thr < 0, back: Math.max(0, -thr), turn };
  }

  const KEYMAP = {
    ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'space',
  };
  window.addEventListener('keydown', (e) => {
    Sound.init();
    if (e.code === 'Backquote') { debug = !debug; return; }
    if (e.code === 'Escape' && screen === 'play') { pause(); return; }
    if ((e.code === 'Digit1' || e.code === 'Digit2') && screen === 'play') { usePower(e.code === 'Digit1' ? 0 : 1); return; }
    const k = KEYMAP[e.code];
    if (k && screen === 'play') { keys.add(k); lastInput = 'keys'; e.preventDefault(); }
  });
  window.addEventListener('keyup', (e) => { const k = KEYMAP[e.code]; if (k) keys.delete(k); });
  window.addEventListener('blur', () => { keys.clear(); reverseHeld = false; stick.id = null; $('reverseBtn').classList.remove('held'); });

  canvas.addEventListener('pointerdown', (e) => {
    Sound.init();
    if (e.pointerType !== 'mouse') lastInput = 'touch';
    taps.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now() });
    if (stick.id === null && e.clientX < window.innerWidth / 2 && e.clientY > C.view.hudHeight) {
      stick.id = e.pointerId; stick.ox = stick.cx = e.clientX; stick.oy = stick.cy = e.clientY;
    }
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stick.id) return;
    stick.cx = e.clientX; stick.cy = e.clientY;
    // the base follows the thumb if it drifts too far, so the stick never "runs out"
    const vx = stick.cx - stick.ox, vy = stick.cy - stick.oy, len = Math.hypot(vx, vy);
    if (len > stick.max * 1.4) { const k = (len - stick.max * 1.4) / len; stick.ox += vx * k; stick.oy += vy * k; }
  });
  const endPointer = (e) => {
    if (e.pointerId === stick.id) stick.id = null;
    const tp = taps.get(e.pointerId);
    taps.delete(e.pointerId);
    // a short tap with little movement is a tap on the world (flag a sidewalk)
    if (tp && e.type === 'pointerup' && performance.now() - tp.t < 400 && Math.hypot(e.clientX - tp.x, e.clientY - tp.y) < 14) {
      tapWorld(e.clientX, e.clientY);
    }
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  const rb = $('reverseBtn');
  const revDown = (e) => { Sound.init(); reverseHeld = true; rb.classList.add('held'); try { rb.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } e.preventDefault(); };
  const revUp = () => { reverseHeld = false; rb.classList.remove('held'); };
  rb.addEventListener('pointerdown', revDown);
  rb.addEventListener('pointerup', revUp);
  rb.addEventListener('pointercancel', revUp);
  rb.addEventListener('lostpointercapture', revUp);
  rb.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---------- game state ----------
  let S = null; // the current level's state
  let screen = 'title'; // title | job | play | stage | paused | results
  let debug = /debug/.test(location.search);
  let jobIdx = 0;

  function truckStats() {
    const u = C.upgrades, up = progress.upgrades;
    const lv = (k) => clamp(up[k] || 0, 0, u[k].length - 1);
    return {
      pushLimit: u.engine[lv('engine')].pushLimit * difficulty().pushMultiplier,
      bladeWidth: u.plow[lv('plow')].width,
      spill: u.plow[lv('plow')].spill,
      topSpeed: u.tires[lv('tires')].speed,
      hopper: u.saltHopper[lv('saltHopper')].tiles,
      spreadWidth: u.saltSpreader[lv('saltSpreader')].width,
      crew: u.crewSize[lv('crewSize')].helpers,
      shovelRate: u.snowTool[lv('snowTool')].rate,
      saltRate: u.saltTool[lv('saltTool')].rate,
      up: Object.fromEntries(UPGRADE_KEYS.map((k) => [k, lv(k)])), // levels, for drawing
    };
  }

  function difficulty() { return C.difficulty[progress.settings.difficulty] || C.difficulty.normal; }

  function entranceOf(L) { return L.entrance || { x: Math.floor(L.w / 2) - 2, w: 5 }; }

  function buildLevel(L) {
    const W = L.w, H = L.h, n = W * H;
    const grid = new Float32Array(n);
    const solid = new Uint8Array(n);
    const zoneOf = new Int8Array(n).fill(-1);
    const wet = new Uint8Array(n);
    const pole = new Uint8Array(n);
    const inRect = (r, f) => {
      for (let y = Math.max(0, r.y); y < Math.min(H, r.y + r.h); y++)
        for (let x = Math.max(0, r.x); x < Math.min(W, r.x + r.w); x++) f(y * W + x);
    };
    grid.fill(L.depth);
    (L.drifts || []).forEach((d) => inRect(d, (i) => { grid[i] = Math.max(grid[i], d.depth); }));
    (L.clear || []).forEach((r) => inRect(r, (i) => { grid[i] = 0; }));
    (L.obstacles || []).forEach((o) => {
      const r = o.type === 'pole' ? { x: o.x, y: o.y, w: 1, h: 1 } : o;
      inRect(r, (i) => { solid[i] = 1; grid[i] = 0; if (o.type === 'pole') pole[i] = 1; });
    });
    L.zones.forEach((z, zi) => inRect(z, (i) => { zoneOf[i] = zi; grid[i] = 0; }));
    if (L.snow === 'wet') wet.fill(1);
    (L.wet || []).forEach((r) => inRect(r, (i) => { wet[i] = 1; }));
    return { grid, solid, zoneOf, wet, pole };
  }

  // The sidewalk is one tile wide all the way round the lot, walked as a loop
  // (clockwise from the top-left corner). The driveway is a crosswalk with no snow.
  function buildWalks(L) {
    const W = L.w, H = L.h, ent = entranceOf(L);
    const tiles = [];
    const add = (x, y, nx, ny) => tiles.push({ x, y, nx, ny, cross: y === H && x >= ent.x && x < ent.x + ent.w });
    for (let x = -1; x <= W; x++) add(x, -1, 0, -1);
    for (let y = 0; y < H; y++) add(W, y, 1, 0);
    for (let x = W; x >= -1; x--) add(x, H, 0, 1);
    for (let y = H - 1; y >= 0; y--) add(-1, y, -1, 0);
    // corners throw snow diagonally
    const r = Math.SQRT1_2;
    tiles[0].nx = -r; tiles[0].ny = -r;
    tiles[W + 1].nx = r; tiles[W + 1].ny = -r;
    tiles[W + 2 + H].nx = r; tiles[W + 2 + H].ny = r;
    tiles[2 * W + 3 + H].nx = -r; tiles[2 * W + 3 + H].ny = r;

    const N = tiles.length;
    const section = new Int16Array(N).fill(-1);
    const sections = [];
    let cur = null;
    for (let i = 0; i < N; i++) {
      if (tiles[i].cross) { cur = null; continue; }
      if (!cur || cur.tiles.length >= C.helpers.sectionLength) { cur = { tiles: [] }; sections.push(cur); }
      cur.tiles.push(i);
      section[i] = sections.length - 1;
    }
    sections.forEach((s) => { s.mid = s.tiles[Math.floor(s.tiles.length / 2)]; });
    const index = new Map();
    tiles.forEach((t, i) => index.set(t.x + ',' + t.y, i));
    const depth = new Float32Array(N);
    let count = 0;
    tiles.forEach((t, i) => { if (!t.cross) { depth[i] = L.depth; count++; } });
    return {
      tiles, N, section, sections, index, count, depth,
      salted: new Uint8Array(N), saltProg: new Float32Array(N), grass: new Float32Array(N),
    };
  }

  // Tiles the plow can reach: the truck's middle needs a 3x3 patch clear of walls, and the
  // blade reaches about 3 tiles from there. Everything else is sheltered.
  function shelterMask(L, solid) {
    const W = L.w, H = L.h, n = W * H;
    const stand = (x, y) => {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= W || Y >= H || solid[Y * W + X]) return false;
      }
      return true;
    };
    const reach = new Uint8Array(n);
    const sx = clamp(Math.floor(L.truck.x), 1, W - 2), sy = clamp(Math.floor(L.truck.y), 1, H - 2);
    const q = [sy * W + sx]; reach[q[0]] = 1;
    while (q.length) {
      const i = q.pop(), x = i % W, y = (i / W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Y = y + dy, j = Y * W + X;
        if (X < 0 || Y < 0 || X >= W || Y >= H || reach[j] || !stand(X, Y)) continue;
        reach[j] = 1; q.push(j);
      }
    }
    const near = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (!reach[i]) continue;
      const x = i % W, y = (i / W) | 0;
      for (let Y = Math.max(0, y - 3); Y <= Math.min(H - 1, y + 3); Y++)
        for (let X = Math.max(0, x - 3); X <= Math.min(W - 1, x + 3); X++) near[Y * W + X] = 1;
    }
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (!near[i] && !solid[i]) out[i] = 1;
    return out;
  }

  function startLevel(idx) {
    const L = LEVELS[idx];
    jobIdx = idx;
    const { grid, solid, zoneOf, wet, pole } = buildLevel(L);
    // Narrow gaps the plow can never get into (between parked cars, behind islands) stay
    // sheltered: no snow lands there and they don't count toward the lot.
    const sheltered = shelterMask(L, solid);
    for (let i = 0; i < grid.length; i++) if (sheltered[i]) grid[i] = 0;
    let total = 0;
    for (let i = 0; i < grid.length; i++) total += grid[i];
    const lotIdx = [];
    for (let i = 0; i < grid.length; i++) if (!solid[i] && zoneOf[i] < 0 && !sheltered[i]) lotIdx.push(i);
    const lotTiles = lotIdx.length;
    // zones are sized for the snow on the lot plus what will still fall during the job
    const fallExpected = L.snowfall ? L.snowfall.rate * L.snowfall.seconds * lotTiles : 0;
    const walks = buildWalks(L);
    let walkSnow = 0;
    for (let i = 0; i < walks.N; i++) walkSnow += walks.depth[i];
    const stats = truckStats();
    const shed = L.shed || { x: 0.3, w: 3.2 };
    const diff = difficulty();
    // keep-clear spots, plus the two rows inside the driveway from the levels that use them
    const spots = (L.keepClear || []).map((k) => ({ ...k }));
    if (L.keepEntrance) { const ent = entranceOf(L); spots.push({ type: 'entrance', x: ent.x, y: L.h - 2, w: ent.w, h: 2 }); }
    spots.forEach((sp) => {
      sp.tiles = [];
      for (let y = sp.y; y < sp.y + sp.h; y++)
        for (let x = sp.x; x < sp.x + sp.w; x++) {
          const i = y * L.w + x;
          if (x >= 0 && y >= 0 && x < L.w && y < L.h && !solid[i] && zoneOf[i] < 0 && !sheltered[i]) sp.tiles.push(i);
        }
      sp.snowy = true;
    });

    S = {
      idx, L, W: L.w, H: L.h, grid, solid, zoneOf, lotTiles, sheltered,
      salted: new Uint8Array(grid.length),
      walks,
      factor: C.snowTypes[L.snow],
      stats,
      stage: 'clear', // clear | salt | open
      zones: L.zones.map((z) => ({ ...z, cap: z.capacity * (total + fallExpected), fill: 0, shown: 0, full: false, flash: 0 })),
      wet, pole, lotIdx, snowfall: L.snowfall || null, fallen: 0, fallAcc: 0, walkAcc: 0,
      piles: [],
      truck: {
        x: L.truck.x, y: L.truck.y, a: L.truck.angle, vx: 0, vy: 0,
        blade: 0, bladeW: 0, load: 0, wheel: 0, speed: 0,
        stuck: false, blocked: false, reversing: false, trouble: 0, scraping: 0, salting: 0, throttle: 0,
        hopper: stats.hopper, refill: 0,
      },
      shed, pad: { x: shed.x + shed.w / 2, y: 1.3 },
      helpers: [],
      helperBoost: 1,
      flag: -1,
      particles: [],
      cars: [],
      total0: total + walkSnow,
      time: 0, tick: 0, openTime: (L.open || 180) * diff.timeMultiplier,
      clock: 0, clockOn: diff.clock, finishClock: 0, autoRev: 0,
      spots, kcSnowy: spots.length, kcAtEnd: 0,
      buried: new Map(), items: [], held: [null, null], effects: {}, lateSpawned: false, melted: 0,
      puTipUntil: 0, puTipShown: false, slotsFullUntil: -99, slotsFullItem: null, fullTipUntil: 0, fullZone: null,
      lot: 0, walk: 0, lotSalt: 0, walkSalt: 0,
      clearAtEnd: 0, finishTime: 0, openTimer: 0,
      stagePrompted: false,
      tip: L.tip || null, tipTime: 0, saltTipUntil: 0,
      everStuck: false,
      dirty: new Uint8Array(grid.length), dirtyList: [],
      pileSeed: 1,
    };
    // helpers start by the salt shed
    const startIdx = clamp(Math.round(S.pad.x) + 1, 0, walks.N - 1);
    for (let k = 0; k < stats.crew; k++) {
      S.helpers.push({ p: (startIdx + k * 2) % walks.N, section: -1, tile: -1, state: 'idle', face: 1, anim: Math.random() * 3, look: { ...C.helpers.looks[k % C.helpers.looks.length], name: progress.helperNames[k] || '' } });
    }
    // power-ups hide in the snow; one on bare ground just sits there to be picked up
    for (const pu of L.powerUps || []) {
      const i = pu.y * L.w + pu.x;
      if (grid[i] > 0) S.buried.set(i, pu.type); else S.items.push({ x: pu.x + 0.5, y: pu.y + 0.5, type: pu.type, t: 1 });
    }
    for (let i = 0; i < grid.length; i++) markDirty(i);
    view.camX = undefined;
    flakes.length = 0;
    measure();
    $('jobName').textContent = 'Job ' + L.id + ' · ' + L.name;
    $('btnSalt').classList.add('hidden');
    setMeterMode('clear');
    setScreen('play');
    layout();
  }

  // ---------- truck geometry ----------
  // local frame: +x forward, +y to the truck's right
  function heading(a) { return { hx: Math.cos(a), hy: Math.sin(a), px: -Math.sin(a), py: Math.cos(a) }; }
  function toWorld(x, y, a, lx, ly) {
    const c = Math.cos(a), s = Math.sin(a);
    return [x + c * lx - s * ly, y + s * lx + c * ly];
  }

  function tileAt(x, y) {
    if (x < 0 || y < 0 || x >= S.W || y >= S.H) return -1;
    return (y | 0) * S.W + (x | 0);
  }
  // 0 = free, 1 = inside a full drop zone, 2 = a real wall (edge, car, pole, island)
  function blockedPoint(x, y, blade) {
    if (x < 0.02 || y < 0.02 || x > S.W - 0.02 || y > S.H - 0.02) return 2;
    const i = tileAt(x, y);
    if (i >= 0 && S.pole[i]) return 0; // lamp posts are round bumps, handled by polePen()
    if (i < 0 || S.solid[i]) return 2;
    return fullZoneTile(i) ? 1 : 0;
  }
  function fullZoneTile(i) { const z = S.zoneOf[i]; return z >= 0 && S.zones[z].full; }

  function collisionCount(x, y, a, withPile) {
    const T = C.truck, hl = T.length / 2, hw = T.width / 2, bw = S.stats.bladeWidth / 2 - 0.05, bf = T.bladeOffset + 0.2;
    const pts = [
      [-hl, -hw], [-hl, hw], [-hl, 0], [0, -hw], [0, hw],
      [bf, -bw], [bf, bw], [bf, 0], [bf, -bw / 2], [bf, bw / 2],
    ];
    if (withPile) pts.push([pilePointOffset(), 0]);
    let walls = 0, zones = 0;
    for (let k = 0; k < pts.length; k++) {
      const [lx, ly] = pts[k];
      const [wx, wy] = toWorld(x, y, a, lx, ly);
      const b = blockedPoint(wx, wy);
      if (b === 2) walls++; else if (b === 1) zones++;
    }
    return { walls, zones, n: walls + zones };
  }
  // Lamp posts: the blade slips past them, but the truck body bumps into them like a
  // round post. Returns how far the post sits inside the body, measured sideways, so
  // the truck can ease off it sideways and carry on.
  const POLE_R = 0.4;
  function polePen(x, y, a) {
    const hl = C.truck.length / 2 + POLE_R, hw = C.truck.width / 2 + POLE_R;
    const c = Math.cos(a), s = Math.sin(a);
    let pen = 0;
    for (const o of S.L.obstacles) {
      if (o.type !== 'pole') continue;
      const dx = o.x + 0.5 - x, dy = o.y + 0.5 - y;
      const lx = dx * c + dy * s, ly = -dx * s + dy * c;
      if (Math.abs(lx) < hl && Math.abs(ly) < hw) pen += hw - Math.abs(ly);
    }
    return pen;
  }
  function pilePointOffset() { return C.truck.bladeOffset + 0.6; }

  // Try to move to a new pose. Returns 'full', 'turn', 'slide' or 'none'.
  function tryMove(nx, ny, na) {
    const t = S.truck, withPile = S.stage === 'clear' && !t.reversing && t.blade > 0.05;
    const before = collisionCount(t.x, t.y, t.a, withPile);
    const pen0 = polePen(t.x, t.y, t.a);
    const ci = tileAt(t.x, t.y);
    const trapped = ci >= 0 && fullZoneTile(ci); // the zone filled up with the truck in it
    const ok = (x, y, a) => {
      const pen = polePen(x, y, a);
      if (pen > 1e-6 && pen >= pen0 - 1e-6) return false; // never further onto a post
      const c = collisionCount(x, y, a, withPile);
      if (c.n === 0 || c.n < before.n) return true;
      // inside a full zone the truck may drive and turn freely to get out, but never through real walls
      if (trapped) return c.walls <= before.walls;
      return before.zones > 0 && c.walls <= before.walls && c.zones <= before.zones;
    };
    if (ok(nx, ny, na)) { t.x = nx; t.y = ny; t.a = na; return 'full'; }
    if (na !== t.a && ok(t.x, t.y, na)) { t.a = na; return 'turn'; }
    if (ok(nx, ny, t.a)) { t.x = nx; t.y = ny; return 'slide'; }
    // glancing off a lamp post or a car corner: ease sideways around it, a bit at a time
    const step = Math.hypot(nx - t.x, ny - t.y);
    if (step > 1e-4) {
      const px = -Math.sin(t.a), py = Math.cos(t.a);
      for (const k of [0.7, -0.7, 1.4, -1.4]) {
        const sx = nx + px * step * k, sy = ny + py * step * k;
        if (ok(sx, sy, t.a)) { t.x = sx; t.y = sy; return 'slide'; }
      }
      // a post is in the way: step sideways, toward whichever side gets clear of it sooner
      if (polePen(nx, ny, t.a) > 0) {
        const k = polePen(nx + px * step, ny + py * step, t.a) <= polePen(nx - px * step, ny - py * step, t.a) ? 1 : -1;
        for (const kk of [k, -k]) {
          const sx = t.x + px * step * kk, sy = t.y + py * step * kk;
          if (ok(sx, sy, t.a)) { t.x = sx; t.y = sy; return 'slide'; }
        }
      }
    }
    return 'none';
  }

  function speedFactor(load) {
    if (load >= 1) return 0;
    return Math.max(0, 1 - C.truck.loadCurve * load * load);
  }

  const fx = (k) => S.effects[k] > 0;
  function pushLimit() { return S.stats.pushLimit * (fx('turboPush') ? C.powerUps.turboPush.pushMultiplier : 1); }
  function bladeWidthNow() { return S.stats.bladeWidth + (fx('plowWings') ? C.powerUps.plowWings.extraWidth : 0); }

  function updateLoad() {
    const t = S.truck;
    t.load = t.bladeW / pushLimit();
  }

  // ---------- snow movement ----------
  function markDirty(i) {
    if (i < 0 || S.dirty[i]) return;
    S.dirty[i] = 1; S.dirtyList.push(i);
  }
  function markAllDirty() { for (let i = 0; i < S.grid.length; i++) markDirty(i); }
  function setDepth(i, d) {
    S.grid[i] = d;
    markDirty(i);
    if (i >= S.W) markDirty(i - S.W); // the tile above draws a shadow that depends on this one
  }

  function bladeCenter() {
    const t = S.truck;
    return toWorld(t.x, t.y, t.a, C.truck.bladeOffset, 0);
  }

  function walkAt(x, y) {
    const k = Math.floor(x) + ',' + Math.floor(y);
    return S.walks.index.has(k) ? S.walks.index.get(k) : -1;
  }

  // Put snow on the ground at a point: into a zone, a tile, a sidewalk, or back on the blade.
  // Wet snow is heavier. Each lot tile remembers whether it is wet; the blade and piles
  // carry both an amount of snow (for counting) and a weight (for the load).
  function weightOf(i) { return S.wet[i] ? C.snowTypes.wet : S.factor; }
  function addBlade(amt, w) { S.truck.blade += amt; S.truck.bladeW += w; }
  // take an amount off the blade; its weight goes with it in proportion
  function takeBlade(amt) {
    const t = S.truck;
    const w = t.blade > 1e-9 ? t.bladeW * (amt / t.blade) : 0;
    t.blade -= amt; t.bladeW -= w;
    if (t.blade < 1e-9) { t.blade = 0; t.bladeW = 0; }
    return w;
  }

  // Put snow on the ground at a point: into a zone, a tile, a sidewalk, or back on the blade.
  // wpu is the weight per unit of this snow, used if it goes back on the blade.
  function depositAt(x, y, amt, wpu) {
    const i = tileAt(x, y);
    if (i < 0) {
      // over the curb: plowed snow lands on the sidewalk and the helpers have to clear it again
      const w = walkAt(x, y);
      if (w >= 0 && !S.walks.tiles[w].cross) { S.walks.depth[w] += amt; return; }
      addBlade(amt, amt * wpu);
      return;
    }
    if (S.solid[i] || S.sheltered[i]) { addBlade(amt, amt * wpu); return; }
    const zi = S.zoneOf[i];
    if (zi >= 0) {
      const z = S.zones[zi];
      const take = Math.min(amt, Math.max(0, z.cap - z.fill));
      addToZone(z, take);
      if (amt - take > 1e-9) addBlade(amt - take, (amt - take) * wpu);
      return;
    }
    setDepth(i, S.grid[i] + amt);
  }

  function addToZone(z, amt) {
    if (amt <= 0) return;
    z.fill += amt;
    if (z.fill >= z.cap - 1e-6) {
      z.fill = Math.min(z.fill, z.cap);
      if (!z.full) { z.full = true; z.flash = 1; }
    }
  }

  // Scoop every tile under the blade's front edge.
  function collect() {
    const t = S.truck, bw = bladeWidthNow(), T = C.truck;
    const seen = new Set();
    let sum = 0, sumW = 0;
    for (let along = T.bladeOffset + 0.1; along <= T.bladeOffset + 0.56; along += 0.15) {
      for (let lat = -bw / 2 + 0.08; lat <= bw / 2 - 0.08 + 1e-6; lat += 0.3) {
        const [wx, wy] = toWorld(t.x, t.y, t.a, along, lat);
        const i = tileAt(wx, wy);
        if (i < 0 || seen.has(i)) continue;
        seen.add(i);
        // only tiles whose centre is under the blade, so a 5-tile blade takes 5 rows however it lines up
        const ox = (i % S.W) + 0.5 - t.x, oy = Math.floor(i / S.W) + 0.5 - t.y;
        const latC = -Math.sin(t.a) * ox + Math.cos(t.a) * oy;
        if (latC < -bw / 2 - 1e-6 || latC >= bw / 2 - 1e-6) continue; // half-open, so exactly bw rows
        const d = S.grid[i];
        if (d > 0) { sum += d; sumW += d * weightOf(i); setDepth(i, 0); }
        if (S.buried.has(i)) reveal(i);
      }
    }
    t.scraping = sum > 0 ? 6 : Math.max(0, t.scraping - 1);
    if (sum <= 0) return;
    const spill = fx('plowWings') ? 0 : sum * S.stats.spill;
    const wpu = sumW / sum;
    addBlade(sum - spill, (sum - spill) * wpu);
    if (spill > 0) {
      for (const side of [-1, 1]) {
        const [wx, wy] = toWorld(t.x, t.y, t.a, T.bladeOffset + 0.1, side * (bw / 2 + T.spillReach));
        depositAt(wx, wy, spill / 2, wpu);
      }
      if (Math.random() < 0.5) {
        const side = Math.random() < 0.5 ? -1 : 1;
        const [wx, wy] = toWorld(t.x, t.y, t.a, T.bladeOffset + 0.2, side * bw / 2);
        puff(wx, wy, 'snow');
      }
    }
  }

  function pileRadius(amt) { return 0.55 + Math.sqrt(Math.max(0, amt)) * 0.2; }

  function makePile(x, y, amt, w) {
    const p = { x, y, amt, w, r: pileRadius(amt), seed: S.pileSeed++ };
    S.piles.push(p);
    mergePiles();
  }

  function mergePiles() {
    const P = S.piles;
    for (let i = 0; i < P.length; i++) {
      for (let j = i + 1; j < P.length; j++) {
        const a = P[i], b = P[j];
        if (Math.hypot(a.x - b.x, a.y - b.y) < (a.r + b.r) * 0.55) {
          const tot = a.amt + b.amt;
          a.x = (a.x * a.amt + b.x * b.amt) / tot;
          a.y = (a.y * a.amt + b.y * b.amt) / tot;
          a.amt = tot; a.w += b.w; a.r = pileRadius(tot);
          P.splice(j, 1); j = i; // start over for this pile
        }
      }
    }
  }

  // Backing up leaves the pile where it is.
  function dropBladePile() {
    const t = S.truck;
    if (t.blade <= 1e-6) return;
    // Drop it in front of the blade, but never inside a full zone or a wall where nobody
    // could reach it again: step back toward the truck until the spot is free.
    let x, y;
    for (const off of [C.truck.bladeOffset + 0.7, C.truck.bladeOffset + 0.2, C.truck.bladeOffset - 0.4, 0.4, -0.6, -1.6, -2.6]) {
      [x, y] = toWorld(t.x, t.y, t.a, off, 0);
      x = clamp(x, 0.3, S.W - 0.3); y = clamp(y, 0.3, S.H - 0.3);
      const i = tileAt(x, y);
      const [ax, ay] = toWorld(t.x, t.y, t.a, off + 1, 0);
      const ahead = tileAt(clamp(ax, 0.3, S.W - 0.3), clamp(ay, 0.3, S.H - 0.3));
      if (i >= 0 && !S.solid[i] && !S.sheltered[i] && !fullZoneTile(i) && !(ahead >= 0 && fullZoneTile(ahead))) break;
    }
    const amt = t.blade, w = t.bladeW;
    t.blade = 0; t.bladeW = 0;
    const i = tileAt(x, y);
    if (i >= 0 && S.zoneOf[i] >= 0) {
      const z = S.zones[S.zoneOf[i]];
      const take = Math.min(amt, Math.max(0, z.cap - z.fill));
      addToZone(z, take);
      if (amt - take > 1e-6) makePile(x, y, amt - take, w * (amt - take) / amt);
    } else {
      makePile(x, y, amt, w);
    }
    updateLoad();
  }

  function pileSpotOk(x, y, r) {
    const m = Math.min(r * 0.5, 1);
    if (x < m || y < m || x > S.W - m || y > S.H - m) return false;
    const i = tileAt(x, y);
    return i >= 0 && !S.solid[i] && !S.sheltered[i] && !fullZoneTile(i);
  }

  // Blade meets piles left on the ground. Returns false if a pile blocks the truck.
  function handlePiles() {
    const t = S.truck, lim = pushLimit(), bw = bladeWidthNow();
    const { hx, hy, px, py } = heading(t.a);
    const [bx, by] = bladeCenter();
    for (let k = S.piles.length - 1; k >= 0; k--) {
      const p = S.piles[k];
      const rx = p.x - bx, ry = p.y - by;
      const along = rx * hx + ry * hy, lat = rx * px + ry * py;
      if (along < -0.3 || along > 0.45 + p.r * 0.8 || Math.abs(lat) > bw / 2 + p.r * 0.4) continue;

      if (t.bladeW + p.w <= lim) {
        addBlade(p.amt, p.w); S.piles.splice(k, 1);
        updateLoad();
        continue;
      }
      // Too heavy: take a bite worth 70% of the push limit, the rest stays.
      const biteW = C.truck.biteFraction * lim - t.bladeW;
      if (biteW < lim * 0.05) return false;
      const frac = Math.min(1, biteW / p.w);
      const bite = p.amt * frac, rest = p.amt - bite;
      const rr = pileRadius(rest);
      const first = lat >= 0 ? 1 : -1;
      let placed = false;
      for (const side of [first, -first]) {
        const off = side * (bw / 2 + rr + 0.25);
        const nx = bx + hx * Math.max(along, 0.3) + px * off;
        const ny = by + hy * Math.max(along, 0.3) + py * off;
        if (pileSpotOk(nx, ny, rr)) { p.x = nx; p.y = ny; placed = true; break; }
      }
      if (!placed) return false;
      addBlade(bite, p.w * frac);
      p.amt = rest; p.w *= 1 - frac; p.r = rr;
      updateLoad();
      puff(p.x, p.y, 'snow'); puff(p.x, p.y, 'snow');
    }
    return true;
  }

  // Snow pushed into a zone comes off the blade straight away.
  function zoneTransfer() {
    const t = S.truck;
    if (t.blade > 1e-6) {
      const [x, y] = toWorld(t.x, t.y, t.a, pilePointOffset(), 0);
      const i = tileAt(x, y);
      if (i >= 0 && S.zoneOf[i] >= 0) {
        const z = S.zones[S.zoneOf[i]];
        const take = Math.min(t.blade, Math.max(0, z.cap - z.fill));
        if (take > 0) {
          if (take > 2 && S.tick - (z.lastPlop || -999) > 30) { Sound.plop(); z.lastPlop = S.tick; }
          addToZone(z, take);
          takeBlade(take);
          if (S.tip === 'zones') S.tip = null;
          updateLoad();
        }
      }
    }
    // piles that ended up inside a zone go into it as well
    for (let k = S.piles.length - 1; k >= 0; k--) {
      const p = S.piles[k], i = tileAt(p.x, p.y);
      if (i < 0 || S.zoneOf[i] < 0) continue;
      const z = S.zones[S.zoneOf[i]];
      const take = Math.min(p.amt, Math.max(0, z.cap - z.fill));
      if (take > 0) {
        addToZone(z, take);
        p.w *= (p.amt - take) / p.amt;
        p.amt -= take;
        if (p.amt < 1e-6) { S.piles.splice(k, 1); continue; }
        p.r = pileRadius(p.amt);
      }
      // what didn't fit spills out of the full zone onto the lot, toward the truck,
      // so it can still be pushed to another zone
      if (z.full) movePileOut(p);
    }
  }

  function movePileOut(p) {
    const t = S.truck;
    let best = null, bd = Infinity;
    for (let y = 0; y < S.H; y++)
      for (let x = 0; x < S.W; x++) {
        const i = y * S.W + x;
        if (S.solid[i] || S.zoneOf[i] >= 0 || S.sheltered[i]) continue;
        // nearest free lot tile, preferring the truck's side of the zone
        const d = Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) + 0.15 * Math.hypot(x + 0.5 - t.x, y + 0.5 - t.y);
        if (d < bd) { bd = d; best = [x + 0.5, y + 0.5]; }
      }
    if (!best) return;
    p.x = best[0]; p.y = best[1];
    puff(p.x, p.y, 'snow');
  }

  // ---------- falling snow ----------
  // Big jobs: snow keeps falling for a while, a little at a time on random tiles,
  // so cleared ground slowly turns white again. It is counted, so no snow is lost.
  const FLAKE = 0.04;
  function snowFall() {
    const sf = S.snowfall, w = S.walks;
    S.fallAcc += sf.rate * S.lotTiles * DT / FLAKE;
    S.walkAcc += sf.rate * w.count * DT / FLAKE;
    while (S.fallAcc >= 1) {
      S.fallAcc -= 1;
      const i = S.lotIdx[(Math.random() * S.lotIdx.length) | 0];
      setDepth(i, S.grid[i] + FLAKE);
      S.fallen += FLAKE;
    }
    while (S.walkAcc >= 1) {
      S.walkAcc -= 1;
      const j = (Math.random() * w.N) | 0;
      if (w.tiles[j].cross) continue;
      w.depth[j] += FLAKE;
      S.fallen += FLAKE;
    }
  }
  const snowing = () => S && S.snowfall && S.stage === 'clear' && S.time < S.snowfall.seconds;

  // ---------- salt ----------
  // The spreader behind the truck salts every unsalted lot tile it passes over.
  function spreadSalt(moved) {
    const blast = fx('saltBlast');
    const t = S.truck, T = C.truck, sw = S.stats.spreadWidth * (blast ? C.powerUps.saltBlast.widthMultiplier : 1);
    t.salting = Math.max(0, t.salting - 1);
    if ((t.hopper <= 0 && !blast) || Math.abs(moved) < 1e-4) return;
    let used = 0;
    for (let along = -T.length / 2 - 0.2; along >= -T.length / 2 - 1.0; along -= 0.25) {
      for (let lat = -sw / 2 + 0.1; lat <= sw / 2 - 0.1 + 1e-6; lat += 0.3) {
        if (t.hopper <= 0 && !blast) break;
        const [wx, wy] = toWorld(t.x, t.y, t.a, along, lat);
        const i = tileAt(wx, wy);
        if (i < 0 || S.salted[i] || S.solid[i] || S.zoneOf[i] >= 0) continue;
        S.salted[i] = 1; markDirty(i);
        if (!blast) t.hopper -= 1;
        used++;
      }
    }
    if (used > 0) t.salting = 8;
    if (S.tick % 2 === 0) {
      const [sx, sy] = toWorld(t.x, t.y, t.a, -T.length / 2 - 0.3, (Math.random() - 0.5) * sw);
      puff(sx, sy, 'salt');
    }
  }

  // An empty hopper refills in 2 seconds at the salt shed.
  function refillSalt() {
    const t = S.truck;
    const near = Math.hypot(t.x - S.pad.x, t.y - S.pad.y) < C.salt.padRadius;
    if (near && t.hopper < S.stats.hopper) {
      t.refill += DT;
      if (t.refill >= C.salt.refillTime) { t.hopper = S.stats.hopper; t.refill = 0; Sound.ding(); }
    } else {
      t.refill = 0;
    }
  }

  // ---------- helpers on the sidewalk ----------
  function needWork(i) {
    const w = S.walks;
    if (w.tiles[i].cross) return false;
    return S.stage === 'clear' ? w.depth[i] > 0.02 : S.stage === 'salt' ? !w.salted[i] : false;
  }
  function sectionHasWork(s) {
    if (s < 0) return false;
    for (const i of S.walks.sections[s].tiles) if (needWork(i)) return true;
    return false;
  }
  function loopDelta(from, to) {
    const N = S.walks.N;
    let d = (to - from) % N;
    if (d > N / 2) d -= N;
    if (d < -N / 2) d += N;
    return d;
  }
  function pickSection(h) {
    const secs = S.walks.sections;
    if (S.flag >= 0 && sectionHasWork(S.flag)) return S.flag;
    let best = -1, bestD = Infinity, fallback = -1, fallbackD = Infinity;
    for (let s = 0; s < secs.length; s++) {
      if (!sectionHasWork(s)) continue;
      const d = Math.abs(loopDelta(h.p, secs[s].mid));
      const taken = S.helpers.some((o) => o !== h && o.section === s);
      if (!taken && d < bestD) { best = s; bestD = d; }
      if (d < fallbackD) { fallback = s; fallbackD = d; }
    }
    return best >= 0 ? best : fallback;
  }
  function nearestWorkTile(h) {
    let best = -1, bestD = Infinity;
    for (const i of S.walks.sections[h.section].tiles) {
      if (!needWork(i)) continue;
      const d = Math.abs(loopDelta(h.p, i));
      if (d < bestD) { best = i; bestD = d; }
    }
    return best;
  }

  function updateHelpers() {
    const w = S.walks, boost = S.helperBoost * (fx('hotCocoa') ? C.powerUps.hotCocoa.helperMultiplier : 1);
    if (S.flag >= 0 && !sectionHasWork(S.flag)) S.flag = -1;
    for (const h of S.helpers) {
      h.anim += DT * boost;
      if (h.section < 0 || !sectionHasWork(h.section)) { h.section = pickSection(h); h.tile = -1; }
      if (h.section < 0) { h.state = 'idle'; continue; }
      if (h.tile < 0 || !needWork(h.tile)) h.tile = nearestWorkTile(h);
      if (h.tile < 0) { h.section = -1; continue; }
      const d = loopDelta(h.p, h.tile);
      const sp = C.helpers.walkSpeed * boost * DT;
      if (Math.abs(d) > sp) {
        h.p = (h.p + Math.sign(d) * sp + w.N) % w.N;
        h.state = 'walk'; h.face = Math.sign(d);
        continue;
      }
      h.p = h.tile;
      h.state = 'work';
      const i = h.tile;
      if (S.stage === 'clear') {
        // shovels drop snow on the grass side of the walk
        const take = Math.min(w.depth[i], S.stats.shovelRate * boost * DT);
        w.depth[i] -= take; w.grass[i] += take;
        if (w.depth[i] <= 0.02) { w.grass[i] += w.depth[i]; w.depth[i] = 0; }
        if (S.stats.up.snowTool >= 2) { if (S.tick % 3 === 0) throwSnow(w.tiles[i]); } // snowblowers throw an arc onto the grass
        else if (S.tick % 12 === 0) puff(w.tiles[i].x + 0.5 + w.tiles[i].nx * 0.7, w.tiles[i].y + 0.5 + w.tiles[i].ny * 0.7, 'snow');
      } else {
        w.saltProg[i] += S.stats.saltRate * boost * DT;
        if (w.saltProg[i] >= 1) { w.salted[i] = 1; w.saltProg[i] = 0; }
        if (S.tick % 6 === 0) puff(w.tiles[i].x + 0.5, w.tiles[i].y + 0.5, 'salt');
      }
      if (!needWork(i)) {
        h.tile = -1;
        if (S.flag >= 0 && h.section !== S.flag && h.flagged) { h.section = S.flag; h.flagged = false; }
      }
    }
  }

  function helperPos(h) {
    const w = S.walks, a = Math.floor(h.p) % w.N, b = (a + 1) % w.N, f = h.p - Math.floor(h.p);
    const ta = w.tiles[a], tb = w.tiles[b];
    return [ta.x + 0.5 + (tb.x - ta.x) * f, ta.y + 0.5 + (tb.y - ta.y) * f];
  }

  // Tapping a sidewalk section flags it; the nearest helper goes there next.
  function tapWorld(sx, sy) {
    if (screen !== 'play' || !S || S.stage === 'open') return;
    const wx = (sx - view.ox) / view.ts, wy = (sy - view.oy) / view.ts;
    let wi = walkAt(wx, wy);
    if (wi < 0) {
      // be forgiving: accept a tap up to one tile off the walk
      for (const [dx, dy] of [[0, -0.7], [0, 0.7], [-0.7, 0], [0.7, 0]]) { wi = walkAt(wx + dx, wy + dy); if (wi >= 0) break; }
    }
    if (wi < 0) return;
    const s = S.walks.section[wi];
    if (s < 0 || !sectionHasWork(s)) return;
    S.flag = s;
    let best = null, bestD = Infinity;
    for (const h of S.helpers) { const d = Math.abs(loopDelta(h.p, S.walks.sections[s].mid)); if (d < bestD) { best = h; bestD = d; } }
    if (best) {
      if (best.state === 'work') best.flagged = true; // finish this bit first
      else { best.section = s; best.tile = -1; }
    }
    Sound.ding();
  }

  // ---------- power-ups ----------
  // Buried power-ups pop out when the plow uncovers them. The truck holds two;
  // driving near one on the ground picks it up when a slot is free.
  function reveal(i) {
    const type = S.buried.get(i);
    S.buried.delete(i);
    const x = (i % S.W) + 0.5, y = Math.floor(i / S.W) + 0.5;
    S.items.push({ x, y, type, t: 0 });
    for (let k = 0; k < 6; k++) puff(x, y, 'snow');
    Sound.ding();
  }

  function updateItems() {
    const t = S.truck;
    for (let k = S.items.length - 1; k >= 0; k--) {
      const it = S.items[k];
      it.t += DT;
      if (it.t < 0.5) continue; // let it pop up first
      // picked up by touching it with the truck or its blade
      const [bx, by] = bladeCenter();
      const near = Math.min(Math.hypot(it.x - t.x, it.y - t.y), Math.hypot(it.x - bx, it.y - by)) < C.powerUpRules.pickupRadius;
      const slot = S.held.indexOf(null);
      if (slot < 0) {
        // both slots full: tell the player why it stays on the ground
        if (near && S.time > S.slotsFullUntil + 4) { S.slotsFullUntil = S.time + 3; S.slotsFullItem = it; }
        continue;
      }
      if (near) {
        S.held[slot] = it.type;
        S.items.splice(k, 1);
        Sound.tone([660, 990], 0.07, 0.12, 0.25);
        flyToSlot(it, slot);
        if (!S.puTipShown) { S.puTipShown = true; S.puTipUntil = S.time + 5; }
      }
    }
    for (const k of Object.keys(S.effects)) {
      S.effects[k] -= DT;
      if (S.effects[k] <= 0) {
        delete S.effects[k];
        if (k === 'neighbor') S.helpers = S.helpers.filter((h) => !h.temp);
      }
    }
  }

  // A picked-up power-up flies from the ground into its slot, and the slot pops.
  const flyers = [];
  function flyToSlot(it, slot) {
    const [x, y] = toScreen(it.x, it.y);
    flyers.push({ type: it.type, x0: x, y0: y, slot, t0: performance.now() });
  }
  function drawFlyers() {
    const now = performance.now();
    for (let k = flyers.length - 1; k >= 0; k--) {
      const f = flyers[k], el = $('pu' + f.slot);
      const p = Math.min(1, (now - f.t0) / 550);
      if (p >= 1 || !el) {
        flyers.splice(k, 1);
        if (el) { el.classList.remove('got'); void el.offsetWidth; el.classList.add('got'); }
        continue;
      }
      const r = el.getBoundingClientRect();
      const x1 = r.left + r.width / 2, y1 = r.top + r.height / 2;
      const e = p * p * (3 - 2 * p);
      const x = f.x0 + (x1 - f.x0) * e, y = f.y0 + (y1 - f.y0) * e - Math.sin(p * Math.PI) * 120;
      const size = 34 + Math.sin(p * Math.PI) * 26;
      ctx.save();
      ctx.fillStyle = 'rgba(255,230,90,0.5)'; ctx.beginPath(); ctx.arc(x, y, size * 0.75, 0, TAU); ctx.fill();
      ctx.font = size + 'px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(C.powerUps[f.type].icon, x, y);
      ctx.restore();
    }
  }

  function powerUsable(type) {
    const st = C.powerUps[type].stage;
    return S.stage !== 'open' && (st === 'both' || st === S.stage);
  }

  function usePower(k) {
    if (!S || screen !== 'play') return;
    const type = S.held[k];
    if (!type) return;
    if (!powerUsable(type)) { Sound.tone([180], 0, 0.1, 0.2, 'square'); $('pu' + k).classList.add('nope'); setTimeout(() => $('pu' + k).classList.remove('nope'), 400); return; }
    S.held[k] = null;
    const def = C.powerUps[type];
    Sound.chime();
    if (type === 'snowMelter') { meltAround(def.radius); return; }
    S.effects[type] = def.duration;
    if (type === 'neighbor' && !S.helpers.some((h) => h.temp)) {
      const near = S.walks.index.get(Math.max(-1, Math.round(S.truck.x)) + ',-1');
      S.helpers.push({ p: near !== undefined ? near : 0, section: -1, tile: -1, state: 'idle', face: 1, anim: 0, temp: true, look: { hat: '#ffffff', coat: '#7f8c8d', name: 'Neighbor' } });
    }
  }

  // Snow melter: all snow within reach of the truck melts away.
  function meltAround(r) {
    const t = S.truck;
    for (let y = Math.floor(t.y - r); y <= Math.ceil(t.y + r); y++)
      for (let x = Math.floor(t.x - r); x <= Math.ceil(t.x + r); x++) {
        if (Math.hypot(x + 0.5 - t.x, y + 0.5 - t.y) > r) continue;
        const i = tileAt(x, y);
        if (i >= 0) {
          if (S.grid[i] > 0) { S.melted += S.grid[i]; setDepth(i, 0); }
          if (S.buried.has(i)) reveal(i);
        } else {
          const w = walkAt(x, y);
          if (w >= 0 && S.walks.depth[w] > 0) { S.melted += S.walks.depth[w]; S.walks.depth[w] = 0; }
        }
      }
    for (let k = S.piles.length - 1; k >= 0; k--) {
      const p = S.piles[k];
      if (Math.hypot(p.x - t.x, p.y - t.y) <= r + p.r * 0.5) { S.melted += p.amt; S.piles.splice(k, 1); }
    }
    S.melted += t.blade; t.blade = 0; t.bladeW = 0; updateLoad();
    for (let k = 0; k < 40; k++) {
      const a = Math.random() * TAU, d = Math.random() * r;
      puff(t.x + Math.cos(a) * d, t.y + Math.sin(a) * d, 'smoke');
    }
    measure();
  }

  // One power-up you can use while salting always pops out near the end of the clear stage.
  function spawnLatePower() {
    S.lateSpawned = true;
    const types = C.powerUpRules.lateTypes;
    const type = types[Math.floor(Math.random() * types.length)];
    const t = S.truck;
    for (let tries = 0; tries < 60; tries++) {
      const a = Math.random() * TAU, d = 3 + Math.random() * 4;
      const x = t.x + Math.cos(a) * d, y = t.y + Math.sin(a) * d;
      const i = tileAt(x, y);
      if (i < 0 || S.solid[i] || S.zoneOf[i] >= 0 || S.sheltered[i]) continue;
      S.items.push({ x: Math.floor(x) + 0.5, y: Math.floor(y) + 0.5, type, t: 0 });
      Sound.ding();
      return;
    }
    S.items.push({ x: S.pad.x, y: S.pad.y + 1, type, t: 0 });
  }

  // ---------- particles ----------
  function throwSnow(t) {
    if (S.particles.length > 220) return;
    const sp = 2.2 + Math.random() * 1.2;
    S.particles.push({
      x: t.x + 0.5, y: t.y + 0.5, type: 'throw',
      vx: t.nx * sp + (Math.random() - 0.5) * 0.5, vy: t.ny * sp + (Math.random() - 0.5) * 0.5,
      z: 0.4, vz: 3 + Math.random(), life: 0, max: 2, r: 0.08 + Math.random() * 0.08,
    });
  }
  function puff(x, y, type) {
    if (S.particles.length > 220) return;
    const smoke = type === 'smoke', salt = type === 'salt';
    S.particles.push({
      x, y, type,
      vx: (Math.random() - 0.5) * (smoke ? 0.6 : salt ? 2 : 3),
      vy: (Math.random() - 0.5) * (smoke ? 0.6 : salt ? 2 : 3) - (smoke ? 0.8 : 0),
      life: 0, max: smoke ? 0.9 : salt ? 0.35 : 0.45,
      r: smoke ? 0.25 + Math.random() * 0.15 : salt ? 0.05 + Math.random() * 0.05 : 0.08 + Math.random() * 0.1,
    });
  }

  // ---------- simulation step ----------
  function driveTruck(inp) {
    const t = S.truck, st = S.stats, T = C.truck;
    const plowing = S.stage === 'clear';
    t.stuck = false; t.blocked = false;
    t.throttle = Math.max(inp.mag, inp.back, Math.abs(inp.turn) * 0.5);
    t.reversing = inp.rev;

    let v = 0, dir = 1, tf = 1;
    if (inp.rev) {
      if (plowing && t.blade > 0) dropBladePile();
      v = st.topSpeed * T.reverseSpeed * inp.back; dir = -1;
    } else {
      // a heavy blade slows turning too; a stuck truck can't turn until it backs up
      const sf = plowing ? speedFactor(t.load) : 1;
      tf = sf > 0 ? 0.45 + 0.55 * sf : 0;
      v = st.topSpeed * inp.mag * sf;
      if (inp.mag > 0 && sf <= 0) t.stuck = true;
      if (inp.turn && sf <= 0) t.stuck = true;
    }
    const na = t.a + inp.turn * T.turnRate * DT * tf;

    // on unsalted ice the truck's motion lags behind the stick: it slides a little
    const dvx = Math.cos(na) * v * dir, dvy = Math.sin(na) * v * dir;
    let grip = 1;
    if (S.stage === 'salt') {
      const i = tileAt(t.x, t.y);
      grip = i >= 0 && S.salted[i] ? C.salt.saltGrip : C.salt.iceGrip;
    }
    t.vx += (dvx - t.vx) * grip;
    t.vy += (dvy - t.vy) * grip;

    const prev = { x: t.x, y: t.y, a: t.a };
    let res = 'full';
    if (Math.abs(t.vx) + Math.abs(t.vy) > 1e-5 || na !== t.a) {
      res = tryMove(t.x + t.vx * DT, t.y + t.vy * DT, na);
      if (res === 'none' || res === 'turn') { t.vx = 0; t.vy = 0; }
    }
    if (t.throttle > 0 && (res === 'none' || (plowing && !inp.rev && res !== 'full' && t.blade > 0.05 && v > 0))) t.blocked = true;

    if (plowing && !inp.rev) {
      if (inp.mag > 0 || inp.turn) {
        if (!handlePiles()) { t.x = prev.x; t.y = prev.y; t.a = prev.a; t.vx = t.vy = 0; t.blocked = true; }
        collect();
        updateLoad();
        if (t.load >= 1) t.stuck = true;
      }
      zoneTransfer();
    }
    updateLoad();

    const { hx, hy } = heading(prev.a);
    const moved = (t.x - prev.x) * hx + (t.y - prev.y) * hy;
    t.speed = Math.hypot(t.x - prev.x, t.y - prev.y) / DT;
    t.wheel += moved !== 0 ? moved * 3 : (t.stuck && (inp.mag || inp.turn) ? 0.5 : 0);
    return Math.hypot(t.x - prev.x, t.y - prev.y);
  }

  function step() {
    S.tick++;
    if (S.stage === 'open') { updateOpening(); updateParticles(); return; }

    const t = S.truck;
    S.time += DT;
    if (!fx('slowSunrise')) S.clock += DT; // slow sunrise stops the opening clock
    let inp = readInput();
    // Easy: a stuck truck backs up by itself
    if (difficulty().autoReverse && t.trouble > 0.5 && S.autoRev <= 0) S.autoRev = C.autoReverseTime;
    if (S.autoRev > 0) { S.autoRev -= DT; inp = { mag: 0, rev: true, back: 1, turn: 0 }; }
    const moved = driveTruck(inp);
    updateItems();
    if (snowing()) snowFall();
    if (S.stage === 'salt') { spreadSalt(moved); refillSalt(); }
    updateHelpers();

    // trouble = how long the truck has been stuck or blocked; drives the "Back up!" hint
    if ((t.stuck || t.blocked) && (inp.mag > 0 || inp.turn)) {
      t.trouble += DT;
      S.everStuck = true;
      if (S.tick % 4 === 0) {
        const [wx, wy] = toWorld(t.x, t.y, t.a, -0.9, (Math.random() < 0.5 ? -1 : 1) * 1.2);
        puff(wx, wy, 'snow');
      }
    } else if (inp.rev) {
      t.trouble = 0;
    } else {
      t.trouble = Math.max(0, t.trouble - DT * 0.5);
    }
    if (S.tip === 'load' && S.everStuck && inp.rev) S.tip = null;

    // exhaust when working hard
    if ((t.load > 0.6 || t.stuck) && t.throttle > 0 && S.tick % (t.load > 0.9 ? 5 : 10) === 0) {
      const [ex, ey] = toWorld(t.x, t.y, t.a, -1.5, -0.75);
      puff(ex, ey, 'smoke');
    }

    updateParticles();
    for (const z of S.zones) {
      z.shown += (z.fill - z.shown) * 0.12;
      z.flash = Math.max(0, z.flash - DT);
    }

    if (S.tick % 6 === 0) { measure(); checkStage(); }
  }

  function updateParticles() {
    for (let k = S.particles.length - 1; k >= 0; k--) {
      const p = S.particles[k];
      p.life += DT; p.x += p.vx * DT; p.y += p.vy * DT;
      if (p.type === 'throw') { p.z += p.vz * DT; p.vz -= 12 * DT; if (p.z <= 0) p.life = p.max; }
      if (p.life >= p.max) S.particles.splice(k, 1);
    }
  }

  // Lot: share of lot tiles clear (zones and obstacles don't count, piles do) and salted.
  // Sidewalks: share of sidewalk tiles clear and salted.
  function measure() {
    const covered = new Uint8Array(S.grid.length);
    for (const p of S.piles) {
      const r = p.r * 0.75;
      for (let y = Math.floor(p.y - r); y <= Math.ceil(p.y + r); y++)
        for (let x = Math.floor(p.x - r); x <= Math.ceil(p.x + r); x++) {
          if (x < 0 || y < 0 || x >= S.W || y >= S.H) continue;
          if (Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) <= r) covered[y * S.W + x] = 1;
        }
    }
    let clear = 0, salted = 0;
    for (let i = 0; i < S.grid.length; i++) {
      if (S.solid[i] || S.zoneOf[i] >= 0 || S.sheltered[i]) continue;
      if (S.grid[i] < C.clearDepth && !covered[i]) clear++;
      if (S.salted[i]) salted++;
    }
    S.lot = clear / S.lotTiles;
    S.lotSalt = salted / S.lotTiles;
    let snowy = 0;
    for (const sp of S.spots) {
      sp.snowy = sp.tiles.some((i) => S.grid[i] >= C.clearDepth || covered[i]);
      if (sp.snowy) snowy++;
    }
    S.kcSnowy = snowy;
    const w = S.walks;
    let wc = 0, ws = 0;
    for (let i = 0; i < w.N; i++) {
      if (w.tiles[i].cross) continue;
      if (w.depth[i] < C.clearDepth) wc++;
      if (w.salted[i]) ws++;
    }
    S.walk = wc / w.count;
    S.walkSalt = ws / w.count;
    updateMeters();
  }

  function setMeterMode(mode) {
    const goal = (mode === 'salt' ? C.goals.saltStage : C.goals.clearStage) * 100 + '%';
    $('lotGoal').style.left = goal; $('walkGoal').style.left = goal;
    $('lotFill').classList.toggle('salt', mode === 'salt');
    $('walkFill').classList.toggle('salt', mode === 'salt');
  }
  function updateMeters() {
    const salt = S.stage !== 'clear';
    const lot = Math.floor((salt ? S.lotSalt : S.lot) * 100);
    const walk = Math.floor((salt ? S.walkSalt : S.walk) * 100);
    $('lotPct').textContent = lot + '%'; $('lotFill').style.width = lot + '%';
    $('walkPct').textContent = walk + '%'; $('walkFill').style.width = walk + '%';
  }

  // Stage rules: a stage ends when both the lot and the sidewalks reach the goal.
  // If the truck is done first, the helpers speed up so nobody sits waiting.
  function checkStage() {
    if (S.stage === 'clear') {
      if (!S.lateSpawned && S.lot >= C.powerUpRules.lateAt) spawnLatePower();
      for (const z of S.zones) if (z.full && !z.tipped) { z.tipped = true; S.fullTipUntil = S.time + 4; S.fullZone = z; }
      const lotDone = S.lot >= C.goals.clearStage, walkDone = S.walk >= C.goals.clearStage;
      S.helperBoost = lotDone && !walkDone ? C.helperCatchUp : 1;
      if (lotDone && walkDone && !S.stagePrompted) {
        S.stagePrompted = true;
        Sound.chime();
        const pct = Math.floor(S.lot * 100);
        const spotless = S.lot >= C.goals.threeStarClear;
        $('stageNote').textContent = (spotless && !S.kcSnowy)
          ? '✨ Spotless lot! ' + pct + '%'
          : (spotless ? '✨ Lot ' + pct + '%' : 'Lot ' + pct + '%  ·  ✨ at ' + Math.round(C.goals.threeStarClear * 100) + '%') +
            (S.kcSnowy ? '  ·  🔴 clear the red spots' : '');
        setScreen('stage');
      }
    } else if (S.stage === 'salt') {
      const lotDone = S.lotSalt >= C.goals.saltStage, walkDone = S.walkSalt >= C.goals.saltStage;
      S.helperBoost = lotDone && !walkDone ? C.helperCatchUp : 1;
      if (lotDone && walkDone) startOpening();
    }
  }

  function startSalt() {
    if (S.stage !== 'clear') return;
    dropBladePile();
    measure();
    S.clearAtEnd = S.lot;
    S.kcAtEnd = S.kcSnowy;
    S.stage = 'salt';
    S.helperBoost = 1;
    for (const h of S.helpers) { h.section = -1; h.tile = -1; }
    S.flag = -1;
    S.saltTipUntil = S.time + 5;
    markAllDirty();
    $('btnSalt').classList.add('hidden');
    setMeterMode('salt');
    measure();
    setScreen('play');
  }

  // ---------- store opens ----------
  function startOpening() {
    S.stage = 'open';
    S.finishTime = S.time;
    S.finishClock = S.clock;
    S.effects = {};
    S.openTimer = 0;
    rb.classList.add('hidden');
    Sound.chime();
    markAllDirty();
    // cars pull in through the driveway and park near the store
    const ent = entranceOf(S.L);
    const ex = ent.x + ent.w / 2;
    const stalls = [];
    for (let x = 2; x < S.W - 2; x += 4) {
      let ok = true;
      for (let yy = 1; yy <= 4 && ok; yy++) for (const xx of [x - 1, x]) {
        const i = tileAt(xx, yy);
        if (i < 0 || S.solid[i] || S.zoneOf[i] >= 0) ok = false;
      }
      if (ok && !S.spots.some((sp) => sp.type === 'accessible' && x >= sp.x && x <= sp.x + sp.w)) stalls.push(x);
    }
    stalls.sort((a, b) => Math.abs(a - S.W / 2) - Math.abs(b - S.W / 2));
    const colors = ['#e2453c', '#2f6db5', '#2fa84f', '#8e44ad', '#f1c40f', '#16a085'];
    S.cars = [];
    for (const sx of stalls) {
      if (S.cars.length >= C.opening.cars) break;
      const route = carRoute(ex, sx);
      if (!route) continue; // no way through to this stall
      const k = S.cars.length;
      S.cars.push({
        path: [[ex, S.H + 3], ...route, [sx, 2.2]],
        seg: 0, x: ex, y: S.H + 3, a: -Math.PI / 2,
        delay: k * 0.9, color: colors[k % colors.length], parked: false,
      });
    }
  }

  // A route for an arriving car from the driveway to just below its stall, around parked
  // cars, islands, lawns, buildings and drop zones (cars are 2 wide, so they need a 3x3 gap).
  function carRoute(ex, sx) {
    const W = S.W, H = S.H;
    const freeTile = (x, y) => x < 0 || y < 0 || x >= W || y >= H || (!S.solid[y * W + x] && S.zoneOf[y * W + x] < 0);
    const fits = (x, y) => {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!freeTile(x + dx, y + dy)) return false;
      return true;
    };
    const start = [Math.floor(ex), H - 1];
    const goalY = 5;
    const goal = (x, y) => y === goalY && (x === sx || x === sx - 1);
    const prev = new Int32Array(W * H).fill(-2);
    const q = [start[1] * W + start[0]];
    prev[q[0]] = -1;
    let found = -1;
    for (let h = 0; h < q.length; h++) {
      const i = q[h], x = i % W, y = (i / W) | 0;
      if (goal(x, y)) { found = i; break; }
      for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) {
        const X = x + dx, Y = y + dy, j = Y * W + X;
        if (X < 0 || Y < 0 || X >= W || Y >= H || prev[j] !== -2) continue;
        if (!fits(X, Y) && !goal(X, Y)) continue;
        prev[j] = i; q.push(j);
      }
    }
    if (found < 0) return null;
    const pts = [];
    for (let i = found; i >= 0; i = prev[i]) pts.push([(i % W) + 0.5, ((i / W) | 0) + 0.5]);
    pts.reverse();
    pts[pts.length - 1] = [sx, goalY + 0.5];
    // keep only the corners
    const out = [pts[0]];
    for (let k = 1; k < pts.length - 1; k++) {
      const [ax, ay] = out[out.length - 1], [bx, by] = pts[k], [cx, cy] = pts[k + 1];
      if (Math.sign(bx - ax) !== Math.sign(cx - bx) || Math.sign(by - ay) !== Math.sign(cy - by)) out.push(pts[k]);
    }
    out.push(pts[pts.length - 1]);
    return out;
  }

  function updateOpening() {
    S.openTimer += DT;
    let allParked = true;
    for (const c of S.cars) {
      if (S.openTimer < c.delay) { allParked = false; continue; }
      if (c.parked) continue;
      allParked = false;
      let dist = C.opening.carSpeed * Math.max(1, S.W / 30) * DT; // faster on big lots, so nobody waits long
      while (dist > 0 && c.seg < c.path.length - 1) {
        const [tx, ty] = c.path[c.seg + 1];
        const dx = tx - c.x, dy = ty - c.y, l = Math.hypot(dx, dy);
        if (l < 1e-6) { c.seg++; continue; }
        c.a = Math.atan2(dy, dx);
        if (l <= dist) { c.x = tx; c.y = ty; c.seg++; dist -= l; } else { c.x += dx / l * dist; c.y += dy / l * dist; dist = 0; }
      }
      if (c.seg >= c.path.length - 1) { c.parked = true; c.a = -Math.PI / 2; Sound.honk(); }
    }
    if (allParked) {
      S.openDone = (S.openDone || 0) + DT;
      if (S.openDone >= C.opening.resultsDelay && screen === 'play') showResults();
    }
  }

  function showResults() {
    const L = S.L;
    const prev = progress.levels[L.id];
    // star 2: before the store opens (given on Easy); star 3: 98% clear and no snow on red spots
    const stars = [true, !S.clockOn || S.finishClock <= S.openTime, S.clearAtEnd >= C.goals.threeStarClear && S.kcAtEnd === 0];
    const had = prev ? prev.stars : [false, false, false];
    // first time: full pay plus 20% per bonus star; replay: 25% plus only stars not earned before
    const base = L.pay;
    let pay = prev ? base * C.pay.replayBase : base;
    if (stars[1] && !had[1]) pay += base * C.pay.starBonus;
    if (stars[2] && !had[2]) pay += base * C.pay.starBonus;
    pay = Math.round(pay);
    const best = prev && prev.best ? Math.min(prev.best, S.finishTime) : S.finishTime;
    const newBest = !prev || !prev.best || S.finishTime < prev.best;
    progress.levels[L.id] = { stars: stars.map((s, k) => s || had[k]), best };
    progress.money += pay;
    saveProgress();

    const row = $('resStars');
    row.innerHTML = '';
    const why = ['✔️', '☀️', '✨'];
    stars.forEach((on, k) => {
      const d = document.createElement('div');
      d.className = 'star-slot';
      d.innerHTML = '<div class="s">⭐</div><div class="why">' + why[k] + '</div>';
      row.appendChild(d);
      if (on) setTimeout(() => { d.classList.add('on'); Sound.star(k); }, 400 + k * 450);
    });
    $('resPay').textContent = '';
    setTimeout(() => { $('resPay').textContent = '+ $' + pay; }, 400 + 3 * 450);
    $('resTime').textContent = '⏱ ' + fmtTime(S.finishTime) + (newBest ? '  ·  best!' : '  ·  best ' + fmtTime(best));
    setScreen('results');
  }

  function snowTotals() {
    let ground = 0, walks = 0, grass = 0;
    for (let i = 0; i < S.grid.length; i++) ground += S.grid[i];
    for (let i = 0; i < S.walks.N; i++) { walks += S.walks.depth[i]; grass += S.walks.grass[i]; }
    const piles = S.piles.reduce((a, p) => a + p.amt, 0);
    const zones = S.zones.reduce((a, z) => a + z.fill, 0);
    const blade = S.truck.blade, melted = S.melted;
    const sum = ground + piles + zones + blade + walks + grass + melted;
    // everything must add up to the starting snow plus whatever has fallen since
    return { ground, piles, zones, blade, walks, grass, melted, fallen: S.fallen, sum, diff: sum - S.total0 - S.fallen };
  }

  // ---------- screens ----------
  function setScreen(s) {
    screen = s;
    $('titlePanel').classList.toggle('hidden', s !== 'title');
    $('avatarPanel').classList.toggle('hidden', s !== 'avatar');
    $('jobsPanel').classList.toggle('hidden', s !== 'jobs');
    $('garagePanel').classList.toggle('hidden', s !== 'garage');
    $('namePanel').classList.add('hidden');
    $('jobPanel').classList.toggle('hidden', s !== 'job');
    $('stagePanel').classList.toggle('hidden', s !== 'stage');
    $('pausePanel').classList.toggle('hidden', s !== 'paused');
    $('resultsPanel').classList.toggle('hidden', s !== 'results');
    const inGame = s === 'play' || s === 'stage' || s === 'paused' || s === 'results';
    $('hud').classList.toggle('hidden', !inGame);
    $('sunrise').classList.toggle('hidden', !inGame);
    rb.classList.toggle('hidden', s !== 'play' || (S && S.stage === 'open'));
    $('powerBar').classList.toggle('hidden', s !== 'play' || !S || S.stage === 'open');
    if (s !== 'play') { keys.clear(); reverseHeld = false; rb.classList.remove('held'); stick.id = null; }
  }
  function pause() { if (screen === 'play') setScreen('paused'); }
  function goTitle() { buildSlots(); setScreen('title'); }
  function goJobs() { buildJobs(); setScreen('jobs'); }

  $('btnPause').onclick = pause;
  $('btnResume').onclick = () => setScreen('play');
  $('btnRestart').onclick = () => startLevel(S.idx);
  $('btnMap').onclick = goJobs;
  $('btnKeep').onclick = () => { $('btnSalt').classList.remove('hidden'); setScreen('play'); };
  $('btnStartSalt').onclick = startSalt;
  $('btnSalt').onclick = startSalt;
  $('btnJobBack').onclick = goJobs;
  $('btnJobStart').onclick = () => { Sound.init(); startLevel(jobIdx); };
  $('btnResJobs').onclick = goJobs;
  $('btnResReplay').onclick = () => openJob(S.idx);
  $('btnResGarage').onclick = () => openGarage();
  $('btnPlayers').onclick = goTitle;
  $('btnGarage').onclick = () => openGarage();
  $('btnGarageJobs').onclick = goJobs;
  $('btnAvatarBack').onclick = goTitle;
  $('btnDiff').onclick = cycleDifficulty;
  $('btnDiffPause').onclick = cycleDifficulty;
  $('pu0').onclick = () => usePower(0);
  $('pu1').onclick = () => usePower(1);
  window.addEventListener('resize', () => { if (screen === 'jobs') drawTown(); });

  // Easy / Normal / Hard, saved per player; can change any time, even mid-job.
  function cycleDifficulty() {
    const order = ['easy', 'normal', 'hard'];
    const cur = progress.settings.difficulty || 'normal';
    progress.settings.difficulty = order[(order.indexOf(cur) + 1) % order.length];
    saveProgress();
    showDifficulty();
    if (S) {
      S.stats.pushLimit = truckStats().pushLimit;
      const d = difficulty();
      S.openTime = (S.L.open || 180) * d.timeMultiplier;
      S.clockOn = d.clock;
      updateLoad();
    }
  }
  function showDifficulty() {
    const d = difficulty();
    $('btnDiff').textContent = d.icon + ' ' + d.name;
    $('btnDiffPause').textContent = d.icon + ' ' + d.name;
  }
  $('tabTruck').onclick = () => { garageTab = 'truck'; buildGarage(); };
  $('tabCrew').onclick = () => { garageTab = 'crew'; buildGarage(); };
  const muteBtn = $('btnMute');
  const showMute = () => {
    const icon = Sound.muted ? '&#128263;' : '&#128266;';
    muteBtn.innerHTML = icon; $('btnSound').innerHTML = icon;
  };
  const toggleMute = () => {
    Sound.init(); Sound.setMuted(!Sound.muted);
    progress.settings.muted = Sound.muted; saveProgress(); showMute();
  };
  muteBtn.onclick = toggleMute;
  $('btnSound').onclick = toggleMute;
  showMute();
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

  function starsText(id) {
    const p = progress.levels[id];
    if (!p) return '';
    return p.stars.map((s) => (s ? '⭐' : '☆')).join('');
  }

  // Title: one card per player slot. Holding the bin for 3 seconds erases a slot.
  function buildSlots() {
    const list = $('slotList');
    list.innerHTML = '';
    slots.forEach((sl, i) => {
      const b = document.createElement('button');
      b.className = 'slot' + (sl ? '' : ' empty');
      if (!sl) {
        b.innerHTML = '<div class="ava">＋</div><div class="nm">New player</div>';
        b.onclick = () => { Sound.init(); openAvatarPick(i); };
      } else {
        const stars = Object.values(sl.levels).reduce((a, l) => a + l.stars.filter(Boolean).length, 0);
        b.innerHTML = '<div class="ava">' + AVATARS[sl.avatar][0] + '</div><div class="nm">' + AVATARS[sl.avatar][1] +
          '</div><div class="meta">⭐ ' + stars + ' · 💰 $' + sl.money + '</div>';
        b.onclick = (e) => { if (e.target.closest('.erase')) return; Sound.init(); selectSlot(i); };
        const er = document.createElement('div');
        er.className = 'erase'; er.innerHTML = '<span>🗑️</span>';
        holdToErase(er, i);
        b.appendChild(er);
      }
      list.appendChild(b);
    });
  }

  function holdToErase(el, i) {
    let start = 0, raf = 0;
    const tick = () => {
      const f = (performance.now() - start) / 3000;
      el.style.setProperty('--p', Math.min(100, f * 100) + '%');
      if (f >= 1) { slots[i] = null; saveProgress(); Sound.plop(); buildSlots(); return; }
      raf = requestAnimationFrame(tick);
    };
    const stop = () => { cancelAnimationFrame(raf); el.style.setProperty('--p', '0%'); };
    el.addEventListener('pointerdown', (e) => {
      e.stopPropagation(); e.preventDefault();
      start = performance.now();
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      raf = requestAnimationFrame(tick);
    });
    el.addEventListener('pointerup', stop);
    el.addEventListener('pointercancel', stop);
    el.addEventListener('lostpointercapture', stop);
    el.addEventListener('click', (e) => e.stopPropagation());
  }

  function openAvatarPick(i) {
    const list = $('avatarList');
    list.innerHTML = '';
    const used = slots.filter(Boolean).map((sl) => sl.avatar);
    AVATARS.forEach(([e, name], a) => {
      const b = document.createElement('button');
      b.innerHTML = '<span class="big-e">' + e + '</span>' + name;
      b.disabled = used.includes(a);
      b.onclick = () => { slots[i] = newSlot(a); saveProgress(); selectSlot(i); };
      list.appendChild(b);
    });
    setScreen('avatar');
  }

  function selectSlot(i) {
    slotIdx = i;
    progress = slots[i];
    Sound.setMuted(!!progress.settings.muted);
    showMute();
    goJobs();
  }

  // Town map: all 20 jobs along a winding road, one row per area.
  const AREA_ICONS = ['🏪', '🍽️', '🛍️', '🏫'];
  const AREA_NAMES = ['Corner stores', 'Main Street', 'Shopping center', 'Big jobs'];
  const AREA_TINTS = ['#e4f0e6', '#e8eef7', '#f4ece2', '#efe8f4'];
  function pinPos(n) {
    const row = Math.floor(n / 5), col = n % 5;
    const c = row % 2 === 0 ? col : 4 - col;
    return [22 + c * 16, 86 - row * 24];
  }
  function jobUnlocked(n) { return n === 0 || (LEVELS[n - 1] && !!progress.levels[LEVELS[n - 1].id]); }

  function buildJobs() {
    $('jobsWho').textContent = AVATARS[progress.avatar][0] + ' ' + AVATARS[progress.avatar][1];
    $('money').textContent = '💰 $' + progress.money;
    showDifficulty();
    const pins = $('townPins');
    pins.innerHTML = '';
    const next = nextJobIdx();
    for (let n = 0; n < 20; n++) {
      const L = LEVELS[n];
      const [px, py] = pinPos(n);
      const b = document.createElement('button');
      b.className = 'pin';
      b.style.left = px + '%'; b.style.top = py + '%';
      const rec = L && progress.levels[L.id];
      if (!L) { b.classList.add('soon'); b.innerHTML = '<b>' + (n + 1) + '</b><i>⛄</i>'; b.disabled = true; }
      else if (!jobUnlocked(n)) { b.classList.add('locked'); b.innerHTML = '<b>' + (n + 1) + '</b><i>🔒</i>'; b.disabled = true; }
      else {
        if (n === next && !rec) b.classList.add('next');
        if (rec) b.classList.add('done');
        b.innerHTML = '<b>' + (n + 1) + '</b><i>' + (rec ? rec.stars.map((x) => (x ? '⭐' : '☆')).join('') : '') + '</i>';
        b.onclick = () => { Sound.init(); openJob(n); };
      }
      pins.appendChild(b);
    }
    requestAnimationFrame(drawTown);
  }

  function drawTown() {
    const cv = $('townCanvas');
    const r = cv.getBoundingClientRect();
    if (r.width < 10) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
    const c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = r.width, H = r.height;
    c.fillStyle = '#f4f8fc'; c.fillRect(0, 0, W, H);
    // one band per area, bottom to top
    for (let a = 0; a < 4; a++) {
      const y = H * (1 - (a + 1) * 0.24) - H * 0.01;
      c.fillStyle = AREA_TINTS[a];
      c.fillRect(0, y, W, H * 0.24);
      c.font = 'bold ' + Math.round(H * 0.035) + 'px ui-rounded, "Trebuchet MS", sans-serif';
      c.fillStyle = '#4d6485'; c.textAlign = 'left'; c.textBaseline = 'top';
      c.fillText(AREA_ICONS[a] + ' ' + AREA_NAMES[a], 8, y + 4);
    }
    // snowy trees and little houses for decoration
    for (let k = 0; k < 26; k++) {
      const x = (Math.sin(k * 12.9898) * 43758.5453 % 1 + 1) % 1 * W;
      const y = (Math.sin(k * 78.233) * 12345.678 % 1 + 1) % 1 * H;
      if (k % 3 === 0) {
        c.fillStyle = '#c96f4a'; c.fillRect(x - 7, y - 4, 14, 10);
        c.fillStyle = '#ffffff'; c.beginPath(); c.moveTo(x - 9, y - 3); c.lineTo(x, y - 11); c.lineTo(x + 9, y - 3); c.closePath(); c.fill();
      } else {
        c.fillStyle = '#5c9c6b'; c.beginPath(); c.moveTo(x, y - 12); c.lineTo(x - 7, y + 4); c.lineTo(x + 7, y + 4); c.closePath(); c.fill();
        c.fillStyle = '#ffffff'; c.beginPath(); c.moveTo(x, y - 12); c.lineTo(x - 3, y - 5); c.lineTo(x + 3, y - 5); c.closePath(); c.fill();
      }
    }
    // the road joining every job
    c.lineCap = 'round'; c.lineJoin = 'round';
    for (const [col, wdt] of [['#8a929c', 22], ['#5b636e', 16]]) {
      c.strokeStyle = col; c.lineWidth = wdt;
      c.beginPath();
      for (let n = 0; n < 20; n++) {
        const [px, py] = pinPos(n);
        const x = px / 100 * W, y = py / 100 * H;
        if (n === 0) c.moveTo(x, y); else c.lineTo(x, y);
      }
      c.stroke();
    }
    c.strokeStyle = '#ffd23f'; c.lineWidth = 2; c.setLineDash([8, 8]);
    c.beginPath();
    for (let n = 0; n < 20; n++) {
      const [px, py] = pinPos(n);
      if (n === 0) c.moveTo(px / 100 * W, py / 100 * H); else c.lineTo(px / 100 * W, py / 100 * H);
    }
    c.stroke(); c.setLineDash([]);
  }

  function nextJobIdx() {
    const i = LEVELS.findIndex((L) => !progress.levels[L.id]);
    return i >= 0 ? i : Math.min(jobIdx + 1, LEVELS.length - 1);
  }
  $('btnGarageNext').onclick = () => { const n = nextJobIdx(); if (jobUnlocked(n)) openJob(n); else goJobs(); };

  // ---------- garage ----------
  let garageTab = 'truck';
  const GARAGE = {
    truck: [
      { key: 'engine', name: 'Engine', text: (l) => 'Push ' + l.pushLimit, reach: true },
      { key: 'plow', name: 'Plow', text: (l) => l.name + ' (' + l.width + ')', reach: true },
      { key: 'tires', name: 'Tires', text: (l) => 'Speed ' + l.speed },
      { key: 'saltHopper', name: 'Salt hopper', text: (l) => 'Holds ' + l.tiles },
      { key: 'saltSpreader', name: 'Salt spreader', text: (l) => 'Width ' + l.width },
    ],
    crew: [
      { key: 'crewSize', name: 'Crew', text: (l) => l.helpers + (l.helpers > 1 ? ' helpers' : ' helper') },
      { key: 'snowTool', name: 'Snow tool', text: (l) => l.name },
      { key: 'saltTool', name: 'Salt tool', text: (l) => l.name },
    ],
  };
  // How far the truck can push regular snow 1 deep before it stops.
  function reachTiles(up) {
    const e = C.upgrades.engine[up.engine], p = C.upgrades.plow[up.plow];
    return e.pushLimit / (p.width * (1 - p.spill));
  }
  const MAX_REACH = 100;

  function openGarage() { buildGarage(); setScreen('garage'); }

  function buildGarage() {
    $('garageMoney').textContent = '💰 $' + progress.money;
    $('tabTruck').classList.toggle('on', garageTab === 'truck');
    $('tabCrew').classList.toggle('on', garageTab === 'crew');
    const list = $('garageList');
    list.innerHTML = '';
    if (garageTab === 'crew') list.appendChild(buildCrewRow());
    for (const g of GARAGE[garageTab]) {
      const table = C.upgrades[g.key], lv = progress.upgrades[g.key], max = lv >= table.length - 1;
      const next = max ? lv : lv + 1;
      const row = document.createElement('div');
      row.className = 'gitem'; row.dataset.key = g.key;
      const pic = document.createElement('canvas');
      pic.width = 240; pic.height = 160;
      drawUpgradePic(pic, g.key, next);
      const tx = document.createElement('div');
      tx.className = 'gtext';
      tx.innerHTML = '<div class="gname">' + g.name + '</div>' +
        '<div class="pips">' + '●'.repeat(lv + 1) + '○'.repeat(table.length - lv - 1) + '</div>' +
        '<div class="gchange">' + g.text(table[lv]) + (max ? '' : '  ➜  ' + g.text(table[next])) + '</div>';
      if (g.reach) {
        // the "how far can I push?" bar
        const now = reachTiles(progress.upgrades);
        const after = reachTiles({ ...progress.upgrades, [g.key]: next });
        const r = document.createElement('div');
        r.className = 'reach';
        r.innerHTML = '<div class="bar" style="width:' + Math.min(100, now / MAX_REACH * 100) + '%"></div>' +
          (max ? '' : '<div class="bar next" style="width:' + Math.min(100, after / MAX_REACH * 100) + '%"></div>') +
          '<div class="lbl">🚚 pushes ' + Math.round(now) + (max ? '' : ' ➜ ' + Math.round(after)) + ' tiles</div>';
        tx.appendChild(r);
      }
      const buy = document.createElement('button');
      buy.className = 'buy';
      if (max) { buy.textContent = 'MAX'; buy.classList.add('max'); buy.disabled = true; } else {
        const cost = table[next].cost;
        buy.textContent = '$' + cost;
        buy.disabled = progress.money < cost;
        buy.onclick = () => purchase(g.key);
      }
      row.append(pic, tx, buy);
      list.appendChild(row);
    }
  }

  function buildCrewRow() {
    const row = document.createElement('div');
    row.className = 'crew-row';
    const n = C.upgrades.crewSize[progress.upgrades.crewSize].helpers;
    for (let k = 0; k < n; k++) {
      const b = document.createElement('button');
      const cv = document.createElement('canvas');
      cv.width = 128; cv.height = 128;
      drawHelperPic(cv, k, 'clear');
      const nm = document.createElement('span');
      nm.textContent = (progress.helperNames[k] || '?') + ' ✏️';
      b.append(cv, nm);
      b.onclick = () => openNamePick(k);
      row.appendChild(b);
    }
    return row;
  }

  function purchase(key) {
    const table = C.upgrades[key], lv = progress.upgrades[key];
    if (lv >= table.length - 1) return;
    const cost = table[lv + 1].cost;
    if (progress.money < cost) return;
    progress.money -= cost;
    progress.upgrades[key] = lv + 1;
    let newHelper = -1;
    if (key === 'crewSize') {
      const n = table[lv + 1].helpers;
      while (progress.helperNames.length < n) {
        progress.helperNames.push(C.helpers.names.find((nm) => !progress.helperNames.includes(nm)) || 'Pal');
        newHelper = progress.helperNames.length - 1;
      }
    }
    saveProgress();
    Sound.chime();
    buildGarage();
    const row = document.querySelector('.gitem[data-key="' + key + '"]');
    if (row) row.classList.add('pop');
    if (newHelper >= 0) openNamePick(newHelper);
  }

  // Each helper's name is picked from a list, so a child who can't type can still choose.
  function openNamePick(k) {
    drawHelperPic($('namePic'), k, 'clear');
    const list = $('nameList');
    list.innerHTML = '';
    C.helpers.names.forEach((nm) => {
      const b = document.createElement('button');
      b.textContent = nm;
      b.disabled = progress.helperNames.some((o, j) => j !== k && o === nm);
      b.onclick = () => {
        progress.helperNames[k] = nm; saveProgress(); Sound.ding();
        $('namePanel').classList.add('hidden');
        buildGarage();
      };
      list.appendChild(b);
    });
    $('namePanel').classList.remove('hidden');
  }

  function withCtx(c, fn) { const old = ctx; ctx = c; try { fn(); } finally { ctx = old; } }

  function drawUpgradePic(cv, key, level) {
    const c = cv.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, cv.width, cv.height);
    const up = { ...progress.upgrades, [key]: level };
    withCtx(c, () => {
      if (key === 'crewSize') {
        const n = C.upgrades.crewSize[level].helpers, sc = 52;
        c.setTransform(sc, 0, 0, sc, 0, 0);
        for (let k = 0; k < n; k++) {
          const x = (cv.width / sc) / 2 + (k - (n - 1) / 2) * 1.05;
          drawHelperModel(x - 0.15, cv.height / sc / 2 + 0.2, helperLook(k), { snowTool: up.snowTool, saltTool: up.saltTool, salting: false, anim: 0 });
        }
      } else if (key === 'snowTool' || key === 'saltTool') {
        const sc = 70;
        c.setTransform(sc, 0, 0, sc, cv.width / 2 - 0.3 * sc, cv.height / 2 + 0.15 * sc);
        drawHelperModel(0, 0, helperLook(0), { snowTool: up.snowTool, saltTool: up.saltTool, salting: key === 'saltTool', anim: 0 });
      } else {
        // truck facing up, so the blade runs across the wide picture
        const bw = C.upgrades.plow[up.plow].width;
        const sc = Math.min((cv.width - 16) / (bw + 0.6), (cv.height - 8) / 4.7);
        c.setTransform(sc, 0, 0, sc, cv.width / 2, cv.height / 2 + 0.45 * sc);
        drawTruckModel({
          x: 0, y: 0, a: -Math.PI / 2, up, bladeWidth: bw, blade: 0, load: 0, wheel: 0,
          salting: key === 'saltHopper' || key === 'saltSpreader', hopperFrac: 1,
        });
      }
    });
  }

  function helperLook(k) { return C.helpers.looks[k % C.helpers.looks.length]; }

  function drawHelperPic(cv, k, mode) {
    const c = cv.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, cv.width, cv.height);
    const sc = cv.width / 1.9;
    withCtx(c, () => {
      c.setTransform(sc, 0, 0, sc, cv.width / 2 - 0.25 * sc, cv.height / 2 + 0.15 * sc);
      drawHelperModel(0, 0, helperLook(k), { snowTool: progress.upgrades.snowTool, saltTool: progress.upgrades.saltTool, salting: mode === 'salt', anim: 0 });
    });
  }

  function snowLabel(L) { return L.snow === 'powder' ? '❄ Powder' : L.snow === 'wet' ? '💧 Wet snow' : '❄ Snow'; }

  // Job card: the lot, the drop zones, the snow type and the pay.
  function openJob(idx) {
    jobIdx = idx;
    const L = LEVELS[idx];
    $('jobTitle').textContent = 'Job ' + L.id + ' · ' + L.name;
    drawPreview($('jobPreview'), L, 14);
    const prev = progress.levels[L.id];
    const pay = prev ? Math.round(L.pay * C.pay.replayBase) : L.pay;
    $('jobInfo').innerHTML = '';
    const d = difficulty();
    for (const text of [snowLabel(L), '🎯 ' + L.zones.length, d.clock ? '🏪 ' + fmtTime((L.open || 180) * d.timeMultiplier) : '🏪 ' + d.icon, '💰 $' + pay + (prev ? '+' : '')]) {
      const c = document.createElement('span'); c.className = 'chip'; c.textContent = text;
      $('jobInfo').appendChild(c);
    }
    const sr = $('jobStars');
    sr.innerHTML = '';
    ['✔️', '☀️', '✨'].forEach((w, k) => {
      const d = document.createElement('div');
      d.className = 'star-slot' + (prev && prev.stars[k] ? ' on' : '');
      d.innerHTML = '<div class="s">⭐</div><div class="why">' + w + '</div>';
      sr.appendChild(d);
    });
    setScreen('job');
  }

  function drawPreview(pv, L, s) {
    const pad = 1;
    pv.width = (L.w + pad * 2) * s; pv.height = (L.h + pad * 2) * s;
    const c = pv.getContext('2d');
    c.fillStyle = '#c3c8cf'; c.fillRect(0, 0, pv.width, pv.height);
    const ent = entranceOf(L);
    c.fillStyle = '#454b54'; c.fillRect((ent.x + pad) * s, (L.h + pad) * s, ent.w * s, pad * s);
    const { grid, solid, zoneOf } = buildLevel(L);
    for (let y = 0; y < L.h; y++)
      for (let x = 0; x < L.w; x++) {
        const i = y * L.w + x, d = grid[i];
        c.fillStyle = solid[i] ? '#7d8590' : zoneOf[i] >= 0 ? '#ffd23f' : d >= 2 ? '#ffffff' : d > 0 ? '#dfe8f3' : '#454b54';
        c.fillRect((x + pad) * s, (y + pad) * s, s, s);
      }
    c.strokeStyle = '#e2453c'; c.lineWidth = Math.max(1, s * 0.25);
    for (const k of L.keepClear || []) c.strokeRect((k.x + pad) * s, (k.y + pad) * s, k.w * s, k.h * s);
    // truck marker
    c.fillStyle = '#ff8c1a';
    c.beginPath(); c.arc((L.truck.x + pad) * s, (L.truck.y + pad) * s, s * 1.1, 0, TAU); c.fill();
  }

  // ---------- view / layout ----------
  const view = { dpr: 1, w: 0, h: 0, ts: 24, ox: 0, oy: 0, follow: false };
  const BORDER = { l: 2.5, r: 2.5, t: 5, b: 3 };
  let snowCanvas = document.createElement('canvas');
  let sctx = snowCanvas.getContext('2d');
  let snowPx = 0;

  function layout() {
    view.dpr = Math.min(window.devicePixelRatio || 1, 2);
    view.w = window.innerWidth; view.h = window.innerHeight;
    canvas.width = Math.round(view.w * view.dpr);
    canvas.height = Math.round(view.h * view.dpr);
    if (!S) return;
    const top = C.view.hudHeight;
    const availW = view.w, availH = view.h - top;
    const ts = Math.min(availW / (S.W + BORDER.l + BORDER.r), availH / (S.H + BORDER.t + BORDER.b));
    view.follow = ts < C.view.minTilePx;
    view.ts = view.follow ? C.view.followTilePx : ts;
    // keep the snow layer within what tablets allow for one canvas
    const px = Math.max(4, Math.min(Math.round(view.ts * view.dpr), Math.floor(4096 / S.W), Math.floor(4096 / S.H)));
    if (px !== snowPx || snowCanvas.width !== S.W * px || snowCanvas.height !== S.H * px) {
      snowPx = px;
      snowCanvas.width = S.W * px; snowCanvas.height = S.H * px;
      sctx = snowCanvas.getContext('2d');
      markAllDirty();
    }
    placeCamera();
  }

  function placeCamera() {
    const ts = view.ts, top = C.view.hudHeight, availH = view.h - top;
    if (!view.follow) {
      const ww = (S.W + BORDER.l + BORDER.r) * ts, wh = (S.H + BORDER.t + BORDER.b) * ts;
      view.ox = (view.w - ww) / 2 + BORDER.l * ts;
      view.oy = top + (availH - wh) / 2 + BORDER.t * ts;
    } else {
      // the camera glides after the truck and looks a little ahead of it;
      // when the store opens it moves up to watch the cars arrive
      const halfW = view.w / 2 / ts, halfH = availH / 2 / ts;
      const t = S.truck;
      let tx = t.x + Math.cos(t.a) * 3, ty = t.y + Math.sin(t.a) * 2;
      if (S.stage === 'open') { tx = S.W / 2; ty = 4; }
      tx = clamp(tx, -BORDER.l + halfW, S.W + BORDER.r - halfW);
      ty = clamp(ty, -BORDER.t + halfH, S.H + BORDER.b - halfH);
      if (view.camX === undefined) { view.camX = tx; view.camY = ty; }
      view.camX += (tx - view.camX) * 0.08;
      view.camY += (ty - view.camY) * 0.08;
      view.ox = view.w / 2 - view.camX * ts;
      view.oy = top + availH / 2 - view.camY * ts;
    }
  }
  window.addEventListener('resize', layout);

  // ---------- drawing ----------
  function drawSnowTile(i) {
    const W = S.W, x = i % W, y = (i / W) | 0, p = snowPx, X = x * p, Y = y * p;
    const n = hash(x, y);
    const d = S.grid[i];
    const zone = S.zoneOf[i] >= 0;
    const salted = S.salted[i];
    const saltView = S.stage !== 'clear' && !zone && !S.solid[i];
    sctx.fillStyle = zone ? '#555c66' : saltView && salted ? (n < 0.5 ? '#66758c' : '#6a7a91') : n < 0.5 ? '#41474f' : '#444a53';
    sctx.fillRect(X, Y, p, p);
    // painted stall lines show on clear pavement
    if (!zone && !S.solid[i] && y > 0 && y < S.H - 1 && x % 4 === 0 && (y % 8 !== 0)) {
      sctx.fillStyle = 'rgba(255,255,255,0.35)';
      sctx.fillRect(X, Y, Math.max(1, p * 0.08), p);
    }
    if (d > 0.02) {
      // deeper snow is brighter and casts a bigger shadow
      sctx.globalAlpha = Math.min(1, 0.45 + d * 0.55);
      const wetT = S.wet[i];
      sctx.fillStyle = wetT ? (d > 2.2 ? '#e3eaf3' : d > 1.2 ? '#dae3ee' : '#cfd9e6') : d > 2.2 ? '#ffffff' : d > 1.2 ? '#f9fbff' : '#e3ebf5';
      sctx.fillRect(X, Y, p, p);
      sctx.globalAlpha = 1;
      if (d > 1.2) {
        sctx.fillStyle = 'rgba(255,255,255,0.9)';
        sctx.fillRect(X + p * 0.15, Y + p * 0.12, p * 0.5, p * 0.12);
      }
      const below = y + 1 < S.H ? S.grid[i + W] : 0;
      if (d - below > 0.3) {
        const sh = p * Math.min(0.4, 0.12 + 0.1 * (d - below));
        sctx.fillStyle = 'rgba(140,170,215,0.55)';
        sctx.fillRect(X, Y + p - sh, p, sh);
      }
      if (wetT) { // wet snow: slushy blue dots
        sctx.fillStyle = 'rgba(110,145,190,0.55)';
        sctx.fillRect(X + p * (0.15 + n * 0.5), Y + p * 0.55, p * 0.16, p * 0.1);
        sctx.fillRect(X + p * (0.6 - n * 0.3), Y + p * 0.25, p * 0.1, p * 0.1);
      }
      if (n > 0.72) {
        sctx.fillStyle = 'rgba(170,195,230,0.6)';
        sctx.fillRect(X + p * (0.2 + n * 0.3), Y + p * 0.35, p * 0.12, p * 0.12);
      }
    } else if (saltView && !salted) {
      // icy: a pale sheen with a glint
      sctx.fillStyle = 'rgba(190,225,255,0.3)';
      sctx.fillRect(X, Y, p, p);
      if (n > 0.55) {
        sctx.strokeStyle = 'rgba(255,255,255,0.55)';
        sctx.lineWidth = Math.max(1, p * 0.06);
        sctx.beginPath(); sctx.moveTo(X + p * 0.2, Y + p * 0.75); sctx.lineTo(X + p * 0.6, Y + p * 0.3); sctx.stroke();
      }
    }
    if (saltView && salted) {
      // salt grains
      sctx.fillStyle = 'rgba(235,240,248,0.75)';
      const g = Math.max(1, p * 0.07);
      for (let k = 0; k < 4; k++) sctx.fillRect(X + p * hash(x * 7 + k, y), Y + p * hash(x, y * 5 + k), g, g);
    }
  }

  function flushDirty() {
    const list = S.dirtyList;
    for (let k = 0; k < list.length; k++) { const i = list[k]; S.dirty[i] = 0; drawSnowTile(i); }
    list.length = 0;
  }

  function drawSurroundings() {
    const W = S.W, H = S.H;
    // snowy grass
    ctx.fillStyle = '#d3e3d6';
    roundRect(ctx, -2.3, -4.8, W + 4.6, H + 7.6, 1);
    ctx.fill();
    // driveway from the street
    const ent = entranceOf(S.L);
    ctx.fillStyle = '#41474f';
    ctx.fillRect(ent.x, H, ent.w, 2.8);
    // store along the top
    const sx = W * 0.2, sw = W * 0.6;
    ctx.fillStyle = '#b5523b'; ctx.fillRect(sx, -4.4, sw, 3.1);
    ctx.fillStyle = '#f2f6fb'; ctx.fillRect(sx - 0.2, -4.7, sw + 0.4, 0.5); // snow on the roof
    ctx.fillStyle = '#2f6db5'; roundRect(ctx, sx + sw / 2 - 2.5, -4.25, 5, 1, 0.2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 0.7px ui-rounded, Trebuchet MS, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(S.stage === 'open' ? 'OPEN' : 'STORE', sx + sw / 2, -3.72);
    const lit = S.stage === 'open';
    ctx.fillStyle = lit ? '#fff3a8' : '#9fd7ff';
    for (let wx = sx + 0.8; wx < sx + sw - 1.5; wx += 2.6) {
      if (Math.abs(wx + 0.75 - (sx + sw / 2)) < 2) continue;
      ctx.fillRect(wx, -3.0, 1.5, 1.2);
    }
    ctx.fillStyle = lit ? '#e8c27a' : '#6b3b22'; ctx.fillRect(sx + sw / 2 - 0.7, -3.0, 1.4, 1.7);
    drawShed();
  }

  function drawShed() {
    const sh = S.shed, x = sh.x, w = sh.w;
    ctx.fillStyle = '#8a5a35'; ctx.fillRect(x, -4.0, w, 2.5);
    ctx.fillStyle = '#6b4226';
    for (let k = x + 0.4; k < x + w; k += 0.55) ctx.fillRect(k, -4.0, 0.06, 2.5);
    ctx.fillStyle = '#f2f6fb';
    ctx.beginPath(); ctx.moveTo(x - 0.3, -3.9); ctx.lineTo(x + w / 2, -4.9); ctx.lineTo(x + w + 0.3, -3.9); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#2f6db5'; roundRect(ctx, x + w / 2 - 0.9, -3.75, 1.8, 0.7, 0.15); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 0.5px ui-rounded, Trebuchet MS, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('SALT', x + w / 2, -3.38);
    // a heap of salt by the door
    ctx.fillStyle = '#e9edf3';
    ctx.beginPath(); ctx.ellipse(x + w / 2, -1.75, 0.9, 0.45, 0, Math.PI, 0); ctx.fill();
    if (S.stage === 'salt') {
      // refill spot on the lot
      const now = performance.now() / 1000;
      const empty = S.truck.hopper <= 0;
      ctx.save();
      ctx.lineWidth = 0.14;
      ctx.setLineDash([0.4, 0.3]);
      ctx.lineDashOffset = -now * 0.8;
      ctx.strokeStyle = empty ? '#ffd23f' : 'rgba(170,205,255,0.9)';
      ctx.beginPath(); ctx.arc(S.pad.x, S.pad.y, C.salt.padRadius * 0.75 + (empty ? Math.sin(now * 6) * 0.1 : 0), 0, TAU); ctx.stroke();
      ctx.restore();
    }
  }

  function drawWalks() {
    const w = S.walks, salting = S.stage !== 'clear';
    for (let i = 0; i < w.N; i++) {
      const t = w.tiles[i];
      if (t.cross) {
        ctx.fillStyle = '#41474f'; ctx.fillRect(t.x, t.y, 1, 1);
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        for (let k = 0.1; k < 1; k += 0.33) ctx.fillRect(t.x + 0.12, t.y + k, 0.76, 0.16);
        continue;
      }
      const n = hash(t.x + 50, t.y + 50);
      ctx.fillStyle = salting && w.salted[i] ? '#a9b3c2' : n < 0.5 ? '#c3c8cf' : '#c7ccd3';
      ctx.fillRect(t.x, t.y, 1.02, 1.02);
      const d = w.depth[i];
      if (d > 0.02) {
        ctx.globalAlpha = Math.min(1, 0.5 + d * 0.5);
        ctx.fillStyle = d > 1.2 ? '#ffffff' : '#eef3fa';
        ctx.fillRect(t.x, t.y, 1.02, 1.02);
        ctx.globalAlpha = 1;
      } else if (salting && w.salted[i]) {
        ctx.fillStyle = 'rgba(240,244,250,0.85)';
        for (let k = 0; k < 4; k++) ctx.fillRect(t.x + hash(i, k) * 0.9, t.y + hash(k, i) * 0.9, 0.07, 0.07);
      }
    }
    // outer edge of the walk
    ctx.strokeStyle = 'rgba(80,90,100,0.35)'; ctx.lineWidth = 0.06;
    ctx.strokeRect(-1, -1, S.W + 2, S.H + 2);
    // shoveled snow piled on the grass side
    for (let i = 0; i < w.N; i++) {
      const g = w.grass[i];
      if (g < 0.05) continue;
      const t = w.tiles[i];
      const r = 0.12 + Math.sqrt(g) * 0.24;
      const cx = t.x + 0.5 + t.nx * (0.6 + r * 0.5), cy = t.y + 0.5 + t.ny * (0.6 + r * 0.5);
      ctx.fillStyle = 'rgba(140,170,210,0.5)';
      ctx.beginPath(); ctx.arc(cx + 0.05, cy + 0.1, r, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
    }
    // flagged section
    if (S.flag >= 0) {
      const t = w.tiles[w.sections[S.flag].mid];
      const bob = Math.sin(performance.now() / 200) * 0.08;
      ctx.fillStyle = '#5b6068'; ctx.fillRect(t.x + 0.45, t.y - 0.9 + bob, 0.08, 1.4);
      ctx.fillStyle = '#e2453c';
      ctx.beginPath(); ctx.moveTo(t.x + 0.53, t.y - 0.9 + bob); ctx.lineTo(t.x + 1.25, t.y - 0.62 + bob); ctx.lineTo(t.x + 0.53, t.y - 0.34 + bob); ctx.closePath(); ctx.fill();
    }
  }

  function drawHelpers() {
    for (const h of S.helpers) {
      const [x, y] = helperPos(h);
      drawHelperModel(x, y, h.look, {
        snowTool: S.stats.up.snowTool, saltTool: S.stats.up.saltTool, salting: S.stage === 'salt',
        walking: h.state === 'walk', working: h.state === 'work', anim: h.anim,
      });
      if (S.helperBoost > 1 && h.state !== 'idle') {
        // hurrying: a little "x3" badge
        ctx.fillStyle = '#ffd23f';
        ctx.beginPath(); ctx.arc(x + 0.45, y - 0.75, 0.3, 0, TAU); ctx.fill();
        ctx.fillStyle = '#1e3d6b'; ctx.font = 'bold 0.32px ui-rounded, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('x' + S.helperBoost, x + 0.45, y - 0.73);
      }
    }
  }

  // A helper in a hat and coat. The tool changes with the crew's upgrades:
  // shovel, wide scoop, small and large snowblower; salt bucket or push spreader.
  function drawHelperModel(x, y, look, o) {
    const bob = o.walking ? Math.abs(Math.sin(o.anim * 12)) * 0.12 : o.working ? Math.sin(o.anim * 10) * 0.06 : 0;
    ctx.save();
    ctx.translate(x, y - bob);
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath(); ctx.ellipse(0.05, 0.35 + bob, 0.38, 0.16, 0, 0, TAU); ctx.fill();
    const blower = !o.salting && o.snowTool >= 2;
    const pusher = o.salting && o.saltTool >= 1;
    if (blower || pusher) {
      const shake = o.working ? Math.sin(o.anim * 40) * 0.02 : 0;
      ctx.save();
      ctx.translate(0.42, 0.18 + shake);
      ctx.strokeStyle = '#2b3036'; ctx.lineWidth = 0.05;
      ctx.beginPath(); ctx.moveTo(0.05, -0.12); ctx.lineTo(-0.25, -0.2); ctx.moveTo(0.05, 0.12); ctx.lineTo(-0.25, 0.05); ctx.stroke();
      if (blower) {
        const big = o.snowTool >= 3, w = big ? 0.72 : 0.52, h = big ? 0.6 : 0.44;
        ctx.fillStyle = big ? '#e8941a' : '#e2453c';
        roundRect(ctx, 0, -h / 2, w, h, 0.08); ctx.fill();
        ctx.fillStyle = '#2b3036'; ctx.fillRect(w - 0.08, -h / 2, 0.1, h);
        ctx.fillStyle = '#5b6068'; roundRect(ctx, w * 0.35, -h / 2 - 0.28, 0.14, 0.34, 0.05); ctx.fill();
        ctx.fillStyle = '#1d2026'; ctx.fillRect(0.06, -h / 2 - 0.05, 0.2, 0.06); ctx.fillRect(0.06, h / 2 - 0.01, 0.2, 0.06);
      } else {
        ctx.fillStyle = '#1d2026'; ctx.fillRect(0.08, -0.28, 0.22, 0.07); ctx.fillRect(0.08, 0.21, 0.22, 0.07);
        ctx.fillStyle = '#2fa84f'; roundRect(ctx, 0, -0.22, 0.46, 0.44, 0.12); ctx.fill();
        ctx.fillStyle = '#eef2f7'; roundRect(ctx, 0.07, -0.15, 0.32, 0.3, 0.08); ctx.fill();
      }
      ctx.restore();
    } else {
      ctx.save();
      ctx.rotate(o.working ? Math.sin(o.anim * 10) * 0.5 : 0.3);
      if (!o.salting) {
        ctx.strokeStyle = '#8a5a35'; ctx.lineWidth = 0.08;
        ctx.beginPath(); ctx.moveTo(0.1, 0); ctx.lineTo(0.55, 0.25); ctx.stroke();
        if (o.snowTool >= 1) { ctx.fillStyle = '#4f86c9'; roundRect(ctx, 0.48, 0.0, 0.36, 0.52, 0.06); ctx.fill(); } // wide scoop
        else { ctx.fillStyle = '#9aa1ab'; roundRect(ctx, 0.5, 0.1, 0.3, 0.32, 0.05); ctx.fill(); }
      } else {
        ctx.fillStyle = '#e8941a'; roundRect(ctx, 0.25, 0.0, 0.3, 0.32, 0.06); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.fillRect(0.28, 0.02, 0.24, 0.07);
      }
      ctx.restore();
    }
    // body (coat), head, hat with a pom-pom
    ctx.fillStyle = look.coat;
    ctx.beginPath(); ctx.ellipse(0, 0.12, 0.3, 0.33, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#f1c7a0';
    ctx.beginPath(); ctx.arc(0, -0.32, 0.2, 0, TAU); ctx.fill();
    ctx.fillStyle = look.hat;
    ctx.beginPath(); ctx.arc(0, -0.38, 0.2, Math.PI, 0); ctx.fill();
    ctx.fillRect(-0.21, -0.4, 0.42, 0.07);
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(0, -0.6, 0.07, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function drawZones() {
    const now = performance.now() / 1000;
    S.zones.forEach((z) => {
      const frac = z.cap > 0 ? z.shown / z.cap : 1;
      ctx.save();
      if (z.full) {
        ctx.fillStyle = 'rgba(175,195,220,0.85)';
        ctx.fillRect(z.x, z.y, z.w, z.h);
      } else {
        ctx.fillStyle = 'rgba(255,210,63,0.12)';
        ctx.fillRect(z.x, z.y, z.w, z.h);
      }
      // striped outline
      ctx.lineWidth = 0.22;
      ctx.setLineDash([0.45, 0.45]);
      ctx.strokeStyle = z.full ? '#7d8ea6' : '#ffd23f';
      ctx.strokeRect(z.x + 0.11, z.y + 0.11, z.w - 0.22, z.h - 0.22);
      ctx.lineDashOffset = 0.45;
      ctx.strokeStyle = z.full ? '#56657a' : '#222';
      ctx.strokeRect(z.x + 0.11, z.y + 0.11, z.w - 0.22, z.h - 0.22);
      ctx.restore();

      const cx = z.x + z.w / 2, cy = z.y + z.h / 2;
      const maxR = Math.min(z.w, z.h) * 0.46;
      if (frac > 0.01) {
        drawMound(cx, cy + 0.1, maxR * (0.3 + 0.7 * Math.sqrt(frac)), 17 + z.x * 3 + z.y);
      } else if (S.stage === 'clear') {
        // empty: snow-pile icon with a bouncing arrow
        const b = Math.sin(now * 4) * 0.2;
        ctx.globalAlpha = 0.85;
        drawMound(cx, cy + 0.6, 0.8, 3);
        ctx.fillStyle = '#ffd23f';
        ctx.beginPath();
        ctx.moveTo(cx, cy - 0.1 + b); ctx.lineTo(cx - 0.6, cy - 0.8 + b); ctx.lineTo(cx - 0.22, cy - 0.8 + b);
        ctx.lineTo(cx - 0.22, cy - 1.5 + b); ctx.lineTo(cx + 0.22, cy - 1.5 + b); ctx.lineTo(cx + 0.22, cy - 0.8 + b);
        ctx.lineTo(cx + 0.6, cy - 0.8 + b); ctx.closePath(); ctx.fill();
        ctx.globalAlpha = 1;
      }
      if (S.stage !== 'clear') return;
      // fill meter
      const mw = z.w - 0.6, mx = z.x + 0.3, my = z.y + z.h - 0.75;
      ctx.fillStyle = 'rgba(15,29,51,0.75)'; roundRect(ctx, mx, my, mw, 0.42, 0.21); ctx.fill();
      ctx.fillStyle = z.full ? '#ff6b5a' : frac > 0.75 ? '#ffcc00' : '#45c95d';
      if (frac > 0) { roundRect(ctx, mx + 0.06, my + 0.06, (mw - 0.12) * Math.min(1, frac), 0.3, 0.15); ctx.fill(); }
      if (z.full) {
        const s = 1 + z.flash * 0.6;
        ctx.save(); ctx.translate(cx, z.y + 0.9); ctx.scale(s, s);
        ctx.fillStyle = '#e2453c'; ctx.beginPath(); ctx.arc(0, 0, 0.55, 0, TAU); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.fillRect(-0.32, -0.1, 0.64, 0.2);
        ctx.restore();
      }
    });
  }

  function drawMound(x, y, r, seed) {
    ctx.fillStyle = 'rgba(120,150,195,0.55)';
    ctx.beginPath(); ctx.ellipse(x + r * 0.08, y + r * 0.25, r * 1.05, r * 0.85, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    for (let k = 0; k < 5; k++) {
      const ang = hash(seed, k) * TAU, d = r * 0.55, rr = r * (0.4 + hash(k, seed) * 0.25);
      ctx.beginPath(); ctx.arc(x + Math.cos(ang) * d, y + Math.sin(ang) * d * 0.8, rr, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = 'rgba(180,205,235,0.7)';
    ctx.beginPath(); ctx.arc(x + r * 0.25, y + r * 0.35, r * 0.45, 0, Math.PI); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.35, r * 0.25, 0, TAU); ctx.fill();
  }

  function drawPolesOnTop() {
    for (const o of S.L.obstacles || []) {
      if (o.type !== 'pole') continue;
      const x = o.x + 0.5, y = o.y + 0.5;
      ctx.fillStyle = '#9aa1ab'; ctx.beginPath(); ctx.arc(x, y, 0.42, 0, TAU); ctx.fill();
      ctx.fillStyle = '#e2453c'; ctx.beginPath(); ctx.arc(x, y, 0.28, 0, TAU); ctx.fill();
      ctx.fillStyle = '#2b3036'; ctx.beginPath(); ctx.arc(x, y, 0.14, 0, TAU); ctx.fill();
    }
  }

  // A snowy lawn that cuts into the lot: curb, grass under snow, and a grid of trees.
  function drawLawn(o) {
    ctx.fillStyle = '#8a929c'; ctx.fillRect(o.x, o.y, o.w, o.h);
    ctx.fillStyle = '#d3e6d6'; ctx.fillRect(o.x + 0.2, o.y + 0.2, o.w - 0.4, o.h - 0.4);
    // little drifts on the grass
    ctx.fillStyle = '#eef6f0';
    for (let y = o.y + 1; y < o.y + o.h - 0.5; y += 2.5)
      for (let x = o.x + 1 + ((y | 0) % 2); x < o.x + o.w - 0.5; x += 3.5) {
        ctx.beginPath(); ctx.ellipse(x, y, 0.8, 0.35, 0, 0, TAU); ctx.fill();
      }
    const step = 4;
    for (let ty = o.y + 2; ty < o.y + o.h - 1; ty += step)
      for (let tx = o.x + 2 + (Math.round((ty - o.y) / step) % 2) * 2; tx < o.x + o.w - 1; tx += step) {
        ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.beginPath(); ctx.arc(tx + 0.15, ty + 0.2, 0.9, 0, TAU); ctx.fill();
        ctx.fillStyle = '#3f7f50'; ctx.beginPath(); ctx.arc(tx, ty, 0.9, 0, TAU); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(tx - 0.2, ty - 0.2, 0.5, 0, TAU); ctx.fill();
      }
  }

  // A building seen from above: a flat roof with snow on it, vents, and a coloured trim.
  function drawBuilding(o) {
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(o.x + 0.25, o.y + 0.3, o.w, o.h);
    ctx.fillStyle = o.color || '#b0453a'; ctx.fillRect(o.x, o.y, o.w, o.h);
    ctx.fillStyle = '#e9eef5'; ctx.fillRect(o.x + 0.45, o.y + 0.45, o.w - 0.9, o.h - 0.9);
    ctx.fillStyle = 'rgba(150,170,200,0.35)';
    for (let y = o.y + 1.5; y < o.y + o.h - 1; y += 3) ctx.fillRect(o.x + 0.45, y, o.w - 0.9, 0.12);
    for (let vy = o.y + 2; vy < o.y + o.h - 1.5; vy += 5)
      for (let vx = o.x + 2.5; vx < o.x + o.w - 2; vx += 6) {
        ctx.fillStyle = '#9aa4b2'; ctx.fillRect(vx - 0.7, vy - 0.5, 1.4, 1.0);
        ctx.fillStyle = '#6b7684'; ctx.beginPath(); ctx.arc(vx, vy, 0.3, 0, TAU); ctx.fill();
      }
  }

  function drawObstacles() {
    for (const o of S.L.obstacles || []) {
      if (o.type === 'pole') {
        const x = o.x + 0.5, y = o.y + 0.5;
        ctx.fillStyle = '#9aa1ab'; ctx.beginPath(); ctx.arc(x, y, 0.48, 0, TAU); ctx.fill();
        ctx.fillStyle = '#e2453c'; ctx.beginPath(); ctx.arc(x, y, 0.3, 0, TAU); ctx.fill();
        ctx.fillStyle = '#2b3036'; ctx.beginPath(); ctx.arc(x, y, 0.16, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(255,240,170,0.35)'; ctx.beginPath(); ctx.arc(x, y - 0.1, 1.2, 0, TAU); ctx.fill();
      } else if (o.type === 'car') {
        // parked car with snow on the roof
        const vertical = o.h >= o.w;
        const len = Math.max(o.w, o.h) * 0.9, wid = Math.min(o.w, o.h) * 0.75;
        ctx.save();
        ctx.translate(o.x + o.w / 2, o.y + o.h / 2);
        if (vertical) ctx.rotate(-Math.PI / 2);
        ctx.fillStyle = 'rgba(0,0,0,0.25)'; roundRect(ctx, -len / 2 + 0.1, -wid / 2 + 0.12, len, wid, 0.35); ctx.fill();
        ctx.fillStyle = o.color || '#2f6db5'; roundRect(ctx, -len / 2, -wid / 2, len, wid, 0.4); ctx.fill();
        ctx.fillStyle = '#9fd7ff'; roundRect(ctx, len * 0.1, -wid / 2 + 0.15, len * 0.17, wid - 0.3, 0.1); ctx.fill();
        ctx.fillStyle = '#ffffff';
        roundRect(ctx, -len * 0.32, -wid / 2 + 0.12, len * 0.42, wid - 0.24, 0.25); ctx.fill();
        ctx.fillStyle = 'rgba(160,185,220,0.6)';
        ctx.fillRect(-len * 0.32, wid / 2 - 0.3, len * 0.42, 0.14);
        ctx.restore();
      } else if (o.type === 'lawn') {
        drawLawn(o);
      } else if (o.type === 'building') {
        drawBuilding(o);
      } else {
        // lot island: a raised curb with snowy grass and little trees
        ctx.fillStyle = '#8a929c'; roundRect(ctx, o.x, o.y, o.w, o.h, 0.5); ctx.fill();
        ctx.fillStyle = '#dce9de'; roundRect(ctx, o.x + 0.15, o.y + 0.15, o.w - 0.3, o.h - 0.3, 0.4); ctx.fill();
        for (let tx = o.x + 1.5; tx < o.x + o.w - 0.8; tx += 4) {
          const ty = o.y + o.h / 2;
          ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.beginPath(); ctx.arc(tx + 0.1, ty + 0.15, 0.65, 0, TAU); ctx.fill();
          ctx.fillStyle = '#4f8f5e'; ctx.beginPath(); ctx.arc(tx, ty, 0.65, 0, TAU); ctx.fill();
          ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(tx - 0.15, ty - 0.15, 0.35, 0, TAU); ctx.fill();
        }
      }
    }
  }

  // Keep-clear spots: red outlines; any snow left in one makes it flash.
  function drawSpots() {
    const now = performance.now() / 1000;
    for (const sp of S.spots) {
      if (sp.snowy && S.stage === 'clear') {
        ctx.fillStyle = 'rgba(226,69,60,' + (0.18 + 0.17 * Math.sin(now * 6)) + ')';
        ctx.fillRect(sp.x, sp.y, sp.w, sp.h);
      }
      if (sp.type === 'accessible') {
        ctx.fillStyle = 'rgba(47,109,181,0.35)';
        ctx.fillRect(sp.x + 0.15, sp.y + 0.15, sp.w - 0.3, sp.h - 0.3);
        ctx.fillStyle = '#ffffff'; ctx.font = 'bold 1.3px system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('♿', sp.x + sp.w / 2, sp.y + sp.h / 2);
      }
      ctx.save();
      ctx.strokeStyle = '#e2453c'; ctx.lineWidth = 0.14; ctx.setLineDash([0.35, 0.25]);
      ctx.strokeRect(sp.x + 0.07, sp.y + 0.07, sp.w - 0.14, sp.h - 0.14);
      ctx.restore();
      if (sp.type === 'hydrant') {
        // the hydrant stands on the sidewalk just outside the lot
        let hx = sp.x + sp.w / 2, hy = sp.y + sp.h / 2;
        if (sp.x === 0) hx = -0.5; else if (sp.x + sp.w >= S.W) hx = S.W + 0.5;
        else if (sp.y === 0) hy = -0.5; else hy = S.H + 0.5;
        ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.arc(hx + 0.06, hy + 0.08, 0.36, 0, TAU); ctx.fill();
        ctx.fillStyle = '#e2453c'; ctx.beginPath(); ctx.arc(hx, hy, 0.34, 0, TAU); ctx.fill();
        ctx.fillStyle = '#b8322b'; ctx.fillRect(hx - 0.48, hy - 0.1, 0.96, 0.2);
        ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.arc(hx, hy, 0.14, 0, TAU); ctx.fill();
      }
    }
  }

  // Power-ups on the ground: a bouncing present with the power-up's picture.
  function drawItems() {
    const now = performance.now() / 1000;
    for (const it of S.items) {
      const pop = Math.min(1, it.t / 0.4);
      const bob = Math.sin(now * 4 + it.x) * 0.12 - (1 - pop) * 0.8;
      const s = 0.4 + 0.6 * pop;
      ctx.save();
      ctx.translate(it.x, it.y + bob); ctx.scale(s, s);
      ctx.fillStyle = 'rgba(255,230,90,0.35)'; ctx.beginPath(); ctx.arc(0, 0, 1.0 + 0.1 * Math.sin(now * 6), 0, TAU); ctx.fill();
      ctx.fillStyle = '#8e44ad'; roundRect(ctx, -0.55, -0.55, 1.1, 1.1, 0.2); ctx.fill();
      ctx.fillStyle = '#ffd23f'; ctx.fillRect(-0.09, -0.55, 0.18, 1.1); ctx.fillRect(-0.55, -0.09, 1.1, 0.18);
      ctx.font = '0.8px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(C.powerUps[it.type].icon, 0, 0.04);
      ctx.restore();
    }
  }

  // The two power-up slots and the timers of power-ups in use (HTML, over the canvas).
  let powerSig = '';
  function updatePowerUI() {
    const full = S.time < S.slotsFullUntil;
    $('powerBar').classList.toggle('full', full);
    const sig = S.held.join(',') + '|' + S.stage + '|' + Object.entries(S.effects).map(([k, v]) => k + Math.ceil(v)).join(',');
    if (sig === powerSig) return;
    powerSig = sig;
    S.held.forEach((type, k) => {
      const b = $('pu' + k);
      b.classList.toggle('empty', !type);
      b.classList.toggle('wait', !!type && !powerUsable(type));
      b.innerHTML = (type ? '<span class="ic">' + C.powerUps[type].icon + '</span>' : '') + '<span class="key">' + (k + 1) + '</span>';
    });
    $('effects').innerHTML = Object.entries(S.effects)
      .map(([k, v]) => '<span class="fx">' + C.powerUps[k].icon + ' ' + Math.ceil(v) + '</span>').join('');
  }

  function drawTruck() {
    const t = S.truck;
    let sx = 0, sy = 0;
    if ((t.load > 0.9 || t.stuck) && t.throttle > 0) { sx = (Math.random() - 0.5) * 0.12; sy = (Math.random() - 0.5) * 0.12; }
    drawTruckModel({
      x: t.x + sx, y: t.y + sy, a: t.a, up: S.stats.up, bladeWidth: bladeWidthNow(), wings: fx('plowWings'),
      blade: t.blade, load: t.load, wheel: t.wheel,
      salting: S.stage !== 'clear', hopperFrac: t.hopper / S.stats.hopper,
    });
  }

  // The plow truck. Every upgrade shows: engine (hood, grille, stacks, flames), plow type,
  // tire size and hubs, hopper size, and spreader discs.
  function drawTruckModel(m) {
    const T = C.truck, bw = m.bladeWidth, up = m.up, L = T.length, Wd = T.width;
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.rotate(m.a);

    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    roundRect(ctx, -L / 2 + 0.15, -Wd / 2 + 0.2, L + 0.4, Wd, 0.4); ctx.fill();

    // wheels: bigger and fancier with each tire upgrade
    const tl = 0.84 + 0.1 * up.tires, tw = 0.4 + 0.07 * up.tires, wyo = 1.15 + 0.04 * up.tires;
    for (const [wx, side] of [[-0.85, -1], [-0.85, 1], [0.75, -1], [0.75, 1]]) {
      const wy = side * wyo;
      ctx.fillStyle = '#1d2026';
      roundRect(ctx, wx - tl / 2, wy - tw / 2, tl, tw, 0.1); ctx.fill();
      ctx.fillStyle = up.tires >= 3 ? '#353a41' : '#4a4f57';
      const off = ((m.wheel % 0.28) + 0.28) % 0.28;
      for (let k = -tl / 2 + off; k < tl / 2; k += 0.28) ctx.fillRect(wx + k, wy - tw / 2, 0.07, tw);
      if (up.tires >= 1) {
        ctx.fillStyle = up.tires >= 3 ? '#e6ecf3' : up.tires >= 2 ? '#ffd23f' : '#9aa1ab';
        ctx.fillRect(wx - 0.14, wy + side * (tw / 2 - 0.06) - 0.04, 0.28, 0.08); // hub on the outside
      }
    }

    // blade arms
    ctx.fillStyle = '#5b6068';
    ctx.fillRect(1.2, -0.5, T.bladeOffset - 1.2, 0.2);
    ctx.fillRect(1.2, 0.3, T.bladeOffset - 1.2, 0.2);

    // bigger engines: a hood, then a grille, then a scoop on the hood
    if (up.engine >= 1) {
      ctx.fillStyle = '#d98c12';
      roundRect(ctx, 1.15, -Wd / 2 + 0.22, 0.5, Wd - 0.44, 0.14); ctx.fill();
      if (up.engine >= 2) {
        ctx.fillStyle = '#c3c8cf';
        roundRect(ctx, 1.56, -0.62, 0.12, 1.24, 0.05); ctx.fill();
        ctx.fillStyle = '#5b6068';
        for (let k = -2; k <= 2; k++) ctx.fillRect(1.58, k * 0.24 - 0.06, 0.08, 0.12);
      }
      if (up.engine >= 3) {
        ctx.fillStyle = '#1d2026';
        roundRect(ctx, 1.22, -0.28, 0.3, 0.56, 0.08); ctx.fill();
      }
    }

    // bed
    ctx.fillStyle = '#e8941a';
    roundRect(ctx, -L / 2, -Wd / 2, 1.75, Wd, 0.25); ctx.fill();
    if (up.engine >= 4) {
      // flames down both sides
      for (const side of [-1, 1]) {
        const y0 = side * (Wd / 2);
        for (const [col, inset] of [['#e2453c', 0], ['#ffd23f', 0.09]]) {
          ctx.fillStyle = col;
          ctx.beginPath(); ctx.moveTo(0.22, y0 - side * inset);
          for (let k = 0; k < 4; k++) { ctx.lineTo(0.02 - k * 0.38, y0 - side * (0.34 - inset)); ctx.lineTo(-0.15 - k * 0.38, y0 - side * inset); }
          ctx.closePath(); ctx.fill();
        }
      }
    }
    // salt hopper: covered with a tarp while plowing, open while salting; grows with upgrades
    const hl = Math.min(1.6, 1.0 + 0.18 * up.saltHopper), hw = Wd - 0.7 + 0.1 * up.saltHopper;
    const hx = -L / 2 + 0.12;
    if (m.salting) {
      ctx.fillStyle = '#7d8590';
      roundRect(ctx, hx, -hw / 2, hl, hw, 0.12); ctx.fill();
      ctx.fillStyle = '#eef2f7';
      const fw = (hl - 0.14) * clamp(m.hopperFrac, 0, 1);
      if (fw > 0.02) { roundRect(ctx, hx + 0.07 + (hl - 0.14 - fw), -hw / 2 + 0.08, fw, hw - 0.16, 0.1); ctx.fill(); }
    } else {
      ctx.fillStyle = '#2f6db5';
      roundRect(ctx, hx, -hw / 2, hl, hw, 0.12); ctx.fill();
      ctx.fillStyle = '#24548c';
      for (let k = hx + 0.3; k < hx + hl - 0.1; k += 0.35) ctx.fillRect(k, -hw / 2, 0.06, hw);
    }
    // spreader discs at the back (twin discs at the top level)
    const dr = 0.22 + 0.05 * up.saltSpreader;
    const discs = up.saltSpreader >= 2 ? [-0.5, 0.5] : [0];
    const spin = m.salting ? performance.now() / 60 : 0.4;
    for (const dy of discs) {
      ctx.fillStyle = '#3a3f46';
      ctx.beginPath(); ctx.arc(-L / 2 - 0.2, dy, dr, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#c3c8cf'; ctx.lineWidth = 0.06;
      for (let k = 0; k < 3; k++) {
        const a = spin + k * TAU / 3;
        ctx.beginPath(); ctx.moveTo(-L / 2 - 0.2, dy); ctx.lineTo(-L / 2 - 0.2 + Math.cos(a) * dr * 0.9, dy + Math.sin(a) * dr * 0.9); ctx.stroke();
      }
    }

    // cab
    ctx.fillStyle = '#ffc52e';
    roundRect(ctx, 0.15, -Wd / 2 + 0.05, 1.2, Wd - 0.1, 0.3); ctx.fill();
    ctx.fillStyle = '#8fd3ff';
    roundRect(ctx, 0.85, -Wd / 2 + 0.3, 0.32, Wd - 0.6, 0.1); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillRect(0.92, -Wd / 2 + 0.38, 0.08, 0.5);
    // exhaust stacks beside the cab: bigger, then two, then chrome
    const stacks = up.engine >= 2 ? [-1, 1] : [-1];
    const sr = 0.12 + 0.035 * up.engine;
    for (const side of stacks) {
      const sy = side * (Wd / 2 + sr * 0.6);
      ctx.fillStyle = up.engine >= 3 ? '#e6ecf3' : '#5b6068';
      ctx.beginPath(); ctx.arc(0.3, sy, sr, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#1d2026'; ctx.lineWidth = 0.04; ctx.stroke();
      ctx.fillStyle = '#1d2026';
      ctx.beginPath(); ctx.arc(0.3, sy, sr * 0.5, 0, TAU); ctx.fill();
    }
    // roof beacon
    const blink = Math.floor(performance.now() / 300) % 2 === 0;
    ctx.fillStyle = blink ? '#ffef5a' : '#ff9d00';
    ctx.beginPath(); ctx.arc(0.55, 0, 0.18, 0, TAU); ctx.fill();

    // blade: lifted (with a gap shadow) during salting; its shape follows the plow upgrade
    const bo = m.salting ? T.bladeOffset - 0.15 : T.bladeOffset;
    const shape = (dx) => {
      if (up.plow === 2) { // V-plow
        ctx.beginPath();
        ctx.moveTo(bo + dx, -bw / 2); ctx.lineTo(bo + dx + 0.55, 0); ctx.lineTo(bo + dx, bw / 2);
        ctx.lineTo(bo + dx + 0.26, bw / 2); ctx.lineTo(bo + dx + 0.81, 0); ctx.lineTo(bo + dx + 0.26, -bw / 2);
        ctx.closePath();
      } else roundRect(ctx, bo + dx, -bw / 2, 0.26, bw, 0.08);
    };
    if (m.salting) { ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.save(); ctx.translate(0, 0.25); shape(0.2); ctx.fill(); ctx.restore(); }
    const colors = ['#ff6b1a', '#e2453c', '#3f7fd1', '#ffd23f'];
    ctx.fillStyle = colors[up.plow] || colors[0];
    shape(0); ctx.fill();
    if (up.plow !== 2) {
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(bo, -bw / 2, 0.07, bw);
      ctx.fillStyle = up.plow === 3 ? '#1d2026' : '#fff';
      for (let k = -bw / 2 + 0.3; k < bw / 2 - 0.2; k += 1.1) ctx.fillRect(bo + 0.1, k, 0.08, 0.5);
    }
    if (m.wings) { // plow wings power-up: green extensions on both ends
      ctx.fillStyle = '#2fa84f';
      roundRect(ctx, bo, -bw / 2, 0.26, 2, 0.08); ctx.fill();
      roundRect(ctx, bo, bw / 2 - 2, 0.26, 2, 0.08); ctx.fill();
    }
    if (up.plow === 3) { // box pusher side walls
      ctx.fillStyle = '#2b3036';
      ctx.fillRect(bo, -bw / 2 - 0.06, 0.9, 0.14);
      ctx.fillRect(bo, bw / 2 - 0.08, 0.9, 0.14);
    }

    // pile riding on the blade
    if (m.blade > 0.2) {
      const depth = 0.25 + Math.min(1.3, m.load * 1.3);
      const fx = T.bladeOffset + 0.24;
      ctx.fillStyle = 'rgba(120,150,195,0.5)';
      ctx.beginPath(); ctx.ellipse(fx + depth * 0.5 + 0.1, 0.15, depth * 0.6, bw * 0.5, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.ellipse(fx + depth * 0.45, 0, depth * 0.55, bw * 0.48, 0, 0, TAU); ctx.fill();
      for (let k = 0; k < 4; k++) {
        const ly = (-0.5 + (k + 0.5) / 4) * bw * 0.85;
        ctx.beginPath(); ctx.arc(fx + depth * 0.45, ly, depth * 0.42, 0, TAU); ctx.fill();
      }
      ctx.fillStyle = 'rgba(180,205,235,0.75)';
      ctx.beginPath(); ctx.ellipse(fx + depth * 0.7, bw * 0.12, depth * 0.25, bw * 0.3, 0, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  function drawCars() {
    for (const c of S.cars) {
      if (S.openTimer < c.delay) continue;
      ctx.save();
      ctx.translate(c.x, c.y); ctx.rotate(c.a);
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; roundRect(ctx, -1.0, -0.55, 2.2, 1.25, 0.35); ctx.fill();
      ctx.fillStyle = c.color; roundRect(ctx, -1.1, -0.65, 2.2, 1.3, 0.4); ctx.fill();
      ctx.fillStyle = '#9fd7ff'; roundRect(ctx, 0.25, -0.5, 0.4, 1.0, 0.12); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; roundRect(ctx, -0.6, -0.48, 0.75, 0.96, 0.15); ctx.fill();
      ctx.fillStyle = '#fff6b0';
      ctx.fillRect(1.0, -0.55, 0.1, 0.25); ctx.fillRect(1.0, 0.3, 0.1, 0.25);
      ctx.restore();
    }
  }

  function drawPiles() {
    for (const p of S.piles) drawMound(p.x, p.y, p.r * 0.85, p.seed * 7);
  }

  function drawParticles() {
    for (const p of S.particles) {
      const k = p.life / p.max;
      if (p.type === 'smoke') {
        ctx.fillStyle = `rgba(90,95,105,${0.45 * (1 - k)})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (1 + k * 1.5), 0, TAU); ctx.fill();
      } else if (p.type === 'salt') {
        ctx.fillStyle = `rgba(200,220,255,${1 - k})`;
        ctx.fillRect(p.x, p.y, p.r, p.r);
      } else if (p.type === 'throw') {
        ctx.fillStyle = 'rgba(120,150,195,0.35)';
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(p.x, p.y - p.z, p.r, 0, TAU); ctx.fill();
      } else {
        ctx.fillStyle = `rgba(255,255,255,${1 - k})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
      }
    }
  }

  // ----- screen-space overlays -----
  const toScreen = (x, y) => [view.ox + x * view.ts, view.oy + y * view.ts];

  function drawFace(cx, cy, r, mood) {
    ctx.fillStyle = mood === 'happy' ? '#45c95d' : mood === 'strain' ? '#ffcc00' : '#ff5a4a';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#1b2433'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#1b2433'; ctx.strokeStyle = '#1b2433'; ctx.lineCap = 'round';
    if (mood === 'stuck') {
      for (const ex of [-0.38, 0.38]) {
        ctx.beginPath();
        ctx.moveTo(cx + ex * r - 0.14 * r, cy - 0.35 * r); ctx.lineTo(cx + ex * r + 0.14 * r, cy - 0.07 * r);
        ctx.moveTo(cx + ex * r + 0.14 * r, cy - 0.35 * r); ctx.lineTo(cx + ex * r - 0.14 * r, cy - 0.07 * r);
        ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(cx, cy + 0.55 * r, 0.3 * r, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
    } else {
      for (const ex of [-0.35, 0.35]) { ctx.beginPath(); ctx.arc(cx + ex * r, cy - 0.2 * r, 0.12 * r, 0, TAU); ctx.fill(); }
      ctx.beginPath();
      if (mood === 'happy') ctx.arc(cx, cy + 0.1 * r, 0.42 * r, 0.15 * Math.PI, 0.85 * Math.PI);
      else { ctx.moveTo(cx - 0.35 * r, cy + 0.35 * r); ctx.lineTo(cx + 0.35 * r, cy + 0.35 * r); }
      ctx.stroke();
      if (mood === 'strain') { // sweat drop
        ctx.fillStyle = '#5ab4ff';
        ctx.beginPath(); ctx.arc(cx + 0.78 * r, cy - 0.15 * r, 0.16 * r, 0, TAU); ctx.fill();
      }
    }
  }

  function drawSaltIcon(cx, cy, r) {
    ctx.fillStyle = '#2f6db5';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#1b2433'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#fff';
    for (const [dx, dy] of [[-0.35, 0.1], [0.05, -0.3], [0.35, 0.2], [0, 0.35], [-0.1, -0.05]]) {
      ctx.save(); ctx.translate(cx + dx * r, cy + dy * r); ctx.rotate(0.6);
      ctx.fillRect(-0.11 * r, -0.11 * r, 0.22 * r, 0.22 * r);
      ctx.restore();
    }
  }

  function drawLoadBar() {
    if (S.stage === 'open') return;
    const t = S.truck;
    const [sx, sy] = toScreen(t.x, t.y);
    const y = Math.max(C.view.hudHeight + 22, sy - view.ts * 2.9);
    const bw = 76, bh = 14, x = sx - bw / 2 + 12;
    ctx.fillStyle = 'rgba(15,29,51,0.8)';
    roundRect(ctx, x - 4, y - bh / 2 - 4, bw + 8, bh + 8, 11); ctx.fill();
    if (S.stage === 'salt') {
      const f = t.hopper / S.stats.hopper;
      ctx.fillStyle = f > 0.25 ? '#9cc3f5' : '#ff5a4a';
      if (f > 0.01) { roundRect(ctx, x, y - bh / 2, bw * f, bh, 7); ctx.fill(); }
      drawSaltIcon(x - 14, y, 14);
      if (t.refill > 0) {
        // refill progress ring around the truck
        ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 6; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(sx, sy, view.ts * 2.2, -Math.PI / 2, -Math.PI / 2 + TAU * (t.refill / C.salt.refillTime)); ctx.stroke();
      }
      return;
    }
    const L = Math.min(1, t.load);
    const mood = t.stuck || t.load >= 1 ? 'stuck' : t.load >= 0.6 ? 'strain' : 'happy';
    ctx.fillStyle = L < 0.6 ? '#45c95d' : L < 0.85 ? '#ffcc00' : '#ff5a4a';
    if (L > 0.01) { roundRect(ctx, x, y - bh / 2, bw * L, bh, 7); ctx.fill(); }
    drawFace(x - 14, y, 14, mood);
  }

  function drawBubble(x, y, text, opts = {}) {
    ctx.font = 'bold 22px ui-rounded, "Arial Rounded MT Bold", "Trebuchet MS", sans-serif';
    const tw = ctx.measureText(text).width;
    const w = tw + 32 + (opts.key ? 74 : 0), h = 44;
    const bx = clamp(x - w / 2, 8, view.w - w - 8), by = clamp(y - h, C.view.hudHeight + 8, view.h - h - 8);
    ctx.fillStyle = 'rgba(0,0,0,0.2)'; roundRect(ctx, bx + 2, by + 4, w, h, 14); ctx.fill();
    ctx.fillStyle = '#fff'; roundRect(ctx, bx, by, w, h, 14); ctx.fill();
    ctx.fillStyle = '#1e3d6b'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + 16, by + h / 2 + 1);
    if (opts.key) {
      const kx = bx + 16 + tw + 12;
      ctx.fillStyle = '#e4ebf5'; roundRect(ctx, kx, by + 8, 62, 28, 6); ctx.fill();
      ctx.strokeStyle = '#9fb0c8'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#1e3d6b'; ctx.font = 'bold 20px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('↓', kx + 31, by + 23);
    }
    return { x: bx, y: by, w, h };
  }

  function drawArrow(x1, y1, x2, y2, color) {
    const a = Math.atan2(y2 - y1, x2 - x1), len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 26) return;
    ctx.save(); ctx.translate(x1, y1); ctx.rotate(a);
    ctx.fillStyle = color; ctx.strokeStyle = '#1e3d6b'; ctx.lineWidth = 3; ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -7); ctx.lineTo(len - 22, -7); ctx.lineTo(len - 22, -17); ctx.lineTo(len, 0);
    ctx.lineTo(len - 22, 17); ctx.lineTo(len - 22, 7); ctx.lineTo(0, 7); ctx.closePath();
    ctx.stroke(); ctx.fill();
    ctx.restore();
  }

  function drawTips() {
    const t = S.truck, now = performance.now() / 1000;
    const bob = Math.sin(now * 5) * 6;
    if (S.stage === 'open') return;
    const needBackUp = t.trouble > 0.35;
    rb.classList.toggle('pulse', needBackUp);
    const [sx, sy] = toScreen(t.x, t.y);
    if (needBackUp) {
      const keysMode = lastInput === 'keys';
      const b = drawBubble(sx, sy - view.ts * 3.6 + bob, 'Back up!', { key: keysMode });
      if (!keysMode) {
        const r = rb.getBoundingClientRect();
        const tx = r.left + r.width / 2, ty = r.top - 6;
        const fx = b.x + b.w / 2, fy = b.y + b.h + 4;
        const len = Math.hypot(tx - fx, ty - fy);
        if (len > 60) {
          const k = (len - 10) / len;
          drawArrow(fx + (tx - fx) * 0.15, fy + (ty - fy) * 0.15, fx + (tx - fx) * k, fy + (ty - fy) * k + bob * 0.5, '#ffd23f');
        }
      }
      return;
    }
    if (S.time < S.slotsFullUntil && S.slotsFullItem && S.items.includes(S.slotsFullItem)) {
      const r = $('pu0').getBoundingClientRect();
      const b = drawBubble(r.left - 150, r.top - 20 + bob, 'Full! Use one first');
      drawArrow(b.x + b.w + 4, b.y + b.h / 2, r.left - 6, r.top + r.height / 2, '#ffd23f');
      return;
    }
    if (S.time < S.puTipUntil && S.held.some(Boolean)) {
      const r = $('pu' + Math.max(0, S.held.findIndex(Boolean))).getBoundingClientRect();
      const b = drawBubble(r.left - 140, r.top + bob, 'Tap to use!', { key: false });
      drawArrow(b.x + b.w + 4, b.y + b.h / 2, r.left - 6, r.top + r.height / 2, '#ffd23f');
      return;
    }
    if (S.time < S.fullTipUntil && S.fullZone) {
      const z = S.fullZone;
      const [zx, zy] = toScreen(z.x + z.w / 2, z.y + z.h / 2);
      drawBubble(zx - 60, zy - 20 + bob, 'Full! Use another one');
      return;
    }
    if (S.stage === 'salt') {
      if (t.hopper <= 0 && !fx('saltBlast')) {
        const [px, py] = toScreen(S.pad.x, S.pad.y);
        const b = drawBubble(sx, sy - view.ts * 3.6 + bob, 'Get more salt!');
        drawArrow(b.x + b.w / 2, b.y + b.h + 4, px, py + bob * 0.5, '#9cc3f5');
      } else if (S.time < S.saltTipUntil) {
        drawBubble(sx, sy - view.ts * 3.6 + bob, 'Drive everywhere to salt!');
      }
      return;
    }
    if (S.helperBoost > 1 && S.tick % 600 < 240) {
      const h = S.helpers[0];
      if (h) { const [hx, hy] = toScreen(...helperPos(h)); drawBubble(hx, hy - view.ts * 1.2 + bob, 'Helpers hurry!'); }
      return;
    }
    if (S.tip === 'zones' && S.time < 25) {
      const z = S.zones[0];
      const [zx, zy] = toScreen(z.x + z.w / 2, z.y);
      const b = drawBubble(zx - 120, zy - 30 + bob, 'Push snow into the stripes!');
      drawArrow(b.x + b.w - 30, b.y + b.h, zx - 4, zy + view.ts * 0.8 + bob, '#ffd23f');
    } else if (S.tip === 'keepClear' && S.time < 9 && S.spots.length) {
      const sp = S.spots[0];
      const [kx, ky] = toScreen(sp.x + sp.w / 2, sp.y + sp.h);
      const b = drawBubble(kx + 60, ky + 90 + bob, 'Keep red spots clear!');
      drawArrow(b.x + 30, b.y - 4, kx, ky + 6, '#ff8a80');
    } else if (S.tip === 'wet' && S.time < 8 && S.L.wet && S.L.wet.length) {
      const r = S.L.wet[0];
      const [wx, wy] = toScreen(r.x + r.w / 2, r.y + r.h / 2);
      // bubble sits just under the wet patch with a short arrow up into it
      const bottom = wy + (r.h / 2) * view.ts;
      const b = drawBubble(wx, Math.min(bottom + 44, view.h - 60) + bob, 'Wet snow is heavy!');
      drawArrow(b.x + b.w / 2, b.y - 4, wx, bottom - view.ts, '#9cc3f5');
    } else if (S.snowfall && S.time < 6) {
      drawBubble(sx + 40, sy - view.ts * 4.2 + bob, 'Snow keeps falling!');
    } else if (S.snowfall && S.time > S.snowfall.seconds && S.time < S.snowfall.seconds + 4) {
      drawBubble(sx + 40, sy - view.ts * 4.2 + bob, 'Snow stopped! ☀️');
    } else if (S.tip === 'cars' && S.time < 6) {
      drawBubble(sx + 40, sy - view.ts * 4.2 + bob, 'Drive around parked cars');
    } else if (S.tip === 'load' && S.time < 6) {
      drawBubble(sx + 40, sy - view.ts * 4.2 + bob, 'Big pile = slow truck');
    } else if (S.idx === 0 && S.time > 30 && S.time < 36 && S.flag < 0) {
      const w = S.walks, s = pickFarSection();
      if (s >= 0) {
        const tt = w.tiles[w.sections[s].mid];
        const [tx, ty] = toScreen(tt.x + 0.5, tt.y + 0.5);
        const b = drawBubble(view.w / 2, view.h / 2, 'Tap a sidewalk to send help');
        drawArrow(b.x + b.w / 2, b.y + b.h + 4, tx, ty + bob * 0.5, '#ffd23f');
      }
    }
  }
  // a snowy section far from the helper, for the "tap a sidewalk" tip
  function pickFarSection() {
    const h = S.helpers[0];
    if (!h) return -1;
    let best = -1, bestD = -1;
    S.walks.sections.forEach((s, k) => {
      if (!sectionHasWork(k)) return;
      const d = Math.abs(loopDelta(h.p, s.mid));
      if (d > bestD) { best = k; bestD = d; }
    });
    return best;
  }

  // Falling flakes drawn over the screen while it is snowing.
  const flakes = [];
  let flakeT = performance.now();
  function drawFlakes() {
    const now = performance.now(), dt = Math.min(0.1, (now - flakeT) / 1000);
    flakeT = now;
    if (!snowing() || screen !== 'play') { flakes.length = 0; return; }
    while (flakes.length < 140) flakes.push({ x: Math.random() * view.w, y: Math.random() * view.h, r: 1.5 + Math.random() * 2.5, v: 30 + Math.random() * 50, ph: Math.random() * 6 });
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (const f of flakes) {
      f.y += f.v * dt; f.ph += dt * 2;
      f.x += Math.sin(f.ph) * 12 * dt;
      if (f.y > view.h) { f.y = -5; f.x = Math.random() * view.w; }
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, TAU); ctx.fill();
    }
  }

  // On big lots, zones off the screen get an arrow at the screen edge pointing to them.
  function drawZoneArrows() {
    if (!view.follow || S.stage !== 'clear') return;
    const top = C.view.hudHeight + 30, m = 34;
    for (const z of S.zones) {
      if (z.full) continue;
      const [zx, zy] = toScreen(z.x + z.w / 2, z.y + z.h / 2);
      if (zx > 0 && zx < view.w && zy > C.view.hudHeight && zy < view.h) continue;
      const cx = view.w / 2, cy = (top + view.h) / 2;
      const dx = zx - cx, dy = zy - cy;
      const k = Math.min((view.w / 2 - m) / Math.abs(dx || 1e-6), ((view.h - top) / 2 - m) / Math.abs(dy || 1e-6));
      const ax = cx + dx * k, ay = cy + dy * k, a = Math.atan2(dy, dx);
      ctx.save();
      ctx.translate(ax, ay);
      ctx.fillStyle = 'rgba(15,29,51,0.75)'; ctx.beginPath(); ctx.arc(0, 0, 20, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 4; ctx.setLineDash([6, 5]); ctx.stroke(); ctx.setLineDash([]);
      ctx.rotate(a);
      ctx.fillStyle = '#ffd23f';
      ctx.beginPath(); ctx.moveTo(30, 0); ctx.lineTo(18, -9); ctx.lineTo(18, 9); ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(ax, ay + 3, 8, Math.PI, 0); ctx.fill();
    }
  }

  function drawStick() {
    if (stick.id === null) return;
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(stick.ox, stick.oy, stick.max, 0, TAU); ctx.fill(); ctx.stroke();
    let vx = stick.cx - stick.ox, vy = stick.cy - stick.oy;
    const len = Math.hypot(vx, vy);
    if (len > stick.max) { vx *= stick.max / len; vy *= stick.max / len; }
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath(); ctx.arc(stick.ox + vx, stick.oy + vy, 30, 0, TAU); ctx.fill();
  }

  function drawDebug() {
    const tot = snowTotals();
    const lines = [
      `snow start ${S.total0.toFixed(2)} + fallen ${S.fallen.toFixed(2)}  now ${tot.sum.toFixed(2)}  diff ${tot.diff.toFixed(4)}`,
      `ground ${tot.ground.toFixed(1)}  melted ${tot.melted.toFixed(1)}  blade ${tot.blade.toFixed(1)}  piles ${tot.piles.toFixed(1)} (${S.piles.length})  zones ${tot.zones.toFixed(1)}  walks ${tot.walks.toFixed(1)}  grass ${tot.grass.toFixed(1)}`,
      `stage ${S.stage}  load ${(S.truck.load * 100).toFixed(0)}%  hopper ${S.truck.hopper}  lot ${(S.lot * 100).toFixed(1)}/${(S.lotSalt * 100).toFixed(1)}  walk ${(S.walk * 100).toFixed(1)}/${(S.walkSalt * 100).toFixed(1)}  t ${S.time.toFixed(1)}`,
    ];
    ctx.font = '13px ui-monospace, Consolas, monospace';
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(6, view.h - 8 - lines.length * 17, 720, lines.length * 17 + 4);
    ctx.fillStyle = '#b6ff9e';
    lines.forEach((l, k) => ctx.fillText(l, 12, view.h - 6 - (lines.length - k) * 17));
  }

  function updateSunrise() {
    const f = S.clockOn ? clamp(S.clock / S.openTime, 0, 1) : 0;
    $('sunFill').style.width = (f * 100) + '%';
    $('sunIcon').style.left = (f * 100) + '%';
    $('sunrise').classList.toggle('late', S.clockOn && S.clock > S.openTime);
    $('sunrise').classList.toggle('off', !S.clockOn);
    $('sunrise').classList.toggle('paused', fx('slowSunrise'));
  }

  function render() {
    const d = view.dpr;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.fillStyle = '#8fbf73';
    ctx.fillRect(0, 0, view.w, view.h);
    if (!S) return;
    if (view.follow) placeCamera();

    ctx.setTransform(d * view.ts, 0, 0, d * view.ts, d * view.ox, d * view.oy);
    drawSurroundings();
    drawWalks();
    flushDirty();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(snowCanvas, 0, 0, S.W, S.H);
    ctx.imageSmoothingEnabled = true;
    ctx.strokeStyle = '#2b3036'; ctx.lineWidth = 0.14; // curb
    ctx.strokeRect(-0.07, -0.07, S.W + 0.14, S.H + 0.14);
    drawSpots();
    drawZones();
    drawObstacles();
    drawItems();
    drawPiles();
    drawCars();
    drawTruck();
    drawPolesOnTop();
    drawHelpers();
    drawParticles();

    ctx.setTransform(d, 0, 0, d, 0, 0);
    drawLoadBar();
    drawFlakes();
    if (screen === 'play') { drawZoneArrows(); drawTips(); drawStick(); drawFlyers(); }
    if (debug) drawDebug();
    updateSunrise();
    updatePowerUI();
  }

  // ---------- main loop ----------
  let last = performance.now(), acc = 0;
  function frame(now) {
    let el = (now - last) / 1000;
    last = now;
    if (el > 0.25) el = 0.25;
    if (screen === 'play' && S) {
      acc += el;
      while (acc >= DT) { step(); acc -= DT; if (screen !== 'play') { acc = 0; break; } }
      const t = S.truck;
      const active = t.throttle > 0 && S.stage !== 'open';
      Sound.update(active, Math.min(1, Math.abs(t.speed) / S.stats.topSpeed), Math.min(1, t.load), t.scraping > 0, t.salting > 0);
    } else {
      acc = 0;
      Sound.update(false, 0, 0, false, false);
    }
    render();
    requestAnimationFrame(frame);
  }

  // expose a little for testing in the console
  window.SnowPlow = {
    get state() { return S; }, get progress() { return progress; }, get slots() { return slots; },
    usePower, cycleDifficulty, goJobs,
    startLevel, startSalt, openJob, openGarage, purchase, selectSlot, snowTotals,
    drawUpgradePic, drawHelperPic,
    advance(n) { for (let k = 0; k < n && screen === 'play'; k++) step(); }, // run logic steps without waiting
    toScreen: (x, y) => toScreen(x, y),
  };

  layout();
  goTitle();
  requestAnimationFrame(frame);
})();
