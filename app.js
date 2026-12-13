/* ═══════════════════════════════════════════════════════════
   FOCUS ROOM — application logic
   Everything is local. No network, no accounts.
   ═══════════════════════════════════════════════════════════ */
(() => {
  'use strict';

  const STORAGE_KEY = 'focusroom.v1';
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const pad = (n) => String(n).padStart(2, '0');
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  const uid = () => (window.crypto && crypto.randomUUID
    ? crypto.randomUUID()
    : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));

  /* ── Dates ─────────────────────────────────────────────── */
  const dateKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseKey = (key) => {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  const addDays = (date, n) => {
    const d = new Date(date);
    d.setDate(d.getDate() + n);
    return d;
  };
  const startOfDay = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const todayStr = () => dateKey(new Date());
  const fmtMinutes = (mins) => {
    const m = Math.max(0, Math.round(mins || 0));
    if (!m) return '0m';
    const h = Math.floor(m / 60);
    const rest = m % 60;
    if (!h) return `${m}m`;
    return rest ? `${h}h ${rest}m` : `${h}h`;
  };
  const fmtClock = (ms) => {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    if (m >= 60) return `${Math.floor(m / 60)}:${pad(m % 60)}:${pad(s)}`;
    return `${pad(m)}:${pad(s)}`;
  };
  const fmtTimeOfDay = (date) => date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const relativeDay = (key) => {
    const today = startOfDay(new Date());
    const target = parseKey(key);
    const diff = Math.round((today - target) / 86400000);
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Yesterday';
    if (diff < 7 && diff > 0) return target.toLocaleDateString([], { weekday: 'long' });
    return target.toLocaleDateString([], { month: 'short', day: 'numeric' });
  };
  const escapeHtml = (str) => String(str).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

  /* ── State ─────────────────────────────────────────────── */
  const defaultSettings = () => ({
    focus: 25,
    short: 5,
    long: 15,
    longEvery: 4,
    autoBreak: false,
    autoFocus: false,
    chime: true,
    reduceMotion: false,
  });

  const defaultState = () => ({
    version: 1,
    theme: 'cozy',
    settings: defaultSettings(),
    volumes: { rain: 26, fire: 0, forest: 0, waves: 0, cafe: 0, pad: 10 },
    master: 65,
    muted: false,
    tasks: [],
    sessions: [],
    activeTaskId: null,
    timer: { mode: 'focus', remainingMs: 25 * 60000, cycle: 0 },
  });

  function sanitizeState(raw) {
    const base = defaultState();
    if (!raw || typeof raw !== 'object') return base;

    const settings = { ...base.settings, ...(raw.settings || {}) };
    settings.focus = clamp(Number(settings.focus) || 25, 1, 120);
    settings.short = clamp(Number(settings.short) || 5, 1, 30);
    settings.long = clamp(Number(settings.long) || 15, 5, 60);
    settings.longEvery = clamp(Number(settings.longEvery) || 4, 2, 8);
    ['autoBreak', 'autoFocus', 'chime', 'reduceMotion'].forEach((k) => {
      settings[k] = Boolean(settings[k]);
    });

    const volumes = { ...base.volumes };
    if (raw.volumes && typeof raw.volumes === 'object') {
      Object.keys(base.volumes).forEach((k) => {
        const v = Number(raw.volumes[k]);
        if (Number.isFinite(v)) volumes[k] = clamp(Math.round(v), 0, 100);
      });
    }

    const tasks = Array.isArray(raw.tasks) ? raw.tasks
      .filter((t) => t && typeof t.id === 'string' && typeof t.title === 'string')
      .map((t) => ({
        id: t.id,
        title: String(t.title).slice(0, 160),
        estimate: clamp(Number(t.estimate) || 1, 1, 12),
        pomos: Math.max(0, Number(t.pomos) || 0),
        done: Boolean(t.done),
        date: /^\d{4}-\d{2}-\d{2}$/.test(t.date) ? t.date : todayStr(),
        createdAt: t.createdAt || new Date().toISOString(),
      })) : [];

    const sessions = Array.isArray(raw.sessions) ? raw.sessions
      .filter((s) => s && typeof s.date === 'string' && Number.isFinite(Number(s.minutes)))
      .map((s) => ({
        id: typeof s.id === 'string' ? s.id : uid(),
        date: s.date,
        at: s.at || new Date().toISOString(),
        minutes: clamp(Number(s.minutes) || 25, 1, 180),
        taskId: s.taskId || null,
        taskTitle: s.taskTitle ? String(s.taskTitle).slice(0, 160) : null,
      })) : [];

    const savedTimer = raw.timer && typeof raw.timer === 'object' ? raw.timer : {};
    const mode = ['focus', 'short', 'long'].includes(savedTimer.mode) ? savedTimer.mode : 'focus';
    const total = (mode === 'focus' ? settings.focus : mode === 'short' ? settings.short : settings.long) * 60000;
    let remaining = Number(savedTimer.remainingMs);
    if (!Number.isFinite(remaining) || remaining <= 0 || remaining > total) remaining = total;

    const activeTaskId = tasks.some((t) => t.id === raw.activeTaskId && !t.done) ? raw.activeTaskId : null;

    return {
      version: 1,
      theme: ['cozy', 'rainy', 'forest', 'minimal'].includes(raw.theme) ? raw.theme : 'cozy',
      settings,
      volumes,
      master: clamp(Number(raw.master) || 65, 0, 100),
      muted: Boolean(raw.muted),
      tasks,
      sessions,
      activeTaskId,
      timer: {
        mode,
        remainingMs: remaining,
        cycle: clamp(Number(savedTimer.cycle) || 0, 0, settings.longEvery),
      },
    };
  }

  function loadState() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      return sanitizeState(raw);
    } catch (err) {
      console.warn('[Focus Room] Could not read saved data.', err);
      return defaultState();
    }
  }

  const state = loadState();

  let saveTimer = null;
  function save(immediate = false) {
    const write = () => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch (err) {
        console.warn('[Focus Room] Could not save data.', err);
      }
    };
    if (immediate) {
      clearTimeout(saveTimer);
      write();
    } else {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(write, 160);
    }
  }

  /* ── Sound definitions ─────────────────────────────────── */
  const SOUNDS = [
    { id: 'rain', name: 'Rain on glass', hint: 'Steady rainfall', icon: 'i-rain' },
    { id: 'fire', name: 'Fireplace', hint: 'Warm crackle', icon: 'i-fire' },
    { id: 'forest', name: 'Forest at dawn', hint: 'Birds & breeze', icon: 'i-tree' },
    { id: 'waves', name: 'Ocean waves', hint: 'Slow rolling tide', icon: 'i-waves' },
    { id: 'cafe', name: 'Café murmur', hint: 'Low, distant chatter', icon: 'i-coffee' },
    { id: 'pad', name: 'Deep focus pad', hint: 'Warm harmonic drone', icon: 'i-music' },
  ];
  const SOUND_PRESETS = {
    rainy: { rain: 42, fire: 0, forest: 0, waves: 8, cafe: 0, pad: 12 },
    cabin: { rain: 0, fire: 46, forest: 0, waves: 0, cafe: 0, pad: 14 },
    forest: { rain: 0, fire: 0, forest: 42, waves: 0, cafe: 0, pad: 14 },
    silence: { rain: 0, fire: 0, forest: 0, waves: 0, cafe: 0, pad: 0 },
  };

  /* ── Web Audio engine ──────────────────────────────────── */
  const AudioEngine = (() => {
    let ctx = null;
    let master = null;
    const buffers = {};
    const active = new Map();

    function makeNoise(type, seconds = 4) {
      const length = Math.floor(ctx.sampleRate * seconds);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      if (type === 'white') {
        for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
      } else if (type === 'pink') {
        let b0 = 0; let b1 = 0; let b2 = 0; let b3 = 0; let b4 = 0; let b5 = 0; let b6 = 0;
        for (let i = 0; i < length; i += 1) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.969 * b2 + white * 0.153852;
          b3 = 0.8665 * b3 + white * 0.3104856;
          b4 = 0.55 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.016898;
          data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.09;
          b6 = white * 0.115926;
        }
      } else {
        let last = 0;
        for (let i = 0; i < length; i += 1) {
          const white = Math.random() * 2 - 1;
          last = (last + 0.02 * white) / 1.02;
          data[i] = last * 3.4;
        }
      }
      return buffer;
    }

    function ensure() {
      if (ctx) {
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        return ctx;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0;
        master.connect(ctx.destination);
        buffers.white = makeNoise('white');
        buffers.pink = makeNoise('pink');
        buffers.brown = makeNoise('brown');
        applyMaster(0.4);
      } catch (err) {
        console.warn('[Focus Room] Audio unavailable.', err);
        ctx = null;
      }
      return ctx;
    }

    const gain = (value = 1) => {
      const g = ctx.createGain();
      g.gain.value = value;
      return g;
    };
    const filt = (type, frequency, q = 0.8) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = frequency;
      f.Q.value = q;
      return f;
    };
    const osc = (frequency, type = 'sine') => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = frequency;
      o.start();
      return o;
    };
    const noise = (kind) => {
      const src = ctx.createBufferSource();
      src.buffer = buffers[kind];
      src.loop = true;
      src.start();
      return src;
    };

    function applyMaster(time = 0.12) {
      if (!ctx || !master) return;
      const value = state.muted ? 0 : Math.pow(state.master / 100, 1.3);
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setTargetAtTime(value, ctx.currentTime, time);
    }

    const builders = {
      rain(out) {
        const src = noise('white');
        const hp = filt('highpass', 420, 0.7);
        const lp = filt('lowpass', 5200, 0.7);
        const body = gain(0.3);
        src.connect(hp).connect(lp).connect(body).connect(out);
        const drift = osc(0.07);
        const driftAmt = gain(0.05);
        drift.connect(driftAmt).connect(body.gain);
        return { sources: [src, drift] };
      },

      fire(out) {
        const src = noise('brown');
        const lp = filt('lowpass', 720, 0.8);
        const body = gain(0.5);
        src.connect(lp).connect(body).connect(out);
        const flicker = osc(0.5);
        const flickerAmt = gain(0.06);
        flicker.connect(flickerAmt).connect(body.gain);

        let stopped = false;
        const timers = [];
        const crackle = () => {
          if (stopped || !ctx) return;
          const t = ctx.currentTime;
          const burst = ctx.createBufferSource();
          burst.buffer = buffers.white;
          const bp = filt('bandpass', 900 + Math.random() * 2600, 1.2);
          const env = gain(0);
          const dur = 0.02 + Math.random() * 0.05;
          env.gain.setValueAtTime(0, t);
          env.gain.linearRampToValueAtTime(0.02 + Math.random() * 0.06, t + 0.004);
          env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
          burst.connect(bp).connect(env).connect(out);
          burst.start(t);
          burst.stop(t + dur + 0.02);
          burst.onended = () => {
            try { burst.disconnect(); bp.disconnect(); env.disconnect(); } catch (e) { /* noop */ }
          };
          timers.push(setTimeout(crackle, 140 + Math.random() * 700));
        };
        timers.push(setTimeout(crackle, 300));
        return {
          sources: [src, flicker],
          timers,
          cleanup() { stopped = true; },
        };
      },

      forest(out) {
        const src = noise('pink');
        const hp = filt('highpass', 120, 0.7);
        const lp = filt('lowpass', 1900, 0.7);
        const body = gain(0.3);
        src.connect(hp).connect(lp).connect(body).connect(out);
        const breeze = osc(0.045);
        const breezeAmt = gain(0.05);
        breeze.connect(breezeAmt).connect(body.gain);

        let stopped = false;
        const timers = [];
        const chirp = () => {
          if (stopped || !ctx) return;
          let when = ctx.currentTime + 0.05;
          const notes = 2 + Math.floor(Math.random() * 3);
          for (let i = 0; i < notes; i += 1) {
            const o = ctx.createOscillator();
            o.type = 'sine';
            const f0 = 1700 + Math.random() * 1200;
            o.frequency.setValueAtTime(f0, when);
            o.frequency.exponentialRampToValueAtTime(f0 + 400 + Math.random() * 500, when + 0.08);
            o.frequency.exponentialRampToValueAtTime(f0 * 0.88, when + 0.17);
            const env = gain(0);
            env.gain.setValueAtTime(0, when);
            env.gain.linearRampToValueAtTime(0.028, when + 0.02);
            env.gain.exponentialRampToValueAtTime(0.0001, when + 0.22);
            o.connect(env).connect(out);
            o.start(when);
            o.stop(when + 0.24);
            o.onended = () => { try { o.disconnect(); env.disconnect(); } catch (e) { /* noop */ } };
            when += 0.13 + Math.random() * 0.16;
          }
          timers.push(setTimeout(chirp, 3500 + Math.random() * 8500));
        };
        timers.push(setTimeout(chirp, 1400));
        return {
          sources: [src, breeze],
          timers,
          cleanup() { stopped = true; },
        };
      },

      waves(out) {
        const src = noise('brown');
        const lp = filt('lowpass', 760, 0.6);
        const body = gain(0.28);
        src.connect(lp).connect(body).connect(out);
        const swell = osc(0.06);
        const swellAmt = gain(0.14);
        swell.connect(swellAmt).connect(body.gain);
        const sweep = osc(0.06);
        const sweepAmt = gain(380);
        sweep.connect(sweepAmt).connect(lp.frequency);
        return { sources: [src, swell, sweep] };
      },

      cafe(out) {
        const src = noise('pink');
        const lp = filt('lowpass', 880, 0.6);
        const body = gain(0.24);
        src.connect(lp).connect(body).connect(out);
        const murmur = osc(0.13);
        const murmurAmt = gain(0.045);
        murmur.connect(murmurAmt).connect(body.gain);
        const room = osc(0.31);
        const roomAmt = gain(0.02);
        room.connect(roomAmt).connect(body.gain);
        return { sources: [src, murmur, room] };
      },

      pad(out) {
        const bus = gain(0.42);
        const lp = filt('lowpass', 860, 0.5);
        const sources = [];
        const voices = [
          { f: 110, g: 0.16, pan: -0.45 },
          { f: 164.81, g: 0.1, pan: 0.3 },
          { f: 220, g: 0.09, pan: 0.55 },
          { f: 329.63, g: 0.045, pan: -0.2 },
        ];
        voices.forEach((voice) => {
          const o = ctx.createOscillator();
          o.type = 'sine';
          o.frequency.value = voice.f;
          o.detune.value = (Math.random() - 0.5) * 8;
          const vg = gain(voice.g);
          o.connect(vg);
          if (ctx.createStereoPanner) {
            const pan = ctx.createStereoPanner();
            pan.pan.value = voice.pan;
            vg.connect(pan).connect(lp);
          } else {
            vg.connect(lp);
          }
          o.start();
          sources.push(o);
        });
        lp.connect(bus).connect(out);
        const breathe = osc(0.05);
        const breatheAmt = gain(0.06);
        breathe.connect(breatheAmt).connect(bus.gain);
        sources.push(breathe);
        return { sources };
      },
    };

    function startSound(id) {
      if (!ctx || active.has(id)) return;
      const builder = builders[id];
      if (!builder) return;
      const out = ctx.createGain();
      out.gain.value = 0;
      out.connect(master);
      const result = builder(out);
      active.set(id, { out, ...result });
    }

    function stopSound(id) {
      const entry = active.get(id);
      if (!entry) return;
      active.delete(id);
      if (entry.cleanup) entry.cleanup();
      if (entry.timers) entry.timers.forEach((t) => clearTimeout(t));
      (entry.sources || []).forEach((node) => {
        try { node.stop(); } catch (e) { /* already stopped */ }
        try { node.disconnect(); } catch (e) { /* noop */ }
      });
      try { entry.out.disconnect(); } catch (e) { /* noop */ }
    }

    function sync() {
      if (!ctx) return;
      applyMaster();
      SOUNDS.forEach((sound) => {
        const volume = clamp(Number(state.volumes[sound.id]) || 0, 0, 100);
        if (volume > 0) {
          startSound(sound.id);
          const entry = active.get(sound.id);
          if (entry) {
            entry.out.gain.cancelScheduledValues(ctx.currentTime);
            entry.out.gain.setTargetAtTime(volume / 100, ctx.currentTime, 0.25);
          }
        } else {
          stopSound(sound.id);
        }
      });
    }

    function unlock() {
      const c = ensure();
      if (!c) return false;
      if (c.state === 'suspended') c.resume().catch(() => {});
      sync();
      return true;
    }

    function chime(kind = 'focus') {
      if (!state.settings.chime) return;
      const c = ensure();
      if (!c) return;
      const notes = kind === 'break' ? [523.25, 659.25, 783.99] : [880, 1108.73, 1318.51];
      const now = c.currentTime + 0.04;
      notes.forEach((freq, i) => {
        const o = c.createOscillator();
        o.type = 'sine';
        o.frequency.value = freq;
        const g = c.createGain();
        const start = now + i * 0.13;
        g.gain.setValueAtTime(0, start);
        g.gain.linearRampToValueAtTime(0.13, start + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, start + 2.4);
        o.connect(g).connect(master);
        o.start(start);
        o.stop(start + 2.5);
        o.onended = () => { try { o.disconnect(); g.disconnect(); } catch (e) { /* noop */ } };
      });
    }

    function blip() {
      const c = ensure();
      if (!c) return;
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(660, c.currentTime);
      o.frequency.exponentialRampToValueAtTime(990, c.currentTime + 0.09);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, c.currentTime);
      g.gain.linearRampToValueAtTime(0.03, c.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.3);
      o.connect(g).connect(master);
      o.start();
      o.stop(c.currentTime + 0.32);
      o.onended = () => { try { o.disconnect(); g.disconnect(); } catch (e) { /* noop */ } };
    }

    return {
      unlock,
      sync,
      chime,
      blip,
      get ready() { return Boolean(ctx); },
      get supported() { return Boolean(window.AudioContext || window.webkitAudioContext); },
    };
  })();

  /* ── Element references ────────────────────────────────── */
  const els = {
    body: document.body,
    metaTheme: $('#metaTheme'),
    timerPanel: $('#timerPanel'),
    timerDisplay: $('#timerDisplay'),
    timerKicker: $('#timerKicker'),
    timerSub: $('#timerSub'),
    timerTagText: $('#timerTagText'),
    timerTag: $('#timerTag'),
    timerMeta: $('#timerMeta'),
    cycleDots: $('#cycleDots'),
    ringProgress: $('#ringProgress'),
    startBtn: $('#startBtn'),
    startLabel: $('#startLabel'),
    startIcon: $('#startIcon'),
    resetBtn: $('#resetBtn'),
    skipBtn: $('#skipBtn'),
    modeTabs: $$('.mode-tab'),
    taskChip: $('#taskChip'),
    taskChipLabel: $('#taskChipLabel'),
    taskForm: $('#taskForm'),
    taskInput: $('#taskInput'),
    taskEstimate: $('#taskEstimate'),
    taskList: $('#taskList'),
    taskCount: $('#taskCount'),
    taskSummary: $('#taskSummary'),
    taskProgress: $('#taskProgress'),
    taskFootNote: $('#taskFootNote'),
    clearDoneBtn: $('#clearDoneBtn'),
    todayLabel: $('#todayLabel'),
    headerStreak: $('#headerStreak'),
    headerToday: $('#headerToday'),
    statTotal: $('#statTotal'),
    statSessions: $('#statSessions'),
    statStreak: $('#statStreak'),
    statBest: $('#statBest'),
    heatmapScroll: $('#heatmapScroll'),
    heatmapMonths: $('#heatmapMonths'),
    heatmapGrid: $('#heatmapGrid'),
    heatTooltip: $('#heatTooltip'),
    sessionList: $('#sessionList'),
    historyFoot: $('#historyFoot'),
    exportQuickBtn: $('#exportQuickBtn'),
    themeBtns: $$('.theme-btn'),
    soundBtn: $('#soundBtn'),
    soundPip: $('#soundPip'),
    settingsBtn: $('#settingsBtn'),
    immersiveBtn: $('#immersiveBtn'),
    immersiveIcon: $('#immersiveIcon'),
    immersiveHint: $('#immersiveHint'),
    drawer: $('#drawer'),
    drawerBackdrop: $('#drawerBackdrop'),
    drawerClose: $('#drawerClose'),
    drawerTabs: $$('.drawer-tab'),
    drawerPanels: $$('.drawer-panel'),
    setFocus: $('#setFocus'),
    setShort: $('#setShort'),
    setLong: $('#setLong'),
    setLongEvery: $('#setLongEvery'),
    setAutoBreak: $('#setAutoBreak'),
    setAutoFocus: $('#setAutoFocus'),
    setChime: $('#setChime'),
    setMotion: $('#setMotion'),
    masterVolume: $('#masterVolume'),
    masterVal: $('#masterVal'),
    masterMuteBtn: $('#masterMuteBtn'),
    masterMuteIcon: $('#masterMuteIcon'),
    mixer: $('#mixer'),
    dataStats: $('#dataStats'),
    exportBtn: $('#exportBtn'),
    importBtn: $('#importBtn'),
    importFile: $('#importFile'),
    resetBtnData: $('#resetBtnData'),
    confirmModal: $('#confirmModal'),
    cancelReset: $('#cancelReset'),
    confirmReset: $('#confirmReset'),
    toasts: $('#toasts'),
  };

  const BASE_TITLE = 'Focus Room — a quiet place to do deep work';
  const RING_CIRCUMFERENCE = 2 * Math.PI * 156;

  /* ── Timer ─────────────────────────────────────────────── */
  const timer = {
    mode: state.timer.mode,
    totalMs: 0,
    remainingMs: state.timer.remainingMs,
    cycle: state.timer.cycle,
    running: false,
    endAt: 0,
    interval: null,
    lastPersist: 0,
  };

  const modeLabel = (mode) => ({ focus: 'Focus', short: 'Short break', long: 'Long break' }[mode] || 'Focus');
  const durationFor = (mode) => {
    const mins = mode === 'focus' ? state.settings.focus : mode === 'short' ? state.settings.short : state.settings.long;
    return mins * 60000;
  };

  function initTimer() {
    timer.totalMs = durationFor(timer.mode);
    if (!Number.isFinite(timer.remainingMs) || timer.remainingMs <= 0 || timer.remainingMs > timer.totalMs) {
      timer.remainingMs = timer.totalMs;
    }
    els.ringProgress.style.strokeDasharray = String(RING_CIRCUMFERENCE);
    els.ringProgress.style.strokeDashoffset = String(RING_CIRCUMFERENCE);
    renderTimer();
  }

  function paintTimer() {
    const remaining = timer.running ? Math.max(0, timer.endAt - Date.now()) : timer.remainingMs;
    timer.remainingMs = remaining;
    const nextText = fmtClock(remaining);
    if (els.timerDisplay.textContent !== nextText) els.timerDisplay.textContent = nextText;

    const progress = timer.totalMs > 0 ? 1 - remaining / timer.totalMs : 0;
    els.ringProgress.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - progress));

    document.title = timer.running
      ? `${fmtClock(remaining)} · ${modeLabel(timer.mode)} — Focus Room`
      : BASE_TITLE;
  }

  function renderCycleDots() {
    const every = state.settings.longEvery;
    const done = Math.min(timer.cycle, every);
    const current = timer.mode === 'focus' && timer.cycle < every ? timer.cycle : -1;
    let html = '';
    for (let i = 0; i < every; i += 1) {
      const cls = i < done ? 'is-done' : i === current ? 'is-current' : '';
      html += `<span class="cycle-dot ${cls}"></span>`;
    }
    if (els.cycleDots.dataset.signature !== `${every}-${done}-${current}`) {
      els.cycleDots.dataset.signature = `${every}-${done}-${current}`;
      els.cycleDots.innerHTML = html;
    }
  }

  function renderTimer() {
    els.modeTabs.forEach((tab) => {
      const active = tab.dataset.mode === timer.mode;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    });

    els.timerKicker.textContent = timer.mode === 'focus' ? 'Deep work' : timer.mode === 'short' ? 'Short break' : 'Long break';

    if (timer.running) {
      els.timerSub.textContent = `Ends at ${fmtTimeOfDay(new Date(timer.endAt))}`;
    } else if (timer.mode === 'focus') {
      const round = Math.min(timer.cycle + 1, state.settings.longEvery);
      els.timerSub.textContent = `Round ${round} of ${state.settings.longEvery} · ${state.settings.focus} minutes`;
    } else if (timer.mode === 'short') {
      els.timerSub.textContent = `A ${state.settings.short} minute breather`;
    } else {
      els.timerSub.textContent = `A longer exhale · ${state.settings.long} minutes`;
    }

    const partial = timer.remainingMs < timer.totalMs - 800;
    els.timerPanel.classList.toggle('is-running', timer.running);
    const tag = timer.running ? (timer.mode === 'focus' ? 'In flow' : 'Resting') : partial ? 'Paused' : 'Ready';
    els.timerTagText.textContent = tag;

    let label;
    if (timer.running) label = 'Pause';
    else if (partial) label = timer.mode === 'focus' ? 'Resume focus' : 'Resume break';
    else label = timer.mode === 'focus' ? 'Start focus' : 'Start break';
    els.startLabel.textContent = label;
    els.startIcon.innerHTML = `<use href="${timer.running ? '#i-pause' : '#i-play'}"></use>`;

    renderCycleDots();
    paintTimer();
  }

  function syncTimerState() {
    state.timer = {
      mode: timer.mode,
      remainingMs: Math.round(Math.max(0, timer.remainingMs)),
      cycle: timer.cycle,
    };
  }

  function startTicking() {
    clearInterval(timer.interval);
    timer.interval = setInterval(tick, 200);
  }

  function clearTicking() {
    clearInterval(timer.interval);
    timer.interval = null;
  }

  function startTimer() {
    if (timer.running) return;
    AudioEngine.unlock();
    if (timer.remainingMs <= 0) timer.remainingMs = timer.totalMs;
    timer.endAt = Date.now() + timer.remainingMs;
    timer.running = true;
    startTicking();
    renderTimer();
    save();
  }

  function pauseTimer() {
    if (!timer.running) return;
    timer.remainingMs = Math.max(0, timer.endAt - Date.now());
    timer.running = false;
    clearTicking();
    renderTimer();
    syncTimerState();
    save();
  }

  function toggleTimer() {
    if (timer.running) pauseTimer();
    else startTimer();
  }

  function resetTimer() {
    clearTicking();
    timer.running = false;
    timer.remainingMs = timer.totalMs;
    renderTimer();
    syncTimerState();
    save();
  }

  function setTimerMode(mode, { autostart = false, announce = false } = {}) {
    if (!['focus', 'short', 'long'].includes(mode)) return;
    clearTicking();
    timer.running = false;
    timer.mode = mode;
    timer.totalMs = durationFor(mode);
    timer.remainingMs = timer.totalMs;
    timer.endAt = 0;
    renderTimer();
    syncTimerState();
    save();
    renderToday();
    if (announce) toast(`${modeLabel(mode)} ready`);
    if (autostart) {
      const expected = mode;
      setTimeout(() => {
        if (!timer.running && timer.mode === expected && timer.remainingMs === timer.totalMs) startTimer();
      }, 1100);
    }
  }

  function skipSession() {
    const finished = timer.mode;
    let next;
    if (finished === 'focus') {
      next = timer.cycle + 1 >= state.settings.longEvery ? 'long' : 'short';
    } else {
      if (finished === 'long') timer.cycle = 0;
      next = 'focus';
    }
    clearTicking();
    timer.running = false;
    setTimerMode(next);
    toast(`Skipped to ${modeLabel(next).toLowerCase()}`);
  }

  function tick() {
    if (!timer.running) return;
    const remaining = timer.endAt - Date.now();
    if (remaining <= 0) {
      timer.remainingMs = 0;
      completeTimer();
      return;
    }
    timer.remainingMs = remaining;
    paintTimer();
    if (Date.now() - timer.lastPersist > 8000) {
      timer.lastPersist = Date.now();
      syncTimerState();
      save();
    }
  }

  function celebrate() {
    if (state.settings.reduceMotion) return;
    els.timerPanel.classList.add('is-celebrating');
    setTimeout(() => els.timerPanel.classList.remove('is-celebrating'), 1400);
  }

  function completeTimer() {
    const finished = timer.mode;
    clearTicking();
    timer.running = false;
    timer.endAt = 0;
    timer.remainingMs = 0;
    AudioEngine.chime(finished === 'focus' ? 'focus' : 'break');

    if (finished === 'focus') {
      const finishedMinutes = Math.round(timer.totalMs / 60000) || state.settings.focus;
      logSession(finishedMinutes);
      timer.cycle = Math.min(timer.cycle + 1, state.settings.longEvery);
      const next = timer.cycle >= state.settings.longEvery ? 'long' : 'short';
      toast(`Session logged · ${finishedMinutes} minutes of deep work`);
      celebrate();
      setTimerMode(next, { autostart: state.settings.autoBreak });
      renderAll();
    } else {
      if (finished === 'long') timer.cycle = 0;
      toast(finished === 'long' ? 'Long break complete · a fresh set begins' : 'Break complete · ready when you are');
      setTimerMode('focus', { autostart: state.settings.autoFocus });
      renderAll();
    }
    syncTimerState();
    save();
  }

  function getActiveTask() {
    return state.tasks.find((t) => t.id === state.activeTaskId && !t.done) || null;
  }

  function logSession(minutes) {
    const task = getActiveTask();
    state.sessions.push({
      id: uid(),
      date: todayStr(),
      at: new Date().toISOString(),
      minutes,
      taskId: task ? task.id : null,
      taskTitle: task ? task.title : null,
    });
    if (task) task.pomos = (task.pomos || 0) + 1;
    save();
  }

  /* ── Tasks ─────────────────────────────────────────────── */
  const taskPomos = (t) => Math.max(0, Number(t.pomos) || 0);

  function visibleTasks() {
    const today = todayStr();
    return state.tasks
      .filter((t) => t.date === today)
      .sort((a, b) => {
        if (a.done !== b.done) return a.done ? 1 : -1;
        return new Date(a.createdAt) - new Date(b.createdAt);
      });
  }

  function carryOverTasks() {
    const today = todayStr();
    let changed = false;
    state.tasks.forEach((t) => {
      if (!t.done && t.date < today) {
        t.date = today;
        changed = true;
      }
    });
    if (changed) save();
  }

  function renderTasks() {
    const tasks = visibleTasks();
    const activeId = state.activeTaskId;
    const open = tasks.filter((t) => !t.done);
    const done = tasks.filter((t) => t.done);
    const total = tasks.length;
    const completed = done.length;
    const plannedRounds = open.reduce((sum, t) => sum + Math.max(0, t.estimate - taskPomos(t)), 0);

    els.taskCount.textContent = String(open.length);
    els.taskCount.title = `${open.length} open`;

    const pct = total ? Math.round((completed / total) * 100) : 0;
    els.taskProgress.style.width = `${pct}%`;

    if (!total) {
      els.taskSummary.textContent = 'Nothing planned yet. Add one small thing.';
    } else if (completed === total) {
      els.taskSummary.textContent = `All ${total} done. A clear desk, a clear mind.`;
    } else {
      els.taskSummary.textContent = `${completed} of ${total} complete · ${plannedRounds} round${plannedRounds === 1 ? '' : 's'} left`;
    }

    if (!tasks.length) {
      els.taskList.innerHTML = `
        <li class="task-empty">
          <span class="task-empty-icon"><svg><use href="#i-target"></use></svg></span>
          <p>What would make today feel good?</p>
          <span>Write down one intention above.</span>
        </li>`;
      els.taskFootNote.textContent = '';
      renderToday();
      return;
    }

    let html = '';
    let dividerAdded = false;
    tasks.forEach((t) => {
      if (t.done && !dividerAdded && open.length) {
        dividerAdded = true;
        html += `<li class="task-divider">Completed</li>`;
      }
      const isActive = t.id === activeId && !t.done;
      const pips = taskPomos(t);
      const meta = `${pips}/${t.estimate} round${t.estimate === 1 ? '' : 's'}`;
      html += `
        <li class="task-item ${t.done ? 'is-done' : ''} ${isActive ? 'is-active' : ''}" data-id="${t.id}">
          <button class="task-check" data-action="toggle" aria-pressed="${t.done}" aria-label="${t.done ? 'Mark as not done' : 'Mark as done'}">
            <svg><use href="#i-check"></use></svg>
          </button>
          <div class="task-body" data-action="select">
            <p class="task-title">${escapeHtml(t.title)}</p>
            <p class="task-meta">
              <span class="pomo-pill ${pips >= t.estimate ? 'is-complete' : ''}">${t.done ? 'done' : meta}</span>
              ${isActive ? '<span class="now-tag">focusing</span>' : ''}
            </p>
          </div>
          <button class="task-delete" data-action="delete" aria-label="Delete task" title="Delete">
            <svg><use href="#i-x"></use></svg>
          </button>
        </li>`;
    });
    els.taskList.innerHTML = html;

    els.taskFootNote.textContent = total
      ? `${completed}/${total} complete`
      : '';
    renderToday();
  }

  function addTask(title, estimate) {
    const text = String(title || '').trim();
    if (!text) return;
    const task = {
      id: uid(),
      title: text.slice(0, 120),
      estimate: clamp(Number(estimate) || 1, 1, 12),
      pomos: 0,
      done: false,
      date: todayStr(),
      createdAt: new Date().toISOString(),
    };
    state.tasks.push(task);
    if (!getActiveTask()) state.activeTaskId = task.id;
    save();
    renderTasks();
    AudioEngine.blip();
    toast('Added to today');
  }

  function toggleTask(id) {
    const task = state.tasks.find((t) => t.id === id);
    if (!task) return;
    task.done = !task.done;
    if (task.done && state.activeTaskId === id) state.activeTaskId = null;
    save();
    renderTasks();
    if (task.done) AudioEngine.blip();
  }

  function deleteTask(id) {
    const before = state.tasks.length;
    state.tasks = state.tasks.filter((t) => t.id !== id);
    if (state.activeTaskId === id) state.activeTaskId = null;
    if (state.tasks.length !== before) {
      save();
      renderTasks();
    }
  }

  function selectTask(id) {
    const task = state.tasks.find((t) => t.id === id);
    if (!task || task.done) return;
    state.activeTaskId = state.activeTaskId === id ? null : id;
    save();
    renderTasks();
    renderToday();
  }

  function renderToday() {
    const today = todayStr();
    const todaySessions = state.sessions.filter((s) => s.date === today);
    const todayMinutes = todaySessions.reduce((sum, s) => sum + s.minutes, 0);
    const streak = computeStreak();

    els.todayLabel.textContent = new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
    els.headerToday.textContent = `${fmtMinutes(todayMinutes)} today`;
    els.headerStreak.textContent = `${streak} day${streak === 1 ? '' : 's'} streak`;
    els.timerMeta.textContent = todaySessions.length
      ? `${todaySessions.length} session${todaySessions.length === 1 ? '' : 's'} · ${fmtMinutes(todayMinutes)}`
      : 'No sessions today';

    const active = getActiveTask();
    els.taskChip.classList.toggle('has-task', Boolean(active));
    els.taskChipLabel.textContent = active ? active.title : 'Choose a task';
    els.taskChip.title = active ? `Focusing on: ${active.title}` : 'Choose a task to focus on';
  }

  function computeStreak() {
    const days = new Set(state.sessions.map((s) => s.date));
    let cursor = startOfDay(new Date());
    if (!days.has(dateKey(cursor))) cursor = addDays(cursor, -1);
    let streak = 0;
    while (days.has(dateKey(cursor)) && streak < 5000) {
      streak += 1;
      cursor = addDays(cursor, -1);
    }
    return streak;
  }

  /* ── Aggregates ────────────────────────────────────────── */
  function minutesByDate() {
    const map = new Map();
    state.sessions.forEach((s) => {
      map.set(s.date, (map.get(s.date) || 0) + s.minutes);
    });
    return map;
  }

  function heatLevel(minutes) {
    if (!minutes) return 0;
    if (minutes < 25) return 1;
    if (minutes < 60) return 2;
    if (minutes < 120) return 3;
    return 4;
  }

  const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  let heatmapBuilt = false;

  function renderHeatmap() {
    const weeks = 53;
    const today = startOfDay(new Date());
    const todayKey = dateKey(today);
    const dow = (today.getDay() + 6) % 7;
    const lastMonday = addDays(today, -dow);
    const firstMonday = addDays(lastMonday, -(weeks - 1) * 7);
    const byDate = minutesByDate();

    let labels = '';
    let lastMonth = -1;
    for (let w = 0; w < weeks; w += 1) {
      const weekStart = addDays(firstMonday, w * 7);
      const month = weekStart.getMonth();
      if (month !== lastMonth) {
        labels += `<span class="hm-month" style="grid-column:${w + 1}">${MONTH_NAMES[month]}</span>`;
        lastMonth = month;
      }
    }
    els.heatmapMonths.innerHTML = labels;
    els.heatmapMonths.style.setProperty('--weeks', String(weeks));

    let cells = '';
    for (let i = 0; i < weeks * 7; i += 1) {
      const date = addDays(firstMonday, i);
      const key = dateKey(date);
      const minutes = byDate.get(key) || 0;
      const level = heatLevel(minutes);
      const future = date > today;
      const label = future
        ? `${key} · yet to come`
        : `${key} · ${minutes ? `${fmtMinutes(minutes)} focused` : 'no focus logged'}`;
      cells += `<div class="hm-cell${level ? ` l${level}` : ''}${key === todayKey ? ' is-today' : ''}${future ? ' is-future' : ''}" data-date="${key}" data-minutes="${minutes}" aria-label="${label}"></div>`;
    }
    els.heatmapGrid.innerHTML = cells;

    if (!heatmapBuilt) {
      heatmapBuilt = true;
      requestAnimationFrame(() => {
        if (els.heatmapScroll) els.heatmapScroll.scrollLeft = els.heatmapScroll.scrollWidth;
      });
    }
  }

  function renderStats() {
    const byDate = minutesByDate();
    const totalMinutes = state.sessions.reduce((sum, s) => sum + s.minutes, 0);
    const streak = computeStreak();
    let best = 0;
    byDate.forEach((mins) => { if (mins > best) best = mins; });

    els.statTotal.textContent = fmtMinutes(totalMinutes);
    els.statSessions.textContent = String(state.sessions.length);
    els.statStreak.textContent = String(streak);
    els.statBest.textContent = fmtMinutes(best);
    els.headerToday.textContent = `${fmtMinutes(byDate.get(todayStr()) || 0)} today`;
    els.headerStreak.textContent = `${streak} day${streak === 1 ? '' : 's'} streak`;

    els.historyFoot.textContent = state.sessions.length
      ? `${state.sessions.length} session${state.sessions.length === 1 ? '' : 's'} · ${fmtMinutes(totalMinutes)}`
      : 'No sessions yet';
  }

  function renderHistory() {
    const sessions = [...state.sessions]
      .sort((a, b) => new Date(b.at) - new Date(a.at))
      .slice(0, 8);

    if (!sessions.length) {
      els.sessionList.innerHTML = `
        <li class="session-empty">
          <div class="session-empty-rings"><span></span><span></span><span></span></div>
          <p>Your first completed session will land here. One quiet block is all it takes.</p>
        </li>`;
      return;
    }

    els.sessionList.innerHTML = sessions.map((s) => {
      const at = new Date(s.at);
      const title = s.taskTitle || 'Deep work session';
      return `
        <li class="session-item">
          <span class="session-badge">${Math.round(s.minutes)}m</span>
          <div class="session-info">
            <p class="session-title">${escapeHtml(title)}</p>
            <p class="session-meta">${relativeDay(s.date)} · ${fmtTimeOfDay(at)}</p>
          </div>
          <span class="session-kind">Focus</span>
        </li>`;
    }).join('');
  }

  function renderDataStats() {
    const totalMinutes = state.sessions.reduce((sum, s) => sum + s.minutes, 0);
    const days = new Set(state.sessions.map((s) => s.date)).size;
    const tasksDone = state.tasks.filter((t) => t.done).length;
    els.dataStats.innerHTML = `
      <div class="data-stat"><strong>${fmtMinutes(totalMinutes)}</strong><span>deep work</span></div>
      <div class="data-stat"><strong>${state.sessions.length}</strong><span>sessions</span></div>
      <div class="data-stat"><strong>${days}</strong><span>days active</span></div>
      <div class="data-stat"><strong>${tasksDone}</strong><span>tasks done</span></div>`;
  }

  function renderAll() {
    renderTasks();
    renderHeatmap();
    renderHistory();
    renderStats();
    renderDataStats();
    renderToday();
  }

  /* ── Heatmap tooltip ───────────────────────────────────── */
  function showHeatTooltip(cell) {
    const tip = els.heatTooltip;
    const key = cell.dataset.date;
    const minutes = Number(cell.dataset.minutes) || 0;
    const date = parseKey(key);
    const isFuture = cell.classList.contains('is-future');
    const dateText = date.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
    tip.textContent = isFuture
      ? `${dateText} · yet to come`
      : `${dateText} · ${minutes ? `${fmtMinutes(minutes)} focused` : 'a quiet day'}`;
    tip.classList.add('is-visible');
    const rect = cell.getBoundingClientRect();
    const half = Math.min(tip.offsetWidth / 2, (window.innerWidth - 24) / 2);
    const x = clamp(rect.left + rect.width / 2, half + 12, window.innerWidth - half - 12);
    tip.style.left = `${x}px`;
    tip.style.top = `${rect.top - 4}px`;
  }

  function hideHeatTooltip() {
    els.heatTooltip.classList.remove('is-visible');
  }

  /* ── Toast ─────────────────────────────────────────────── */
  function toast(message) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    els.toasts.appendChild(el);
    while (els.toasts.children.length > 3) {
      els.toasts.firstElementChild.remove();
    }
    setTimeout(() => {
      el.classList.add('is-leaving');
      setTimeout(() => el.remove(), 380);
    }, 3200);
  }

  /* ── Theme ─────────────────────────────────────────────── */
  const THEME_COLORS = { cozy: '#16100d', rainy: '#08111c', forest: '#0a1510', minimal: '#f2efe9' };

  function applyTheme(theme, { silent = true } = {}) {
    const next = ['cozy', 'rainy', 'forest', 'minimal'].includes(theme) ? theme : 'cozy';
    state.theme = next;
    document.body.dataset.theme = next;
    els.metaTheme.setAttribute('content', THEME_COLORS[next]);
    els.themeBtns.forEach((btn) => {
      const on = btn.dataset.themeChoice === next;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    save();
    if (!silent) {
      const label = next.charAt(0).toUpperCase() + next.slice(1);
      toast(`${label} room`);
    }
  }

  function cycleTheme() {
    const order = ['cozy', 'rainy', 'forest', 'minimal'];
    const idx = order.indexOf(state.theme);
    applyTheme(order[(idx + 1) % order.length], { silent: false });
    AudioEngine.blip();
  }

  /* ── Sound UI ──────────────────────────────────────────── */
  const lastSoundVolume = { rain: 45, fire: 45, forest: 45, waves: 45, cafe: 35, pad: 25 };

  function buildMixerUI() {
    els.mixer.innerHTML = SOUNDS.map((sound) => `
      <div class="mixer-row">
        <button class="mixer-icon" data-sound-toggle="${sound.id}" aria-label="Toggle ${sound.name}" aria-pressed="false">
          <svg><use href="#${sound.icon}"></use></svg>
        </button>
        <div class="mixer-main">
          <div class="mixer-top">
            <span class="mixer-name">${sound.name}</span>
            <span class="mixer-status" data-sound-status="${sound.id}">off</span>
          </div>
          <input class="range" type="range" min="0" max="100" step="1" value="${state.volumes[sound.id] || 0}" data-sound-slider="${sound.id}" aria-label="${sound.name} volume" />
        </div>
      </div>`).join('');
  }

  function setRangeFill(input, value) {
    if (!input) return;
    input.style.setProperty('--fill', `${clamp(value, 0, 100)}%`);
  }

  function refreshSoundUI() {
    SOUNDS.forEach((sound) => {
      const volume = state.volumes[sound.id] || 0;
      const slider = els.mixer.querySelector(`[data-sound-slider="${sound.id}"]`);
      const status = els.mixer.querySelector(`[data-sound-status="${sound.id}"]`);
      const button = els.mixer.querySelector(`[data-sound-toggle="${sound.id}"]`);
      if (slider) {
        slider.value = String(volume);
        setRangeFill(slider, volume);
      }
      if (status) {
        status.textContent = volume > 0 ? (state.muted ? 'muted' : 'on') : 'off';
        status.classList.toggle('is-on', volume > 0 && !state.muted);
      }
      if (button) {
        button.classList.toggle('is-on', volume > 0);
        button.setAttribute('aria-pressed', String(volume > 0));
      }
    });

    els.masterVolume.value = String(state.master);
    setRangeFill(els.masterVolume, state.master);
    els.masterVal.textContent = `${state.master}%`;
    els.masterMuteIcon.innerHTML = `<use href="#${state.muted ? 'i-volume-x' : 'i-volume'}"></use>`;
    els.masterMuteBtn.setAttribute('aria-label', state.muted ? 'Unmute all sounds' : 'Mute all sounds');
    els.masterMuteBtn.classList.toggle('is-on', !state.muted && Object.values(state.volumes).some((v) => v > 0));
    els.soundBtn.querySelector('use').setAttribute('href', state.muted ? '#i-volume-x' : '#i-volume');
    const anySound = !state.muted && state.master > 0 && Object.values(state.volumes).some((v) => v > 0);
    els.soundPip.classList.toggle('is-on', anySound);
  }

  function setSoundVolume(id, value) {
    state.volumes[id] = clamp(Math.round(value), 0, 100);
    if (state.volumes[id] > 0 && state.muted) state.muted = false;
    if (state.volumes[id] > 0) lastSoundVolume[id] = state.volumes[id];
    AudioEngine.unlock();
    AudioEngine.sync();
    refreshSoundUI();
    save();
  }

  function toggleSound(id) {
    const current = state.volumes[id] || 0;
    const next = current > 0 ? 0 : (lastSoundVolume[id] || 40);
    setSoundVolume(id, next);
  }

  function toggleMute() {
    state.muted = !state.muted;
    AudioEngine.unlock();
    AudioEngine.sync();
    refreshSoundUI();
    save();
    toast(state.muted ? 'Sound muted' : 'Sound on');
  }

  function applySoundPreset(name) {
    const preset = SOUND_PRESETS[name];
    if (!preset) return;
    state.volumes = { ...preset };
    state.muted = false;
    Object.entries(lastSoundVolume).forEach(([k, v]) => { if (preset[k] > 0) lastSoundVolume[k] = preset[k]; });
    AudioEngine.unlock();
    AudioEngine.sync();
    refreshSoundUI();
    save();
    const labels = { rainy: 'Rainy window', cabin: 'Cabin fire', forest: 'Forest morning', silence: 'Silence' };
    toast(`${labels[name]} soundscape`);
  }

  /* ── Settings UI ───────────────────────────────────────── */
  function syncSettingsUI() {
    els.setFocus.value = String(state.settings.focus);
    els.setShort.value = String(state.settings.short);
    els.setLong.value = String(state.settings.long);
    els.setLongEvery.value = String(state.settings.longEvery);
    els.setAutoBreak.checked = state.settings.autoBreak;
    els.setAutoFocus.checked = state.settings.autoFocus;
    els.setChime.checked = state.settings.chime;
    els.setMotion.checked = state.settings.reduceMotion;
    document.body.classList.toggle('reduce-motion', state.settings.reduceMotion);
  }

  function updateNumberSetting(key, raw, min, max) {
    const parsed = Number(raw);
    const value = clamp(Number.isFinite(parsed) ? Math.round(parsed) : state.settings[key], min, max);
    state.settings[key] = value;
    const inputMap = { focus: els.setFocus, short: els.setShort, long: els.setLong, longEvery: els.setLongEvery };
    if (inputMap[key]) inputMap[key].value = String(value);
    if (key === 'longEvery') timer.cycle = Math.min(timer.cycle, value);
    if (!timer.running && key === timer.mode) {
      timer.totalMs = durationFor(timer.mode);
      timer.remainingMs = timer.totalMs;
    }
    if (!timer.running) syncTimerState();
    renderTimer();
    renderToday();
    save();
  }

  function applyPreset(name) {
    const presets = {
      classic: { focus: 25, short: 5, long: 15, longEvery: 4 },
      deep: { focus: 50, short: 10, long: 25, longEvery: 3 },
      sprint: { focus: 15, short: 3, long: 20, longEvery: 4 },
    };
    const preset = presets[name];
    if (!preset) return;
    Object.assign(state.settings, preset);
    syncSettingsUI();
    if (!timer.running) {
      timer.cycle = 0;
      timer.mode = 'focus';
      timer.totalMs = durationFor('focus');
      timer.remainingMs = timer.totalMs;
      syncTimerState();
      renderTimer();
    }
    renderToday();
    save();
    toast(timer.running ? 'Rhythm updated · applies next session' : 'Focus rhythm updated');
  }

  /* ── Drawer ────────────────────────────────────────────── */
  let lastFocused = null;

  function setDrawerTab(name) {
    els.drawerTabs.forEach((tab) => {
      const active = tab.dataset.drawerTab === name;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    els.drawerPanels.forEach((panel) => {
      panel.classList.toggle('is-active', panel.dataset.drawerPanel === name);
    });
    els.drawer.querySelector('.drawer-body').scrollTop = 0;
  }

  function openDrawer(tab = 'timer') {
    lastFocused = document.activeElement;
    setDrawerTab(tab);
    els.drawer.classList.add('is-open');
    els.drawerBackdrop.classList.add('is-open');
    els.drawer.setAttribute('aria-hidden', 'false');
    document.body.classList.add('drawer-open');
    setTimeout(() => els.drawerClose.focus({ preventScroll: true }), 320);
    refreshSoundUI();
  }

  function closeDrawer() {
    els.drawer.classList.remove('is-open');
    els.drawerBackdrop.classList.remove('is-open');
    els.drawer.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('drawer-open');
    if (lastFocused && typeof lastFocused.focus === 'function') {
      lastFocused.focus({ preventScroll: true });
    }
    lastFocused = null;
  }

  /* ── Data ──────────────────────────────────────────────── */
  let suppressUnloadSave = false;

  function exportData() {
    if (timer.running) timer.remainingMs = Math.max(0, timer.endAt - Date.now());
    syncTimerState();
    const payload = {
      app: 'Focus Room',
      exportedAt: new Date().toISOString(),
      ...state,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `focus-room-${todayStr()}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
    toast('Your room has been exported');
  }

  function importData(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const cleaned = sanitizeState(parsed);
        if (!cleaned || (!parsed.tasks && !parsed.sessions && !parsed.settings)) {
          throw new Error('Unrecognized file');
        }
        suppressUnloadSave = true;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned));
        window.location.reload();
      } catch (err) {
        console.warn('[Focus Room] Import failed.', err);
        toast('That file was not a Focus Room export');
      }
    };
    reader.onerror = () => toast('Could not read that file');
    reader.readAsText(file);
  }

  function openResetModal() {
    els.confirmModal.hidden = false;
    els.cancelReset.focus({ preventScroll: true });
  }

  function closeResetModal() {
    els.confirmModal.hidden = true;
  }

  function resetEverything() {
    suppressUnloadSave = true;
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* noop */ }
    window.location.reload();
  }

  /* ── Immersive mode ────────────────────────────────────── */
  function setImmersive(on) {
    const next = typeof on === 'boolean' ? on : !document.body.classList.contains('immersive');
    document.body.classList.toggle('immersive', next);
    els.immersiveIcon.innerHTML = `<use href="#${next ? 'i-collapse' : 'i-expand'}"></use>`;
    els.immersiveBtn.setAttribute('aria-label', next ? 'Leave focus view' : 'Enter focus view');
    if (next) {
      if (els.drawer.classList.contains('is-open')) closeDrawer();
      toast('Focus view · press Esc to leave');
    }
    paintTimer();
  }

  /* ── Particles ─────────────────────────────────────────── */
  function seedParticles() {
    const rand = (min, max) => min + Math.random() * (max - min);
    const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

    const make = (containerName, className, count, style) => {
      const root = document.querySelector(`[data-particles="${containerName}"]`);
      if (!root) return;
      const frag = document.createDocumentFragment();
      for (let i = 0; i < count; i += 1) {
        const el = document.createElement('span');
        el.className = className;
        const vars = style(i);
        Object.entries(vars).forEach(([k, v]) => el.style.setProperty(k, v));
        frag.appendChild(el);
      }
      root.appendChild(frag);
    };

    make('embers', 'ember', 22, () => ({
      '--x': `${rand(2, 30)}%`,
      '--y': `${rand(0, 16)}%`,
      '--s': `${rand(1.5, 3.6)}px`,
      '--d': `${rand(9, 20)}s`,
      '--delay': `-${rand(0, 20)}s`,
      '--drift': `${rand(10, 90)}px`,
      '--op': `${rand(0.35, 0.9).toFixed(2)}`,
    }));

    make('rain', 'rain-drop', 78, () => ({
      '--x': `${rand(-4, 104)}%`,
      '--len': `${rand(45, 130)}px`,
      '--d': `${rand(0.75, 1.5).toFixed(2)}s`,
      '--delay': `-${rand(0, 2)}s`,
      '--op': rand(0.18, 0.55).toFixed(2),
    }));

    make('fireflies', 'firefly', 18, () => ({
      '--x': `${rand(8, 94)}%`,
      '--y': `${rand(30, 88)}%`,
      '--s': `${rand(2, 4.5).toFixed(1)}px`,
      '--d': `${rand(9, 22)}s`,
      '--delay': `-${rand(0, 18)}s`,
      '--dx': `${rand(-70, 70)}px`,
      '--dy': `${rand(-60, 30)}px`,
    }));

    make('leaves', 'leaf', 8, () => ({
      '--x': `${rand(4, 96)}%`,
      '--s': `${rand(6, 12)}px`,
      '--d': `${rand(16, 28)}s`,
      '--delay': `-${rand(0, 26)}s`,
      '--drift': pick([rand(-160, -50), rand(50, 180)]).toFixed(0) + 'px',
    }));

    make('dust', 'dust-mote', 26, () => ({
      '--x': `${rand(4, 96)}%`,
      '--y': `${rand(14, 92)}%`,
      '--s': `${rand(1, 3).toFixed(1)}px`,
      '--d': `${rand(14, 30)}s`,
      '--delay': `-${rand(0, 28)}s`,
      '--dx': `${rand(-30, 30)}px`,
    }));
  }

  /* ── Events ────────────────────────────────────────────── */
  let lastJourneyDay = todayStr();

  function bindEvents() {
    /* theme */
    els.themeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        applyTheme(btn.dataset.themeChoice, { silent: false });
        AudioEngine.blip();
      });
    });

    /* timer */
    els.startBtn.addEventListener('click', toggleTimer);
    els.resetBtn.addEventListener('click', resetTimer);
    els.skipBtn.addEventListener('click', skipSession);
    els.modeTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        const mode = tab.dataset.mode;
        if (mode === timer.mode) return;
        if (mode === 'focus' && timer.cycle >= state.settings.longEvery) timer.cycle = 0;
        setTimerMode(mode);
      });
    });

    /* tasks */
    els.taskForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = els.taskInput.value.trim();
      if (!title) {
        els.taskInput.focus();
        return;
      }
      addTask(title, Number(els.taskEstimate.value));
      els.taskInput.value = '';
      els.taskInput.focus();
    });

    els.taskList.addEventListener('click', (e) => {
      const actionEl = e.target.closest('[data-action]');
      const item = e.target.closest('.task-item');
      if (!item) return;
      const id = item.dataset.id;
      const action = actionEl ? actionEl.dataset.action : 'select';
      if (action === 'toggle') toggleTask(id);
      else if (action === 'delete') deleteTask(id);
      else selectTask(id);
    });

    els.clearDoneBtn.addEventListener('click', () => {
      const completed = state.tasks.filter((t) => t.done).length;
      if (!completed) {
        toast('Nothing completed yet');
        return;
      }
      state.tasks = state.tasks.filter((t) => !t.done);
      save();
      renderTasks();
      toast(`Cleared ${completed} completed task${completed === 1 ? '' : 's'}`);
    });

    els.taskChip.addEventListener('click', () => {
      const panel = $('.tasks-panel');
      if (panel) panel.scrollIntoView({ behavior: state.settings.reduceMotion ? 'auto' : 'smooth', block: 'center' });
      setTimeout(() => {
        try { els.taskInput.focus({ preventScroll: true }); } catch (e) { /* noop */ }
      }, 380);
    });

    /* drawer */
    els.settingsBtn.addEventListener('click', () => openDrawer('timer'));
    els.soundBtn.addEventListener('click', () => {
      if (!AudioEngine.supported) toast('This browser does not support live audio');
      openDrawer('sound');
    });
    els.drawerClose.addEventListener('click', closeDrawer);
    els.drawerBackdrop.addEventListener('click', closeDrawer);
    els.drawerTabs.forEach((tab) => {
      tab.addEventListener('click', () => setDrawerTab(tab.dataset.drawerTab));
    });

    /* timer settings */
    [['focus', els.setFocus, 1, 120], ['short', els.setShort, 1, 30], ['long', els.setLong, 5, 60], ['longEvery', els.setLongEvery, 2, 8]]
      .forEach(([key, input, min, max]) => {
        input.addEventListener('change', () => updateNumberSetting(key, input.value, min, max));
      });

    els.setAutoBreak.addEventListener('change', () => {
      state.settings.autoBreak = els.setAutoBreak.checked;
      save();
    });
    els.setAutoFocus.addEventListener('change', () => {
      state.settings.autoFocus = els.setAutoFocus.checked;
      save();
    });
    els.setChime.addEventListener('change', () => {
      state.settings.chime = els.setChime.checked;
      save();
      if (state.settings.chime) AudioEngine.chime('break');
    });
    els.setMotion.addEventListener('change', () => {
      state.settings.reduceMotion = els.setMotion.checked;
      document.body.classList.toggle('reduce-motion', state.settings.reduceMotion);
      save();
      toast(state.settings.reduceMotion ? 'Motion reduced' : 'Motion restored');
    });
    $$('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
    });

    /* sound */
    els.mixer.addEventListener('input', (e) => {
      const slider = e.target.closest('[data-sound-slider]');
      if (!slider) return;
      setSoundVolume(slider.dataset.soundSlider, Number(slider.value));
    });
    els.mixer.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-sound-toggle]');
      if (!btn) return;
      toggleSound(btn.dataset.soundToggle);
    });
    els.masterVolume.addEventListener('input', () => {
      state.master = clamp(Number(els.masterVolume.value) || 0, 0, 100);
      if (state.master > 0 && state.muted) state.muted = false;
      setRangeFill(els.masterVolume, state.master);
      els.masterVal.textContent = `${state.master}%`;
      AudioEngine.unlock();
      AudioEngine.sync();
      refreshSoundUI();
      save();
    });
    els.masterMuteBtn.addEventListener('click', toggleMute);
    $$('[data-sound-preset]').forEach((btn) => {
      btn.addEventListener('click', () => applySoundPreset(btn.dataset.soundPreset));
    });

    /* data */
    els.exportBtn.addEventListener('click', exportData);
    els.exportQuickBtn.addEventListener('click', exportData);
    els.importBtn.addEventListener('click', () => els.importFile.click());
    els.importFile.addEventListener('change', () => {
      const file = els.importFile.files && els.importFile.files[0];
      if (file) importData(file);
      els.importFile.value = '';
    });
    els.resetBtnData.addEventListener('click', openResetModal);
    els.cancelReset.addEventListener('click', closeResetModal);
    els.confirmReset.addEventListener('click', resetEverything);
    els.confirmModal.addEventListener('click', (e) => {
      if (e.target === els.confirmModal) closeResetModal();
    });

    /* immersive */
    els.immersiveBtn.addEventListener('click', () => setImmersive());
    els.immersiveHint.addEventListener('click', () => setImmersive(false));

    /* heatmap tooltip */
    els.heatmapGrid.addEventListener('pointerover', (e) => {
      const cell = e.target.closest('.hm-cell');
      if (cell) showHeatTooltip(cell);
    });
    els.heatmapGrid.addEventListener('pointerout', (e) => {
      const cell = e.target.closest('.hm-cell');
      const to = e.relatedTarget;
      if (cell && (!to || !to.closest || !to.closest('.hm-cell'))) hideHeatTooltip();
    });
    els.heatmapScroll.addEventListener('scroll', hideHeatTooltip, { passive: true });
    window.addEventListener('resize', hideHeatTooltip);

    /* keyboard */
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!els.confirmModal.hidden) { closeResetModal(); return; }
        if (els.drawer.classList.contains('is-open')) { closeDrawer(); return; }
        if (document.body.classList.contains('immersive')) { setImmersive(false); return; }
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target;
      const typing = target && (
        target.tagName === 'INPUT' ||
        target.tagName === 'SELECT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable
      );
      if (typing) return;
      if (!els.confirmModal.hidden) return;

      const key = e.key.toLowerCase();
      if (e.code === 'Space') {
        e.preventDefault();
        toggleTimer();
      } else if (key === 'r') {
        e.preventDefault();
        resetTimer();
      } else if (key === 's') {
        e.preventDefault();
        skipSession();
      } else if (key === 'f') {
        e.preventDefault();
        setImmersive();
      } else if (key === 'm') {
        e.preventDefault();
        toggleMute();
      } else if (key === 't') {
        e.preventDefault();
        cycleTheme();
      } else if (['1', '2', '3'].includes(e.key)) {
        e.preventDefault();
        const modes = ['focus', 'short', 'long'];
        const next = modes[Number(e.key) - 1];
        if (next !== timer.mode) setTimerMode(next);
      }
    });

    /* audio unlock on first gesture */
    let unlockedOnce = false;
    const firstInteraction = () => {
      const started = AudioEngine.unlock();
      if (started && !unlockedOnce) {
        unlockedOnce = true;
        const anySound = !state.muted && Object.values(state.volumes).some((v) => v > 0);
        if (anySound) setTimeout(() => toast('Ambient sound on · fine-tune it in Sound'), 900);
      }
      document.removeEventListener('pointerdown', firstInteraction);
      document.removeEventListener('keydown', firstInteraction);
    };
    document.addEventListener('pointerdown', firstInteraction);
    document.addEventListener('keydown', firstInteraction);

    /* lifecycle */
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        if (timer.running) timer.remainingMs = Math.max(0, timer.endAt - Date.now());
        syncTimerState();
        save();
      } else if (timer.running) {
        tick();
      }
    });

    window.addEventListener('beforeunload', () => {
      if (suppressUnloadSave) return;
      if (timer.running) timer.remainingMs = Math.max(0, timer.endAt - Date.now());
      syncTimerState();
      save(true);
    });

    setInterval(() => {
      const now = todayStr();
      if (now !== lastJourneyDay) {
        lastJourneyDay = now;
        carryOverTasks();
        renderAll();
        toast('A new day · fresh intentions');
      }
    }, 60000);
  }

  /* ── Boot ──────────────────────────────────────────────── */
  function init() {
    document.body.classList.toggle('reduce-motion', state.settings.reduceMotion);
    applyTheme(state.theme);
    buildMixerUI();
    refreshSoundUI();
    syncSettingsUI();
    carryOverTasks();
    initTimer();
    renderAll();
    seedParticles();
    bindEvents();
    setImmersive(false);
    save(true);
  }

  init();
})();



