/* Rizchess: UI, mode permainan, multiplayer Supabase. */
(function () {
  'use strict';
  var E = window.ChessEngine;
  var CFG = window.CHESS_CONFIG || {};
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var WHITE = 1, BLACK = -1;

  /* ============================== util ============================== */
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem('chess.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('chess.' + k, JSON.stringify(v)); } catch (e) { } },
    del: function (k) { try { localStorage.removeItem('chess.' + k); } catch (e) { } }
  };
  function uid() {
    try { if (crypto.randomUUID) return crypto.randomUUID(); } catch (e) { }
    var s = ''; for (var i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16); return s;
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var toastT;
  function toast(msg, err) {
    var t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (err ? ' err' : '');
    clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('show'); }, err ? 4200 : 2600);
  }
  function fmtTime(ms, countUp) {
    if (ms < 0) ms = 0;
    var s = Math.ceil(ms / 1000);
    if (!countUp && ms < 10000 && ms > 0) return '0:' + (ms / 1000).toFixed(1).padStart(4, '0');
    if (countUp) s = Math.floor(ms / 1000);
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(x).padStart(2, '0');
  }
  var AVATARS = ['avatar_01_amazon_white_evolusi', 'avatar_02_amazon_black_evolusi', 'avatar_03_king_white', 'avatar_04_queen_black', 'avatar_05_rook_white', 'avatar_06_bishop_black', 'avatar_07_knight_white', 'avatar_08_pawn_black', 'avatar_09_amazon_white_awal', 'avatar_10_amazon_black_awal', 'avatar_11_queen_white', 'avatar_12_knight_black'];
  function avatarUrl(i) { i = Math.max(1, Math.min(12, i | 0 || 1)); return 'assets/a/' + AVATARS[i - 1] + '.webp'; }
  var PIECE_CODE = { 1: 'p', 2: 'n', 3: 'b', 4: 'r', 5: 'q', 6: 'k', 7: 'a', 8: 'e' };
  function pieceUrl(p) { return 'assets/p/' + (p > 0 ? 'w' : 'b') + PIECE_CODE[Math.abs(p)] + '.webp'; }
  var REASONS = {
    checkmate: 'Skakmat', stalemate: 'Stalemate (pat)', insufficient: 'Materi tidak cukup', repetition: 'Pengulangan posisi 3×',
    fifty: 'Aturan 50 langkah', timeout: 'Waktu habis', resign: 'Menyerah', agreement: 'Kesepakatan remis',
    abandon: 'Lawan meninggalkan pertandingan', dispute: 'Hasil dibatalkan (data tidak sinkron)'
  };
  var ERRORS = {
    ROOM_NOT_FOUND: 'Room tidak ditemukan atau sudah kedaluwarsa.', ROOM_FULL: 'Room sudah penuh.',
    NOT_PARTICIPANT: 'Kamu bukan peserta room ini.', NO_PLAYER: 'Profil belum terdaftar di server. Coba lagi.',
    BAD_ID: 'ID pemain tidak valid.', NO_REMATCH_RANKED: 'Ranked tidak punya rematch.'
  };
  function errMsg(e) {
    var c = e && (e.code || e.message);
    if (ERRORS[c]) return ERRORS[c];
    if (e && e.message && /fetch|network|Failed|timeout/i.test(e.message)) return 'Koneksi bermasalah. Periksa internetmu.';
    return 'Terjadi kesalahan' + (c ? ' (' + c + ')' : '') + '.';
  }

  /* ============================== pengaturan ============================== */
  var settings = Object.assign({ sound: true, hints: true, anim: true, vib: true }, store.get('settings', {}));
  function applySettings() {
    document.body.classList.toggle('noanim', !settings.anim);
    $('#set-sound').checked = settings.sound; $('#set-hints').checked = settings.hints;
    $('#set-anim').checked = settings.anim; $('#set-vib').checked = settings.vib;
  }

  /* ============================== suara (WebAudio, tanpa file) ============================== */
  var sfx = (function () {
    var ctx = null;
    function ac() {
      if (!settings.sound) return null;
      if (!ctx) { var C = window.AudioContext || window.webkitAudioContext; if (!C) return null; try { ctx = new C(); } catch (e) { return null; } }
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    }
    function tone(c, f, t, d, type, g, f2) {
      var o = c.createOscillator(), v = c.createGain();
      o.type = type || 'sine'; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
      v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(g || 0.15, t + 0.008); v.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(v); v.connect(c.destination); o.start(t); o.stop(t + d + 0.02);
    }
    function noise(c, t, d, g, freq) {
      var n = Math.floor(c.sampleRate * d), b = c.createBuffer(1, n, c.sampleRate), a = b.getChannelData(0);
      for (var i = 0; i < n; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / n);
      var s = c.createBufferSource(), f = c.createBiquadFilter(), v = c.createGain();
      s.buffer = b; f.type = 'bandpass'; f.frequency.value = freq || 1800; v.gain.value = g || 0.3;
      s.connect(f); f.connect(v); v.connect(c.destination); s.start(t);
    }
    var S = {
      move: function (c, t) { tone(c, 220, t, 0.07, 'triangle', 0.22, 110); noise(c, t, 0.05, 0.25, 900); },
      capture: function (c, t) { noise(c, t, 0.14, 0.55, 1400); tone(c, 160, t, 0.14, 'sawtooth', 0.14, 70); },
      castle: function (c, t) { S.move(c, t); S.move(c, t + 0.11); },
      check: function (c, t) { tone(c, 880, t, 0.12, 'square', 0.07); tone(c, 660, t + 0.1, 0.18, 'square', 0.07); },
      evolve: function (c, t) { [392, 523, 659, 784, 1047].forEach(function (f, i) { tone(c, f, t + i * 0.07, 0.3, 'triangle', 0.12); }); },
      promote: function (c, t) { [523, 659, 784].forEach(function (f, i) { tone(c, f, t + i * 0.06, 0.2, 'triangle', 0.12); }); },
      win: function (c, t) { [523, 659, 784, 1047].forEach(function (f, i) { tone(c, f, t + i * 0.12, 0.35, 'triangle', 0.15); }); },
      lose: function (c, t) { [392, 330, 262, 196].forEach(function (f, i) { tone(c, f, t + i * 0.16, 0.4, 'sine', 0.15); }); },
      draw: function (c, t) { tone(c, 440, t, 0.3, 'sine', 0.12); tone(c, 440, t + 0.25, 0.3, 'sine', 0.12); },
      tick: function (c, t) { tone(c, 1200, t, 0.04, 'square', 0.04); },
      notify: function (c, t) { tone(c, 660, t, 0.12, 'sine', 0.14); tone(c, 990, t + 0.1, 0.2, 'sine', 0.14); }
    };
    return { play: function (n) { var c = ac(); if (c && S[n]) { try { S[n](c, c.currentTime + 0.001); } catch (e) { } } }, unlock: function () { ac(); } };
  })();
  function vibrate(ms) { if (settings.vib && navigator.vibrate) try { navigator.vibrate(ms); } catch (e) { } }

  /* ============================== sprite (efek animasi dari aset) ============================== */
  var SPR = {
    capture: { u: 'assets/fx/capture.webp', n: 12, c: 4, r: 3, fps: 24 },
    dust: { u: 'assets/fx/dust.webp', n: 8, c: 4, r: 2, fps: 20 },
    evolve_w: { u: 'assets/fx/evolve_w.webp', n: 24, c: 6, r: 4, fps: 24 },
    evolve_b: { u: 'assets/fx/evolve_b.webp', n: 24, c: 6, r: 4, fps: 24 },
    loading: { u: 'assets/fx/loading.webp', n: 24, c: 6, r: 4, fps: 24 }
  };
  function playSprite(el, key, loop) {
    var d = SPR[key], raf = 0, stopped = false, t0 = performance.now();
    el.style.backgroundImage = 'url(' + d.u + ')'; el.style.backgroundRepeat = 'no-repeat';
    el.style.backgroundSize = (d.c * 100) + '% ' + (d.r * 100) + '%';
    function show(i) {
      var cx = i % d.c, cy = Math.floor(i / d.c);
      el.style.backgroundPosition = (d.c > 1 ? cx / (d.c - 1) * 100 : 0) + '% ' + (d.r > 1 ? cy / (d.r - 1) * 100 : 0) + '%';
    }
    show(0);
    var p = new Promise(function (res) {
      (function tick(now) {
        if (stopped) return res();
        var i = Math.floor((now - t0) / 1000 * d.fps);
        if (!loop && i >= d.n) return res();
        show(i % d.n); raf = requestAnimationFrame(tick);
      })(t0);
    });
    p.stop = function () { stopped = true; cancelAnimationFrame(raf); };
    return p;
  }

  /* ============================== jaringan: Supabase ============================== */
  var Net = {
    client: null, configured: false, ok: false, ready: false,
    init: function () {
      this.configured = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY);
      if (this.configured && window.supabase && window.supabase.createClient) {
        try {
          this.client = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
            auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
            realtime: { params: { eventsPerSecond: 12 } }
          });
        } catch (e) { this.client = null; }
      }
    },
    available: function () { return !!this.client; },
    rpc: function (fn, args) {
      var self = this;
      if (!this.client) return Promise.reject(Object.assign(new Error('NO_SERVER'), { code: 'NO_SERVER' }));
      return this.client.rpc(fn, args).then(function (r) {
        if (r.error) { var e = new Error(r.error.message || 'RPC'); e.code = (r.error.message || '').trim(); throw e; }
        self.setOk(true); return r.data;
      }, function (e) { self.setOk(false); throw e; });
    },
    rpcP: function (fn, args) { // dengan auto-daftar profil bila server belum mengenal pemain
      var self = this;
      return this.rpc(fn, args).catch(function (e) {
        if (e.code === 'NO_PLAYER') return Profile.pushServer().then(function () { return self.rpc(fn, args); });
        throw e;
      });
    },
    setOk: function (v) { if (this.ok !== v) { this.ok = v; UI.netPill(); } }
  };

  /* ============================== profil ============================== */
  var Profile = {
    id: store.get('pid', null), name: store.get('name', null), avatar: store.get('avatar', 0), elo: 1200,
    ranked: 0, wins: 0, losses: 0, draws: 0, casual: 0, rank: null,
    local: store.get('practice', { w: 0, l: 0, d: 0 }),
    init: function () {
      if (!this.id) { this.id = uid(); store.set('pid', this.id); }
      if (!this.name) { this.name = 'Pemain' + (1000 + Math.floor(Math.random() * 9000)); store.set('name', this.name); }
      if (!this.avatar) { var pool = [3, 4, 5, 6, 7, 8, 11, 12]; this.avatar = pool[Math.floor(Math.random() * pool.length)]; store.set('avatar', this.avatar); }
    },
    apply: function (d) {
      if (!d) return;
      this.elo = d.elo; this.ranked = d.ranked_games; this.wins = d.wins; this.losses = d.losses; this.draws = d.draws;
      this.casual = d.casual_games; this.rank = d.rank;
    },
    pushServer: function () {
      var self = this;
      if (!Net.available()) return Promise.resolve(null);
      return Net.rpc('chess_upsert_player', { p_id: this.id, p_name: this.name, p_avatar: this.avatar }).then(function (d) {
        self.apply(d); if (d && d.name && d.name !== self.name) { self.name = d.name; store.set('name', d.name); }
        UI.refreshProfile(); return d;
      });
    }
  };

  /* ============================== papan (tampilan) ============================== */
  var BV = {
    el: null, hl: null, pc: null, fx: null, orient: WHITE, pieces: new Array(64), size: 0,
    init: function () {
      this.el = $('#board'); this.hl = $('#layer-hl'); this.pc = $('#layer-pc'); this.fx = $('#layer-fx');
      this.coords = $('#coords');
      ['wp', 'wn', 'wb', 'wr', 'wq', 'wk', 'wa', 'we', 'bp', 'bn', 'bb', 'br', 'bq', 'bk', 'ba', 'be'].forEach(function (c) { new Image().src = 'assets/p/' + c + '.webp'; });
    },
    colRow: function (sq) {
      var f = sq & 7, r = sq >> 3;
      return this.orient === WHITE ? [f, 7 - r] : [7 - f, r];
    },
    place: function (el, sq) { var cr = this.colRow(sq); el.style.setProperty('--c', cr[0]); el.style.setProperty('--r', cr[1]); },
    sqAt: function (ev) {
      var r = this.el.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width, y = (ev.clientY - r.top) / r.height;
      if (x < 0 || x >= 1 || y < 0 || y >= 1) return -1;
      var col = Math.floor(x * 8), row = Math.floor(y * 8);
      return this.orient === WHITE ? (7 - row) * 8 + col : row * 8 + (7 - col);
    },
    drawCoords: function () {
      var h = '', i, w = this.orient === WHITE;
      for (i = 0; i < 8; i++) {
        h += '<span style="left:calc(' + (i * 12.5) + '% + 3px);top:3px;color:' + (i % 2 === 0 ? '#f3ecdc' : '#2c3a42') + '">' + (w ? 8 - i : i + 1) + '</span>';
        h += '<span style="left:calc(' + (i * 12.5 + 12.5) + '% - 9px);bottom:3px;color:' + (i % 2 === 0 ? '#f3ecdc' : '#2c3a42') + '">' + String.fromCharCode(97 + (w ? i : 7 - i)) + '</span>';
      }
      this.coords.innerHTML = h;
    },
    render: function (pos) { // bangun ulang tanpa animasi
      this.pc.innerHTML = ''; this.pieces = new Array(64);
      for (var sq = 0; sq < 64; sq++) { var p = pos.b[sq]; if (p) this.pieces[sq] = this.mk(p, sq, true); }
      this.drawCoords();
    },
    mk: function (p, sq, noanim) {
      var el = document.createElement('div');
      el.className = 'pc' + (noanim ? ' noanim' : '') + (Math.abs(p) === E.E ? ' evolved' : '');
      el.style.backgroundImage = 'url(' + pieceUrl(p) + ')';
      this.place(el, sq); this.pc.appendChild(el);
      if (noanim) requestAnimationFrame(function () { requestAnimationFrame(function () { el.classList.remove('noanim'); }); });
      return el;
    },
    fxAt: function (sq, key, scale, loop) {
      if (!settings.anim) return Promise.resolve();
      var el = document.createElement('div'), cr = this.colRow(sq), w = 12.5 * scale;
      el.className = 'fx';
      el.style.cssText = 'left:' + ((cr[0] + .5) * 12.5) + '%;top:' + ((cr[1] + .5) * 12.5) + '%;width:' + w + '%;height:' + w + '%;transform:translate(-50%,-50%)';
      this.fx.appendChild(el);
      var p = playSprite(el, key, loop);
      p.then(function () { el.remove(); });
      return p;
    },
    /** animasikan langkah yang BARU dijalankan di engine (DOM masih posisi sebelum langkah) */
    applyMove: function (info, pos) {
      var self = this, el = this.pieces[info.from], to = info.to;
      if (!el) { this.render(pos); return; }
      if (info.captured) {
        var ce = this.pieces[info.capSq];
        if (ce) {
          ce.classList.add('cap'); this.pieces[info.capSq] = null;
          setTimeout(function () { ce.remove(); }, 320);
        }
        this.fxAt(to, 'capture', 2.2);
      } else {
        setTimeout(function () { self.fxAt(to, 'dust', 1.6); }, 200);
      }
      this.pieces[info.from] = null; this.pieces[to] = el;
      this.place(el, to);
      if (info.castle) {
        var rf = info.castle === 'K' ? to + 1 : to - 2, rt = info.castle === 'K' ? to - 1 : to + 1, re = this.pieces[rf];
        if (re) { this.pieces[rf] = null; this.pieces[rt] = re; this.place(re, rt); }
      }
      if (info.promo) {
        setTimeout(function () { el.style.backgroundImage = 'url(' + pieceUrl(pos.b[to]) + ')'; el.classList.add('flash'); }, 230);
      }
      if (info.evolve) {
        var key = info.piece > 0 ? 'evolve_w' : 'evolve_b';
        if (settings.anim) {
          el.classList.add('hide');
          setTimeout(function () {
            var pr = self.fxAt(to, key, 3.4);
            var swap = function () { el.style.backgroundImage = 'url(' + pieceUrl(pos.b[to]) + ')'; el.classList.remove('hide'); el.classList.add('evolved', 'flash'); };
            pr.then(swap); setTimeout(swap, 1400);
          }, 240);
        } else { el.style.backgroundImage = 'url(' + pieceUrl(pos.b[to]) + ')'; el.classList.add('evolved'); }
      }
    }
  };

  /* ============================== AI (worker + fallback) ============================== */
  var AIEngine = {
    worker: null, pending: {}, id: 0,
    init: function () {
      try {
        this.worker = new Worker('ai-worker.js');
        var self = this;
        this.worker.onmessage = function (e) { var d = e.data, p = self.pending[d.id]; if (p) { delete self.pending[d.id]; p.res(d.error ? null : d.uci); } };
        this.worker.onerror = function () { self.worker = null; self.flush(); };
      } catch (e) { this.worker = null; }
    },
    local: function (moves, level) {
      var g = E.Game.fromMoves(moves); if (!g) return null;
      var r = E.chooseMove(g.pos, level, 0.8); return r ? r.uci : null;
    },
    flush: function () {
      var self = this, ids = Object.keys(this.pending);
      ids.forEach(function (id) { var p = self.pending[id]; delete self.pending[id]; setTimeout(function () { p.res(self.local(p.moves, p.level)); }, 20); });
    },
    think: function (moves, level) {
      var self = this;
      return new Promise(function (res) {
        if (self.worker) { var id = ++self.id; self.pending[id] = { res: res, moves: moves, level: level }; self.worker.postMessage({ id: id, moves: moves, level: level }); }
        else setTimeout(function () { res(self.local(moves, level)); }, 30);
      });
    },
    cancel: function () { this.pending = {}; }
  };

  /* ============================== state permainan ============================== */
  var G = {
    active: false, mode: 'practice', game: null, myColor: WHITE, over: false, result: null,
    players: {}, clk: {}, inc: 0, countUp: false, turnStart: 0, running: false, tcLabel: '',
    sel: -1, legal: [], legalFrom: {}, aiLevel: 2, aiToken: 0, thinking: false, online: false,
    code: null, gameNo: 1, final: null, lastOffer: 0, drawOfferPending: false, promoting: false
  };
  var AI_NAMES = { 1: 'AI Pemula', 2: 'AI Menengah', 3: 'AI Sulit', 4: 'AI Master' };
  var AI_AVATAR = { 1: 8, 2: 12, 3: 4, 4: 2 };
  var FIDE_TC = [15, 10]; // standar FIDE Rapid (default)
  var TC_PRESETS = [
    { m: 3, i: 2, n: 'Blitz', d: 'Cepat dan menegangkan' },
    { m: 5, i: 0, n: 'Cepat', d: 'Permainan singkat' },
    { m: 10, i: 0, n: 'Santai', d: 'Seimbang untuk semua' },
    { m: 15, i: 10, n: 'Standar FIDE', d: 'Aturan catur internasional', rec: true },
    { m: 30, i: 0, n: 'Klasik', d: 'Waktu berpikir panjang' }
  ];
  var TC_FREE = { m: 0, i: 0, n: 'Tanpa batas', d: 'Jam hanya menghitung naik' };
  function tcDescribe(m, i) {
    if (m === 0) return 'Tidak ada batas waktu. Jam hanya mencatat lama berpikir.';
    return 'Kamu dan lawan masing-masing punya ' + m + ' menit. Jam berjalan saat giliranmu; jika habis, kamu kalah.' + (i ? ' Setiap kali selesai melangkah, waktumu bertambah ' + i + ' detik.' : ' Tidak ada tambahan waktu per langkah.');
  }
  function tcText(m, i) { return m === 0 ? '∞' : m + '+' + i; }

  function remaining(c) {
    var base = G.clk[c] || 0;
    if (G.running && G.game && G.game.pos.turn === c) {
      var el = Date.now() - G.turnStart;
      return G.countUp ? base + el : base - el;
    }
    return base;
  }

  /* ============================== UI umum ============================== */
  var UI = {
    cur: 'menu',
    show: function (name) {
      $$('.screen').forEach(function (s) { s.classList.toggle('active', s.id === 's-' + name); });
      this.cur = name;
      if (name === 'menu') this.refreshMenu();
    },
    netPill: function () {
      var p = $('#net-pill'), t = $('span', p), cls = 'net-pill', txt;
      if (!Net.configured) txt = 'Server belum diatur';
      else if (!Net.available()) { txt = 'Pustaka server gagal dimuat'; cls += ' bad'; }
      else if (Net.ok) { txt = 'Online'; cls += ' on'; }
      else { txt = Net.ready ? 'Tidak terhubung' : 'Menghubungkan…'; if (Net.ready) cls += ' bad'; }
      p.className = cls; t.textContent = txt;
    },
    refreshProfile: function () {
      $('#mp-avatar').src = avatarUrl(Profile.avatar); $('#mp-name').textContent = Profile.name;
      $('#mp-elo').textContent = 'ELO ' + Profile.elo;
      $('#pf-avatar').src = avatarUrl(Profile.avatar); $('#pf-elo').textContent = Profile.elo;
      $('#pf-rank').textContent = Profile.rank ? 'Peringkat #' + Profile.rank : 'Belum berperingkat';
      if (document.activeElement !== $('#pf-name')) $('#pf-name').value = Profile.name;
      $$('#pf-avatars button').forEach(function (b) { b.classList.toggle('on', +b.dataset.v === Profile.avatar); });
      var st = [['Ranked main', Profile.ranked], ['Menang', Profile.wins], ['Kalah', Profile.losses], ['Seri', Profile.draws], ['Casual/Privat', Profile.casual],
      ['Menang vs AI', Profile.local.w]];
      $('#pf-stats').innerHTML = st.map(function (x) { return '<div class="stat"><b>' + x[1] + '</b><small>' + x[0] + '</small></div>'; }).join('');
    },
    refreshMenu: function () {
      this.refreshProfile(); this.netPill();
      var show = G.active && G.online && !G.over || (Online.waiting && Online.waiting.code);
      $('#resume-card').classList.toggle('hidden', !show);
      if (show) $('#resume-sub').textContent = Online.waiting && !G.active ? 'Room ' + Online.waiting.code + ' menunggu lawan' : (G.mode === 'ranked' ? 'Ranked' : G.mode === 'casual' ? 'Casual' : 'Privat') + ' · ketuk untuk melanjutkan';
    },
    modal: function (html, opts) {
      var m = $('#modal'), s = $('#sheet'); s.innerHTML = html; m.classList.remove('hidden');
      m.dataset.lock = opts && opts.lock ? '1' : '';
      return s;
    },
    closeModal: function () { $('#modal').classList.add('hidden'); $('#sheet').innerHTML = ''; },
    confirm: function (title, text, okLabel, danger) {
      return new Promise(function (res) {
        var s = UI.modal('<h3>' + esc(title) + '</h3><p>' + esc(text) + '</p><div class="row"><button class="btn" data-r="0">Batal</button><button class="btn ' + (danger ? 'danger' : 'gold') + '" data-r="1">' + esc(okLabel || 'Ya') + '</button></div>', { lock: true });
        $$('button', s).forEach(function (b) { b.onclick = function () { UI.closeModal(); res(b.dataset.r === '1'); }; });
      });
    }
  };

  /* ============================== papan interaktif ============================== */
  var Input = {
    drag: null,
    init: function () {
      var b = BV.el, self = this;
      b.addEventListener('pointerdown', function (e) { self.down(e); });
      b.addEventListener('pointermove', function (e) { self.move(e); });
      b.addEventListener('pointerup', function (e) { self.up(e); });
      b.addEventListener('pointercancel', function (e) { self.cancel(); });
      b.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    },
    can: function () { return G.active && !G.over && !G.thinking && !G.promoting && G.game.pos.turn === G.myColor; },
    down: function (e) {
      sfx.unlock();
      if (e.button > 0 || !this.can()) return;
      var sq = BV.sqAt(e); if (sq < 0) return;
      if (G.sel >= 0 && G.sel !== sq && G.legalFrom[G.sel] && G.legalFrom[G.sel].some(function (m) { return E.mTo(m) === sq; })) {
        Game.tryMove(G.sel, sq); return;
      }
      var p = G.game.pos.b[sq];
      if (p * G.myColor > 0 && G.legalFrom[sq]) {
        var el = BV.pieces[sq], same = G.sel === sq;
        Game.select(sq);
        this.drag = { sq: sq, x: e.clientX, y: e.clientY, el: el, on: false, same: same, id: e.pointerId };
        try { BV.el.setPointerCapture(e.pointerId); } catch (er) { }
      } else Game.select(-1);
    },
    move: function (e) {
      var d = this.drag; if (!d) return;
      if (!d.on && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 7) { d.on = true; d.el.classList.add('drag'); d.el.classList.remove('sel'); }
      if (d.on) {
        var r = BV.el.getBoundingClientRect(), s = r.width / 8;
        d.el.style.transform = 'translate(' + (e.clientX - r.left - s / 2) + 'px,' + (e.clientY - r.top - s / 2 - s * 0.25) + 'px)';
      }
    },
    up: function (e) {
      var d = this.drag; if (!d) return; this.drag = null;
      try { BV.el.releasePointerCapture(d.id); } catch (er) { }
      if (d.on) {
        var sq = BV.sqAt(e); d.el.style.transform = ''; d.el.classList.remove('drag');
        var ok = sq >= 0 && sq !== d.sq && G.legalFrom[d.sq] && G.legalFrom[d.sq].some(function (m) { return E.mTo(m) === sq; });
        if (ok) { d.el.classList.add('noanim'); Game.tryMove(d.sq, sq, true); }
        else Game.select(d.sq);
      } else if (d.same) Game.select(-1);
    },
    cancel: function () { var d = this.drag; this.drag = null; if (d && d.on) { d.el.style.transform = ''; d.el.classList.remove('drag'); } }
  };

  /* ============================== logika permainan ============================== */
  var Game = {
    reset: function () {
      G.game = new E.Game({ amazon: G.variant !== 'standard' }); G.over = false; G.result = null; G.sel = -1; G.final = null; G.thinking = false;
      G.aiToken++; G.promoting = false; G.drawOfferPending = false;
      this.computeLegal();
    },
    computeLegal: function () {
      G.legal = E.legalMoves(G.game.pos); G.legalFrom = {};
      G.legal.forEach(function (m) { var f = E.mFrom(m); (G.legalFrom[f] = G.legalFrom[f] || []).push(m); });
    },
    start: function (cfg) { // cfg: mode,myColor,players{1,-1},tc{m,inc},aiLevel,moves?,clk?
      G.variant = cfg.variant || 'amazon';
      this.reset();
      G.active = true; G.mode = cfg.mode; G.myColor = cfg.myColor; G.players = cfg.players; G.aiLevel = cfg.aiLevel || 2;
      G.online = !!cfg.online; G.code = cfg.code || null; G.gameNo = cfg.gameNo || 1;
      G.inc = (cfg.tc.inc || 0) * 1000; G.countUp = cfg.tc.m === 0; G.tcLabel = (cfg.tc.m === 15 && cfg.tc.inc === 10) ? 'FIDE 15+10' : tcText(cfg.tc.m, cfg.tc.inc);
      G.tc = cfg.tc;
      G.clk = cfg.clk || (G.countUp ? { 1: 0, '-1': 0 } : { 1: cfg.tc.m * 60000, '-1': cfg.tc.m * 60000 });
      if (cfg.moves && cfg.moves.length) {
        var g = E.Game.fromMoves(cfg.moves, { amazon: G.variant !== 'standard' }); if (g) G.game = g; this.computeLegal();
      }
      BV.orient = cfg.myColor; G.turnStart = Date.now(); G.running = true;
      Chat.reset();
      BV.render(G.game.pos); this.refresh(true);
      UI.show('game'); $('#board-wrap').classList.remove('hidden');
      Clock.start();
      var st = G.game.status();
      if (st.over) { this.finishFromStatus(st); }
      else this.maybeAI();
    },
    select: function (sq) {
      if (G.sel >= 0 && BV.pieces[G.sel]) BV.pieces[G.sel].classList.remove('sel');
      G.sel = sq;
      if (sq >= 0 && BV.pieces[sq]) BV.pieces[sq].classList.add('sel');
      this.drawHL();
    },
    drawHL: function () {
      var h = '', pos = G.game.pos, last = G.game.infos[G.game.infos.length - 1];
      function add(cls, sq) { var cr = BV.colRow(sq); h += '<div class="hl ' + cls + '" style="--c:' + cr[0] + ';--r:' + cr[1] + '"></div>'; }
      if (last) { add('last', last.from); add('last', last.to); }
      if (!G.over || (G.result && G.result.reason === 'checkmate')) {
        if (E.inCheck(pos, pos.turn)) add('chk', pos.ksq[pos.turn === WHITE ? 1 : 2]);
      }
      if (G.sel >= 0) {
        add('sel', G.sel);
        if (settings.hints && G.legalFrom[G.sel]) {
          var seen = {};
          G.legalFrom[G.sel].forEach(function (m) {
            var to = E.mTo(m); if (seen[to]) return; seen[to] = 1;
            var cap = pos.b[to] !== 0 || (Math.abs(pos.b[G.sel]) === E.P && (to & 7) !== (G.sel & 7));
            add((cap ? 'cp' : 'mv') + ' tgt', to);
          });
        }
      }
      BV.hl.innerHTML = h;
    },
    tryMove: function (from, to, dragged) {
      var ms = (G.legalFrom[from] || []).filter(function (m) { return E.mTo(m) === to; });
      if (!ms.length) { this.select(-1); return; }
      if (ms.length > 1) { // promosi
        G.promoting = true;
        var color = G.myColor === WHITE ? 'w' : 'b';
        var s = UI.modal('<h3>Promosi pion</h3><p>Pilih bidak pengganti</p><div class="promo">' +
          [[5, 'q'], [4, 'r'], [3, 'b'], [2, 'n']].map(function (x) { return '<button data-p="' + x[0] + '"><img src="assets/p/' + color + x[1] + '.webp" alt=""></button>'; }).join('') + '</div>', { lock: true });
        $$('button', s).forEach(function (b) {
          b.onclick = function () {
            var pr = +b.dataset.p; UI.closeModal(); G.promoting = false;
            var m = ms.filter(function (x) { return E.mPromo(x) === pr; })[0];
            Game.playLocal(m);
          };
        });
        this.select(-1); return;
      }
      this.playLocal(ms[0], dragged);
    },
    playLocal: function (m) {
      if (G.over) return;
      var mover = G.game.pos.turn;
      var info = G.game.play(m);
      G.clk[mover] = remaining(mover) + (G.countUp ? 0 : G.inc);
      G.turnStart = Date.now();
      this.afterMove(info, true);
      if (G.online) { Online.sendMove(info); }
    },
    playRemote: function (uci, clkMs) {
      var mover = G.game.pos.turn;
      var info = G.game.playUci(uci); if (!info) return false;
      if (clkMs != null) G.clk[mover] = clkMs; else G.clk[mover] = remaining(mover) + (G.countUp ? 0 : G.inc);
      G.turnStart = Date.now();
      this.afterMove(info, true);
      return true;
    },
    afterMove: function (info, animate) {
      G.sel = -1; this.computeLegal();
      if (animate) BV.applyMove(info, G.game.pos); else BV.render(G.game.pos);
      var st = G.game.status();
      if (info.evolve) sfx.play('evolve'); else if (info.promo) sfx.play('promote');
      else if (info.castle) sfx.play('castle'); else if (info.captured) sfx.play('capture'); else sfx.play('move');
      if (st.check && !st.over) { setTimeout(function () { sfx.play('check'); }, 120); vibrate(60); }
      Chat.onMove(info, st);
      this.refresh();
      if (st.over) { this.finishFromStatus(st); return; }
      this.maybeAI();
    },
    finishFromStatus: function (st) { endGame(st.result, st.reason); },
    maybeAI: function () {
      if (G.mode !== 'practice' || G.over || G.game.pos.turn === G.myColor) return;
      this.aiMove();
    },
    aiMove: function () {
      var token = ++G.aiToken, moves = G.game.moves.slice(), t0 = Date.now();
      G.thinking = true; this.refresh();
      AIEngine.think(moves, G.aiLevel).then(function (uci) {
        var wait = Math.max(0, 480 - (Date.now() - t0));
        return sleep(wait).then(function () { return uci; });
      }).then(function (uci) {
        if (token !== G.aiToken || G.over || G.game.moves.length !== moves.length) return;
        G.thinking = false;
        if (!uci) { Game.refresh(); return; }
        var mover = G.game.pos.turn;
        var info = G.game.playUci(uci);
        if (!info) { Game.refresh(); return; }
        G.clk[mover] = remaining(mover) + (G.countUp ? 0 : G.inc); G.turnStart = Date.now();
        Game.afterMove(info, true);
      });
    },
    undo: function () {
      if (G.mode !== 'practice' || !G.game.moves.length) return;
      AIEngine.cancel(); G.aiToken++; G.thinking = false;
      var wasOver = G.over;
      G.game.undo();
      if (G.game.pos.turn !== G.myColor && G.game.moves.length) G.game.undo();
      if (G.over) { G.over = false; G.result = null; G.running = true; G.turnStart = Date.now(); UI.closeModal(); }
      G.sel = -1; this.computeLegal(); BV.render(G.game.pos); this.refresh(true);
      if (G.game.pos.turn !== G.myColor) this.maybeAI();
    },
    /* ---- tampilan bar, riwayat, status ---- */
    refresh: function (full) {
      var top = BV.orient === WHITE ? BLACK : WHITE, bot = -top;
      var pt = G.players[top] || {}, pb = G.players[bot] || {};
      $('#top-name').textContent = pt.name || ''; $('#bot-name').textContent = pb.name || '';
      $('#top-elo').textContent = pt.sub || ''; $('#bot-elo').textContent = pb.sub || '';
      $('#top-av').src = avatarUrl(pt.avatar); $('#bot-av').src = avatarUrl(pb.avatar);
      var turn = G.game.pos.turn;
      $('#bar-top').classList.toggle('turn', !G.over && turn === top);
      $('#bar-bot').classList.toggle('turn', !G.over && turn === bot);
      this.captured(top, $('#top-caps')); this.captured(bot, $('#bot-caps'));
      $('#top-presence').classList.toggle('hide', !G.online || top === G.myColor && false ? !G.online : !G.online);
      Online.paintPresence();
      this.history();
      this.status();
      this.drawHL();
      var pr = G.mode === 'practice';
      $('#g-mode').textContent = { practice: 'Latihan', ranked: 'Ranked', casual: 'Casual', private: 'Privat' }[G.mode];
      $('#g-sub').textContent = pr ? AI_NAMES[G.aiLevel] + ' · ' + G.tcLabel : G.tcLabel + (G.variant === 'standard' ? ' · Catur Biasa' : '') + (G.code && G.mode === 'private' ? ' · Room ' + G.code : '');
      $('#act-undo').classList.toggle('hidden', !pr); $('#act-draw').classList.toggle('hidden', pr);
      $('#act-undo').disabled = !G.game.moves.length;
      $('#act-resign').disabled = G.over || (!G.game.moves.length && pr);
      var rs = $('#act-restart'); $('span', rs).textContent = pr ? 'Restart' : (G.mode === 'ranked' ? 'Cari Lagi' : 'Rematch');
      rs.disabled = !pr && !G.over;
      $('#act-draw').disabled = G.over || !G.game.moves.length;
      $('#g-net').classList.toggle('hidden', !G.online);
      Clock.paint();
    },
    captured: function (color, el) { // bidak yang DITANGKAP `color`
      var vals = { 1: 1, 2: 3, 3: 3, 4: 5, 5: 9, 6: 0, 7: 3, 8: 12 }, caps = [];
      G.game.infos.forEach(function (i) { if (i.color === color && i.captured) caps.push(i.captured); });
      caps.sort(function (a, b) { return vals[Math.abs(b)] - vals[Math.abs(a)]; });
      el.innerHTML = caps.map(function (p) { return '<img src="' + pieceUrl(p) + '" alt="">'; }).join('');
    },
    history: function () {
      var sans = G.game.sans, h = '';
      for (var i = 0; i < sans.length; i += 2) {
        h += '<li><span class="n">' + (i / 2 + 1) + '.</span><span class="m' + (i === sans.length - 1 ? ' now' : '') + '">' + esc(sans[i]) + '</span>' +
          (sans[i + 1] ? '<span class="m' + (i + 1 === sans.length - 1 ? ' now' : '') + '">' + esc(sans[i + 1]) + '</span>' : '') + '</li>';
      }
      var ol = $('#hist'); ol.innerHTML = h; $('#hist-count').textContent = sans.length + ' langkah';
      var wide = window.matchMedia('(min-width:900px) and (min-height:560px)').matches;
      if (wide) ol.scrollTop = ol.scrollHeight; else ol.scrollLeft = ol.scrollWidth;
    },
    status: function () {
      var el = $('#status-line'), cls = '', txt;
      var pos = G.game.pos, turn = pos.turn, name = turn === WHITE ? 'Putih' : 'Hitam';
      if (G.over && G.result) {
        var r = G.result; cls = 'good';
        txt = (r.result === 'draw' ? 'Seri' : (r.result === 'white' ? 'Putih' : 'Hitam') + ' menang') + ' — ' + (REASONS[r.reason] || r.reason);
      } else if (G.thinking) txt = 'AI sedang berpikir…';
      else {
        var chk = E.inCheck(pos, turn);
        if (chk) { cls = 'alert'; txt = (turn === G.myColor ? 'Skak! Giliranmu' : 'Skak! Giliran ' + name); }
        else txt = turn === G.myColor ? 'Giliranmu (' + name + ')' : (G.online ? 'Menunggu lawan…' : 'Giliran ' + name);
      }
      el.textContent = txt; el.className = 'status-line ' + cls;
    }
  };

  /* ============================== jam ============================== */
  var Clock = {
    timer: null, flagged: false, lowPlayed: 0,
    start: function () {
      var self = this; this.flagged = false; clearInterval(this.timer);
      this.timer = setInterval(function () { self.tick(); }, 100); this.paint();
    },
    paint: function () {
      var top = BV.orient === WHITE ? BLACK : WHITE, bot = -top;
      [['#top-clock', top], ['#bot-clock', bot]].forEach(function (x) {
        var el = $(x[0]), r = remaining(x[1]);
        el.textContent = fmtTime(r, G.countUp);
        el.classList.toggle('low', !G.countUp && r < 30000);
      });
    },
    tick: function () {
      if (!G.active || !G.game) return;
      this.paint();
      if (G.over || !G.running || G.countUp) return;
      var t = G.game.pos.turn, r = remaining(t);
      if (r < 10000 && t === G.myColor && r > 0) {
        var s = Math.ceil(r / 1000); if (s !== this.lowPlayed && s <= 5) { this.lowPlayed = s; sfx.play('tick'); }
      }
      if (r <= 0 && !this.flagged) {
        if (G.mode === 'practice' || t === G.myColor) { this.flagged = true; Game.timeout(t); }
        else if (G.online && r < -2500) { this.flagged = true; Game.timeout(t); }
      }
    }
  };
  Game.timeout = function (loser) {
    var winner = -loser;
    if (!E.hasMatingMaterial(G.game.pos, winner)) { endGame('draw', 'insufficient'); return; }
    endGame(winner === WHITE ? 'white' : 'black', 'timeout');
  };

  /* ============================== akhir permainan ============================== */
  function endGame(result, reason, opts) {
    if (G.over) return;
    opts = opts || {};
    G.over = true; G.result = { result: result, reason: reason }; G.running = false;
    AIEngine.cancel(); G.aiToken++; G.thinking = false; G.promoting = false;
    var winnerColor = result === 'white' ? WHITE : result === 'black' ? BLACK : 0;
    if (reason === 'checkmate') {
      var kp = G.game.pos.ksq[G.game.pos.turn === WHITE ? 1 : 2], ke = BV.pieces[kp];
      if (ke && settings.anim) ke.classList.add('mate');
    }
    Game.select(-1); Game.refresh();
    var mine = winnerColor === 0 ? 0 : (winnerColor === G.myColor ? 1 : -1);
    if (G.mode === 'practice') {
      if (mine === 1) Profile.local.w++; else if (mine === -1) Profile.local.l++; else Profile.local.d++;
      store.set('practice', Profile.local);
    }
    setTimeout(function () { sfx.play(mine === 1 ? 'win' : mine === -1 ? 'lose' : 'draw'); }, reason === 'checkmate' ? 500 : 150);
    Chat.onEnd(mine, reason);
    if (G.online && !opts.noReport) Online.report(result, reason);
    setTimeout(function () { if (G.over && UI.cur === 'game') Result.show(); }, reason === 'checkmate' ? 1100 : 450);
  }

  var Result = {
    show: function () {
      if (!G.over || !G.result) return;
      var r = G.result, winner = r.result === 'white' ? WHITE : r.result === 'black' ? BLACK : 0;
      var mine = winner === 0 ? 0 : (winner === G.myColor ? 1 : -1);
      var banner = mine === 0 ? 'draw' : mine === 1 ? (r.reason === 'checkmate' ? 'checkmate' : 'victory') : 'defeat';
      var title = mine === 0 ? 'Seri' : mine === 1 ? 'Kamu menang!' : 'Kamu kalah';
      var sub = REASONS[r.reason] || '';
      var elo = '';
      if (G.mode === 'ranked') {
        var f = G.final;
        if (f && f.status === 'finished' && f.w_delta != null) {
          var d = G.myColor === WHITE ? f.w_delta : f.b_delta;
          elo = '<div class="elo-delta ' + (d > 0 ? 'up' : d < 0 ? 'down' : '') + '"><span>ELO</span><b>' + (d > 0 ? '+' : '') + d + '</b><span>→ ' + Profile.elo + '</span></div>';
        } else elo = '<div class="elo-delta"><span class="spin"></span><span>Menghitung rating…</span></div>';
      }
      var btns = '';
      var rematch = G.online && G.mode !== 'ranked';
      if (G.mode === 'practice') btns = '<button class="btn gold" data-a="again">Main lagi</button>';
      else if (G.mode === 'ranked') btns = '<button class="btn gold" data-a="search">Cari lawan lagi</button>';
      else if (rematch) {
        var wait = G.final && G.final.rematch_me, opp = G.final && G.final.rematch_opp;
        btns = '<button class="btn gold" data-a="rematch"' + (wait ? ' disabled' : '') + '>' + (wait ? 'Menunggu lawan…' : opp ? 'Lawan mengajak main lagi — Terima' : 'Rematch') + '</button>';
      }
      var s = UI.modal('<img class="banner" src="assets/fx/banner_' + banner + '.webp" alt="">' +
        '<h3>' + title + '</h3><p class="res-sub">' + esc(sub) + '</p>' + elo +
        '<div class="row">' + btns + '</div><div class="row"><button class="btn" data-a="view">Lihat papan</button><button class="btn" data-a="menu">Menu</button></div>');
      $$('button', s).forEach(function (b) {
        b.onclick = function () {
          var a = b.dataset.a;
          if (a === 'view') UI.closeModal();
          else if (a === 'menu') { UI.closeModal(); leaveGame(); }
          else if (a === 'again') { UI.closeModal(); Modes.startPractice(); }
          else if (a === 'search') { UI.closeModal(); var tc = G.tc; leaveGame(true); Modes.startSearch('ranked', tc); }
          else if (a === 'rematch') { Online.rematch(); }
        };
      });
    },
    refreshIfOpen: function () { if (G.over && !$('#modal').classList.contains('hidden') && $('#sheet .banner')) this.show(); }
  };

  function leaveGame(keepProfile) {
    G.active = false; G.running = false; clearInterval(Clock.timer); AIEngine.cancel(); G.aiToken++; G.thinking = false;
    Online.stop(); UI.closeModal(); Chat.hide();
    Profile.pushServer().catch(function () { });
    UI.show('menu');
  }

  /* ============================== online: room, sinkronisasi, reconnect ============================== */
  var Online = {
    ch: null, secret: null, poll: null, oppOnline: false, oppSeen: false, offlineSince: 0, joinedAt: 0,
    saving: false, dirty: false, syncing: false, waiting: null, waitPoll: null, finalTimer: null, reported: null, claimAsked: false,
    myKey: Math.random().toString(36).slice(2),
    /* masuk ke pertandingan dari objek room (RPC) */
    enter: function (room) {
      this.stop(true);
      var me = room.my_color === 'w' ? WHITE : BLACK;
      var wp = room.white || { name: 'Putih', avatar: 1, elo: 1200 }, bp = room.black || { name: 'Hitam', avatar: 2, elo: 1200 };
      var players = {};
      players[WHITE] = { name: wp.name, avatar: wp.avatar, sub: (room.mode === 'ranked' ? 'ELO ' + wp.elo : 'Putih') };
      players[BLACK] = { name: bp.name, avatar: bp.avatar, sub: (room.mode === 'ranked' ? 'ELO ' + bp.elo : 'Hitam') };
      players[me].name = Profile.name; players[me].avatar = Profile.avatar;
      var moves = room.moves ? room.moves.split(' ') : [];
      var clk = {}; clk[1] = +room.w_ms; clk[-1] = +room.b_ms;
      var turn = moves.length % 2 === 0 ? WHITE : BLACK;
      if (room.status === 'playing') clk[turn] -= Math.max(0, room.server_now - room.updated_ms);
      this.secret = room.secret; this.waiting = null; this.reported = null; this.claimAsked = false;
      this.oppOnline = false; this.oppSeen = false; this.offlineSince = 0; this.joinedAt = Date.now();
      Game.start({ mode: room.mode, myColor: me, players: players, tc: { m: room.tc_min, inc: room.tc_inc }, online: true, code: room.code, gameNo: room.game_no, moves: moves, clk: clk, variant: room.variant || 'amazon' });
      store.set('active', { code: room.code, mode: room.mode });
      this.connect();
      if (room.status === 'finished') this.applyRoom(room);
      if (G.over) {/* sudah selesai */ }
    },
    connect: function () {
      var self = this;
      if (!Net.client) return;
      try {
        var ch = Net.client.channel('chess:' + this.secret, { config: { broadcast: { self: false, ack: false }, presence: { key: this.myKey } } });
        this.ch = ch;
        ['mv', 'rs', 'do', 'da', 'dd', 'rm', 'hi', 'ch'].forEach(function (ev) {
          ch.on('broadcast', { event: ev }, function (m) { self.onMsg(ev, m && m.payload || {}); });
        });
        ch.on('presence', { event: 'sync' }, function () { self.onPresence(); });
        ch.subscribe(function (status) {
          if (self.ch !== ch) return;
          if (status === 'SUBSCRIBED') {
            self.chOk = true; try { ch.track({ c: G.myColor }); } catch (e) { }
            self.send('hi', {}); self.sync(); self.paintNet();
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') { self.chOk = false; self.paintNet(); }
        });
      } catch (e) { this.chOk = false; }
      clearInterval(this.poll);
      this.poll = setInterval(function () { self.sync(); }, 4000);
    },
    paintNet: function () {
      var p = $('#g-net'), on = this.chOk && navigator.onLine !== false;
      p.className = 'net-pill small' + (on ? ' on' : ' bad') + (G.online ? '' : ' hidden');
      $('span', p).textContent = on ? 'Online' : 'Menyambung…';
    },
    send: function (event, payload) {
      if (!this.ch) return;
      try { this.ch.send({ type: 'broadcast', event: event, payload: payload || {} }); } catch (e) { }
    },
    stop: function (keepWaiting) {
      clearInterval(this.poll); clearInterval(this.finalTimer); this.poll = null; this.finalTimer = null;
      if (this.ch && Net.client) { try { Net.client.removeChannel(this.ch); } catch (e) { } }
      this.ch = null; this.chOk = false;
      if (!keepWaiting) { clearInterval(this.waitPoll); this.waitPoll = null; }
      if (G.online && G.over) store.del('active');
      if (!keepWaiting && !(G.active && !G.over)) store.del('active');
    },
    /* ---- kirim langkah + simpan ---- */
    sendMove: function (info) {
      this.send('mv', { n: G.game.moves.length, u: info.uci, w: Math.round(G.clk[1]), b: Math.round(G.clk[-1]) });
      this.save();
    },
    save: function () {
      var self = this;
      if (this.saving) { this.dirty = true; return; }
      this.saving = true;
      var attempts = 0;
      (function loop() {
        self.dirty = false; attempts++;
        var moves = G.game.moves.join(' ');
        Net.rpc('chess_save_state', { p_id: Profile.id, p_code: G.code, p_moves: moves, p_w_ms: Math.round(G.clk[1]), p_b_ms: Math.round(G.clk[-1]) })
          .then(function (r) { if (r && r.status === 'finished') self.applyRoom(r); }, function (e) {
            if (e.code === 'BAD_MOVES' || e.code === 'NOT_YOUR_MOVE') { return self.sync(); }
            if (e.code === 'ROOM_NOT_FOUND') return;
            self.dirty = true; return sleep(1500);
          }).then(function () {
            if (self.dirty && attempts < 30 && G.online && !G.over) loop(); else self.saving = false;
          });
      })();
    },
    /* ---- pesan realtime dari lawan ---- */
    onMsg: function (ev, p) {
      if (!G.online || !G.active) return;
      if (ev === 'mv') {
        if (G.over) return;
        var have = G.game.moves.length;
        if (p.n === have + 1) {
          if (G.game.pos.turn === G.myColor) return;
          var mover = G.game.pos.turn;
          if (!Game.playRemote(p.u, mover === WHITE ? p.w : p.b)) this.sync();
        } else if (p.n > have + 1) this.sync();
      } else if (ev === 'rs') {
        if (!G.over) { var w = G.myColor === WHITE ? 'white' : 'black'; endGame(w, 'resign'); }
      } else if (ev === 'do') {
        if (G.over) return;
        sfx.play('notify');
        UI.confirm('Tawaran remis', 'Lawan menawarkan remis. Terima?', 'Terima').then(function (ok) {
          if (G.over) return;
          if (ok) { Online.send('da', {}); endGame('draw', 'agreement'); } else Online.send('dd', {});
        });
      } else if (ev === 'da') {
        if (G.drawOfferPending && !G.over) { G.drawOfferPending = false; endGame('draw', 'agreement'); }
      } else if (ev === 'dd') { G.drawOfferPending = false; toast('Tawaran remis ditolak'); }
      else if (ev === 'rm') { this.sync(); }
      else if (ev === 'ch') { Chat.incoming(p); }
      else if (ev === 'hi') { if (G.game.moves.length === 0 || true) this.onPresence(); }
    },
    onPresence: function () {
      if (!this.ch) return;
      var st = {}; try { st = this.ch.presenceState(); } catch (e) { }
      var on = Object.keys(st).some(function (k) { return (st[k] || []).some(function (p) { return p.c === -G.myColor; }); });
      if (on) { this.oppSeen = true; this.offlineSince = 0; }
      else if (!this.offlineSince && (this.oppSeen || Date.now() - this.joinedAt > 20000)) this.offlineSince = Date.now();
      this.oppOnline = on; this.paintPresence();
      if (on) this.claimAsked = false;
    },
    paintPresence: function () {
      var top = BV.orient === WHITE ? BLACK : WHITE;
      var tp = $('#top-presence'), bp = $('#bot-presence');
      if (tp) { tp.classList.toggle('hide', !G.online); tp.classList.toggle('on', top === G.myColor ? true : this.oppOnline); }
    },
    abandonCheck: function () {
      if (!G.online || G.over || this.claimAsked || !this.offlineSince) return;
      if (Date.now() - this.offlineSince > 45000 && !this.oppOnline && $('#modal').classList.contains('hidden')) {
        this.claimAsked = true;
        UI.confirm('Lawan terputus', 'Lawan tidak terhubung selama 45 detik. Klaim kemenangan?', 'Klaim kemenangan').then(function (ok) {
          if (ok && !G.over && !Online.oppOnline) endGame(G.myColor === WHITE ? 'white' : 'black', 'abandon');
          else Online.claimAsked = false, Online.offlineSince = Date.now();
        });
      }
    },
    /* ---- sinkron dengan server (sumber kebenaran) ---- */
    sync: function () {
      var self = this;
      if (!G.online || !G.code || this.syncing) return Promise.resolve();
      this.syncing = true; this.abandonCheck();
      return Net.rpc('chess_get_room', { p_id: Profile.id, p_code: G.code }).then(function (r) { self.applyRoom(r); }, function (e) {
        if (e.code === 'ROOM_NOT_FOUND' || e.code === 'NOT_PARTICIPANT') { store.del('active'); }
      }).then(function () { self.syncing = false; }, function () { self.syncing = false; });
    },
    applyRoom: function (r) {
      if (!G.online || !r || r.code !== G.code) return;
      G.final = r;
      if (r.game_no > G.gameNo) { UI.closeModal(); this.enter(r); return; }
      var sm = r.moves ? r.moves.split(' ') : [], mine = G.game.moves;
      if (!G.over) {
        var common = Math.min(sm.length, mine.length), diverged = false;
        for (var i = 0; i < common; i++) if (sm[i] !== mine[i]) { diverged = true; break; }
        if (diverged) { // server menang: bangun ulang
          var g = E.Game.fromMoves(sm, { amazon: G.variant !== 'standard' });
          if (g) { G.game = g; Game.computeLegal(); BV.render(g.pos); Game.refresh(); }
        } else if (sm.length > mine.length) {
          for (var j = mine.length; j < sm.length; j++) {
            var info = G.game.playUci(sm[j]); if (!info) break;
            Game.computeLegal();
            if (j === sm.length - 1) { G.sel = -1; BV.applyMove(info, G.game.pos); sfx.play(info.captured ? 'capture' : 'move'); }
            else BV.render(G.game.pos);
          }
          var turn = G.game.pos.turn;
          G.clk[1] = +r.w_ms; G.clk[-1] = +r.b_ms;
          if (r.status === 'playing') G.clk[turn] -= Math.max(0, r.server_now - r.updated_ms);
          G.turnStart = Date.now(); G.running = true;
          Game.refresh();
          var st = G.game.status(); if (st.over) endGame(st.result, st.reason);
        } else if (sm.length < mine.length && r.status === 'playing') this.save();
      }
      if (r.status === 'finished' && !G.over) {
        var res = r.result === 'void' ? 'draw' : r.result;
        endGame(res, r.reason === 'dispute' || r.result === 'void' ? 'dispute' : (r.reason || 'resign'), { noReport: true });
      }
      if (r.status === 'finished') {
        clearInterval(this.finalTimer); this.finalTimer = null; store.del('active');
        Profile.pushServer().then(function () { Result.refreshIfOpen(); UI.refreshProfile(); }, function () { });
        Result.refreshIfOpen();
      } else if (G.over) Result.refreshIfOpen();
    },
    /* ---- laporan hasil ke server (ELO dihitung di server) ---- */
    report: function (result, reason) {
      var self = this, first = Date.now(), tries = 0;
      this.reported = { result: result, reason: reason };
      function send() {
        tries++;
        return Net.rpcP('chess_report_result', { p_id: Profile.id, p_code: G.code, p_result: result, p_reason: reason || '' })
          .then(function (r) { self.applyRoom(r); return r; }, function () { return null; });
      }
      send();
      clearInterval(this.finalTimer);
      this.finalTimer = setInterval(function () {
        if (!G.online || tries > 40) { clearInterval(self.finalTimer); return; }
        if (G.final && G.final.status === 'finished') { clearInterval(self.finalTimer); return; }
        if (Date.now() - first > 21500 || tries === 0) send(); else self.sync();
      }, 3000);
    },
    rematch: function () {
      var self = this;
      Net.rpcP('chess_request_rematch', { p_id: Profile.id, p_code: G.code }).then(function (r) {
        self.send('rm', {}); self.applyRoom(r); Result.refreshIfOpen();
      }, function (e) { toast(errMsg(e), true); });
    },
    /* ---- room privat: menunggu tamu ---- */
    waitForGuest: function (room) {
      var self = this; this.waiting = { code: room.code }; store.set('active', { code: room.code, mode: 'private' });
      clearInterval(this.waitPoll);
      this.waitPoll = setInterval(function () {
        Net.rpc('chess_get_room', { p_id: Profile.id, p_code: room.code }).then(function (r) {
          if (r.status === 'playing' || r.status === 'finished') { clearInterval(self.waitPoll); self.waitPoll = null; sfx.play('notify'); self.enter(r); }
        }, function (e) { if (e.code === 'ROOM_NOT_FOUND') { clearInterval(self.waitPoll); Modes.pvReset(); store.del('active'); self.waiting = null; } });
      }, 1800);
    },
    resume: function () {
      var a = store.get('active', null);
      if (!a || !Net.available()) return Promise.resolve();
      return Net.rpc('chess_get_room', { p_id: Profile.id, p_code: a.code }).then(function (r) {
        if (r.status === 'finished') { store.del('active'); return; }
        if (r.status === 'waiting') { Modes.pvShowWait(r); Online.waitForGuest(r); UI.show('private'); return; }
        toast('Melanjutkan pertandingan…'); Online.enter(r);
      }, function () { store.del('active'); });
    }
  };

  /* ============================== mode & menu ============================== */
  var Modes = {
    mode: null, tc: FIDE_TC.slice(), ai: 2, color: 'r', searchT: null, searching: false, pv: { color: 'random', variant: 'amazon', tc: FIDE_TC.slice() },
    open: function (mode) {
      sfx.unlock();
      if ((mode === 'ranked' || mode === 'casual' || mode === 'private') && !Net.available()) { this.noServer(); return; }
      this.mode = mode;
      if (mode === 'private') { this.pvReset(); UI.show('private'); return; }
      var pr = mode === 'practice';
      $('#setup-title').textContent = { ranked: 'Ranked', casual: 'Casual', practice: 'Latihan' }[mode];
      $('#setup-desc').textContent = { ranked: 'Lawan pemain sungguhan dengan sistem rating ELO. Hasil memengaruhi peringkat.', casual: 'Lawan pemain sungguhan tanpa memengaruhi rating.', practice: 'Lawan AI yang memahami gerakan Amazon. Undo dan chat dengan AI tersedia.' }[mode];
      $('#setup-ai').classList.toggle('hidden', !pr);
      $('#btn-setup-go').textContent = pr ? 'Mulai Latihan' : 'Cari Lawan';
      $('#setup-note').textContent = pr ? '' : 'Kamu akan dipasangkan dengan pemain yang memilih waktu yang sama.' + (mode === 'ranked' ? ' Selisih rating melebar seiring lama menunggu.' : '');
      this.fillTime($('#tc-list'), $('#tc-help'), pr ? TC_PRESETS.concat([TC_FREE]) : TC_PRESETS, this.tc, function (v) { Modes.tc = v; });
      $$('#ai-levels button').forEach(function (b) { b.classList.toggle('on', +b.dataset.v === Modes.ai); });
      $$('#ai-color button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === Modes.color); });
      UI.show('setup');
    },
    /* kartu pilihan waktu yang mudah dipahami */
    fillTime: function (el, help, list, cur, cb) {
      if (!list.some(function (t) { return t.m === cur[0] && t.i === cur[1]; })) { cur[0] = FIDE_TC[0]; cur[1] = FIDE_TC[1]; cb(cur.slice()); }
      el.innerHTML = list.map(function (t) {
        return '<button type="button" data-m="' + t.m + '" data-i="' + t.i + '" class="' + (t.m === cur[0] && t.i === cur[1] ? 'on' : '') + '">' +
          '<span class="tn"><b>' + esc(t.n) + (t.rec ? ' <em>Disarankan</em>' : '') + '</b><small>' + esc(t.d) + '</small></span>' +
          '<span class="tt">' + (t.m ? '<b>' + t.m + '</b> menit' + (t.i ? '<i>+' + t.i + ' dtk / langkah</i>' : '<i>tanpa tambahan</i>') : '<b>∞</b>') + '</span></button>';
      }).join('');
      help.textContent = tcDescribe(cur[0], cur[1]);
      $$('button', el).forEach(function (b) {
        b.onclick = function () {
          $$('button', el).forEach(function (x) { x.classList.remove('on'); }); b.classList.add('on');
          var v = [+b.dataset.m, +b.dataset.i]; cb(v); help.textContent = tcDescribe(v[0], v[1]);
        };
      });
    },
    noServer: function () {
      var why = !Net.configured ? 'Server Supabase belum diatur. Isi SUPABASE_URL dan SUPABASE_ANON_KEY di <code>config.js</code> lalu jalankan <code>supabase.sql</code> (lihat README). Mode Latihan tetap bisa dimainkan tanpa server.' :
        'Pustaka Supabase gagal dimuat (koneksi internet?). Muat ulang halaman.';
      var s = UI.modal('<h3>Mode online belum aktif</h3><p>' + why + '</p><div class="row"><button class="btn gold" data-a="ok">Mengerti</button></div>');
      $('button', s).onclick = UI.closeModal;
    },
    startPractice: function () {
      var c = this.color === 'r' ? (Math.random() < 0.5 ? WHITE : BLACK) : (this.color === 'w' ? WHITE : BLACK);
      var players = {};
      players[c] = { name: Profile.name, avatar: Profile.avatar, sub: 'ELO ' + Profile.elo };
      players[-c] = { name: AI_NAMES[this.ai], avatar: AI_AVATAR[this.ai], sub: 'Level ' + ['', 'Pemula', 'Menengah', 'Sulit', 'Master'][this.ai] };
      Online.stop(); store.del('active');
      G.online = false; G.variant = 'amazon';
      Game.start({ mode: 'practice', myColor: c, players: players, tc: { m: this.tc[0], inc: this.tc[1] }, aiLevel: this.ai });
    },
    startSearch: function (mode, tc) {
      var self = this; this.mode = mode; this.tc = tc.slice(); this.searching = true;
      $('#search-title').textContent = mode === 'ranked' ? 'Ranked' : 'Casual';
      $('#search-text').textContent = 'Mencari lawan…';
      $('#se-avatar').src = avatarUrl(Profile.avatar); $('#se-name').textContent = Profile.name;
      $('#se-elo').textContent = (mode === 'ranked' ? 'ELO ' + Profile.elo + ' · ' : '') + tcText(tc[0], tc[1]);
      UI.show('search');
      var t0 = Date.now(), fx = $('#loading-fx'); fx.style.width = fx.style.height = '150px';
      if (this.loadingFx) this.loadingFx.stop();
      this.loadingFx = settings.anim ? playSprite(fx, 'loading', true) : null;
      clearInterval(this.searchT);
      this.searchT = setInterval(function () {
        var s = Math.floor((Date.now() - t0) / 1000); $('#search-sub').textContent = fmtTime(s * 1000, true);
      }, 500);
      (function poll() {
        if (!self.searching) return;
        Net.rpcP('chess_find_match', { p_id: Profile.id, p_mode: mode, p_tc_min: tc[0], p_tc_inc: tc[1] }).then(function (r) {
          if (!self.searching) return;
          if (r && r.status === 'matched') { self.stopSearch(false); sfx.play('notify'); toast('Lawan ditemukan!'); Online.enter(r.room); return; }
          setTimeout(poll, 1800);
        }, function (e) {
          if (!self.searching) return;
          $('#search-text').textContent = 'Menyambung ulang…'; setTimeout(poll, 2500);
        });
      })();
    },
    stopSearch: function (cancel) {
      this.searching = false; clearInterval(this.searchT);
      if (this.loadingFx) { this.loadingFx.stop(); this.loadingFx = null; }
      if (cancel) { Net.rpc('chess_cancel_match', { p_id: Profile.id }).catch(function () { }); UI.show('menu'); }
    },
    /* ---- privat ---- */
    pvReset: function () {
      $('#pv-form').classList.remove('hidden'); $('#pv-wait').classList.add('hidden');
      this.pvTab('create');
      $$('#pv-color button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === Modes.pv.color); });
      $$('#pv-variant button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === Modes.pv.variant); });
      this.fillTime($('#pv-tc'), $('#pv-tc-help'), TC_PRESETS, this.pv.tc, function (v) { Modes.pv.tc = v; });
    },
    pvTab: function (t) {
      $$('#pv-tabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.t === t); });
      $('#pv-create').classList.toggle('hidden', t !== 'create'); $('#pv-join').classList.toggle('hidden', t !== 'join');
    },
    pvShowWait: function (room) {
      $('#pv-form').classList.add('hidden'); $('#pv-wait').classList.remove('hidden'); $('#pv-code').textContent = room.code;
      Modes.pvTab('create');
    },
    pvCreate: function () {
      var btn = $('#btn-pv-create'); btn.disabled = true;
      Net.rpcP('chess_create_room', { p_id: Profile.id, p_color: this.pv.color, p_tc_min: this.pv.tc[0], p_tc_inc: this.pv.tc[1], p_variant: this.pv.variant }).then(function (room) {
        btn.disabled = false; Modes.pvShowWait(room); Online.waitForGuest(room);
      }, function (e) { btn.disabled = false; toast(errMsg(e), true); });
    },
    pvJoin: function (code) {
      code = (code || $('#pv-input').value).trim().toUpperCase();
      if (code.length < 4) { toast('Masukkan kode undangan', true); return; }
      var btn = $('#btn-pv-join'); btn.disabled = true;
      Net.rpcP('chess_join_room', { p_id: Profile.id, p_code: code }).then(function (room) {
        btn.disabled = false; sfx.play('notify'); Online.enter(room);
      }, function (e) { btn.disabled = false; toast(errMsg(e), true); });
    },
    pvLink: function () { return location.origin + location.pathname + '?room=' + $('#pv-code').textContent; }
  };

  /* ============================== leaderboard ============================== */
  function loadLeaderboard() {
    var list = $('#lb-list'), me = $('#lb-me'), empty = $('#lb-empty');
    if (!Net.available()) { list.innerHTML = ''; me.classList.add('hidden'); empty.classList.remove('hidden'); empty.textContent = 'Leaderboard membutuhkan server Supabase (lihat README).'; return; }
    list.innerHTML = '<p class="note"><span class="spin" style="display:inline-block;vertical-align:middle"></span> Memuat…</p>'; empty.classList.add('hidden');
    Net.rpcP('chess_leaderboard', { p_id: Profile.id, p_limit: 50 }).then(function (d) {
      var rows = d.rows || [];
      function row(r) {
        var fr = r.rank === 1 ? 'gold' : r.rank === 2 ? 'silver' : r.rank === 3 ? 'bronze' : '';
        return '<div class="lb-row r' + r.rank + (r.me ? ' me' : '') + '"><span class="rk">' + r.rank + '</span><span class="fr"><img class="a" src="' + avatarUrl(r.avatar) + '" alt="">' +
          (fr ? '<img class="f" src="assets/a/frame_' + fr + '.svg" alt="">' : '') + '</span><span class="nm"><b>' + esc(r.name) + (r.me ? ' (kamu)' : '') + '</b><small>' + r.games + ' main · ' + r.wins + 'M ' + r.draws + 'S ' + r.losses + 'K</small></span><span class="el">' + r.elo + '</span></div>';
      }
      list.innerHTML = rows.map(row).join('');
      empty.classList.toggle('hidden', rows.length > 0); empty.textContent = 'Belum ada pemain di papan peringkat. Mainkan satu pertandingan Ranked untuk masuk!';
      var mine = d.me && !rows.some(function (r) { return r.me; });
      me.classList.toggle('hidden', !mine); if (mine) { d.me.me = true; me.innerHTML = '<p class="note" style="text-align:left;margin:0 0 6px">Peringkatmu</p>' + row(d.me); }
    }, function (e) { list.innerHTML = '<p class="note">' + esc(errMsg(e)) + '</p>'; });
  }

  /* ============================== init & event ============================== */
  function bind() {
    $$('[data-go]').forEach(function (b) {
      b.addEventListener('click', function () {
        var t = b.dataset.go; sfx.unlock();
        if (t === 'leader') { UI.show('leader'); loadLeaderboard(); }
        else if (t === 'profile') { UI.show('profile'); UI.refreshProfile(); if (Net.available()) Profile.pushServer().catch(function () { }); }
        else if (t === 'settings') { $('#set-server').textContent = Net.configured ? (Net.available() ? 'Server: terhubung ke Supabase.' : 'Server: pustaka Supabase gagal dimuat.') : 'Server: belum dikonfigurasi (config.js kosong). Hanya mode Latihan aktif.'; UI.show('settings'); }
        else UI.show(t);
      });
    });
    $$('[data-back]').forEach(function (b) { b.addEventListener('click', function () { if (UI.cur === 'private' && Online.waiting) { /* tetap menunggu di latar */ } UI.show('menu'); }); });
    $$('.mode').forEach(function (b) { b.addEventListener('click', function () { Modes.open(b.dataset.mode); }); });
    $('#ai-levels').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; Modes.ai = +b.dataset.v; $$('#ai-levels button').forEach(function (x) { x.classList.toggle('on', x === b); }); });
    $('#ai-color').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; Modes.color = b.dataset.v; $$('#ai-color button').forEach(function (x) { x.classList.toggle('on', x === b); }); });
    $('#btn-setup-go').addEventListener('click', function () {
      if (Modes.mode === 'practice') Modes.startPractice(); else Modes.startSearch(Modes.mode, Modes.tc);
    });
    $('#btn-search-cancel').addEventListener('click', function () { Modes.stopSearch(true); });
    // privat
    $('#pv-tabs').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) Modes.pvTab(b.dataset.t); });
    $('#pv-color').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; Modes.pv.color = b.dataset.v; $$('#pv-color button').forEach(function (x) { x.classList.toggle('on', x === b); }); });
    $('#pv-variant').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; Modes.pv.variant = b.dataset.v; $$('#pv-variant button').forEach(function (x) { x.classList.toggle('on', x === b); }); });
    $('#btn-pv-create').addEventListener('click', function () { Modes.pvCreate(); });
    $('#btn-pv-join').addEventListener('click', function () { Modes.pvJoin(); });
    $('#pv-input').addEventListener('keydown', function (e) { if (e.key === 'Enter') Modes.pvJoin(); });
    $('#pv-input').addEventListener('input', function () { this.value = this.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
    $('#btn-pv-cancel').addEventListener('click', function () {
      var code = $('#pv-code').textContent; clearInterval(Online.waitPoll); Online.waiting = null; store.del('active');
      Net.rpc('chess_cancel_room', { p_id: Profile.id, p_code: code }).catch(function () { }); Modes.pvReset();
    });
    function copy(text, msg) {
      var done = function () { toast(msg); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, function () { fallback(); }); else fallback();
      function fallback() { var t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); done(); } catch (e) { toast(text); } t.remove(); }
    }
    $('#btn-pv-copy').addEventListener('click', function () { copy($('#pv-code').textContent, 'Kode disalin'); });
    $('#btn-pv-share').addEventListener('click', function () {
      var url = Modes.pvLink(), code = $('#pv-code').textContent;
      if (navigator.share) navigator.share({ title: 'Rizchess', text: 'Main catur denganku! Kode room: ' + code, url: url }).catch(function () { });
      else copy(url, 'Link undangan disalin');
    });
    $('#resume-card').addEventListener('click', function () {
      if (G.active && G.online && !G.over) UI.show('game');
      else if (Online.waiting) { UI.show('private'); }
    });
    // game
    $('#btn-game-back').addEventListener('click', function () {
      if (G.over) { leaveGame(); return; }
      if (G.online) {
        UI.confirm('Keluar ke menu?', 'Pertandingan tetap berjalan dan waktumu terus berkurang. Kamu bisa kembali lewat tombol "Pertandingan berlangsung".', 'Ke menu').then(function (ok) { if (ok) UI.show('menu'); });
      } else if (G.game && G.game.moves.length) {
        UI.confirm('Keluar dari latihan?', 'Permainan saat ini akan hilang.', 'Keluar', true).then(function (ok) { if (ok) leaveGame(); });
      } else leaveGame();
    });
    $('#btn-flip').addEventListener('click', function () {
      BV.orient = -BV.orient; BV.render(G.game.pos); Game.refresh();
    });
    $('#act-undo').addEventListener('click', function () { Game.undo(); });
    $('#act-resign').addEventListener('click', function () {
      if (G.over) return;
      UI.confirm('Menyerah?', 'Kamu akan dianggap kalah' + (G.mode === 'ranked' ? ' dan rating akan berkurang.' : '.'), 'Menyerah', true).then(function (ok) {
        if (!ok || G.over) return;
        var opp = G.myColor === WHITE ? 'black' : 'white';
        if (G.online) Online.send('rs', {});
        endGame(opp, 'resign');
      });
    });
    $('#act-draw').addEventListener('click', function () {
      if (G.over || !G.online) return;
      if (Date.now() - G.lastOffer < 15000) { toast('Tunggu sebentar sebelum menawarkan lagi'); return; }
      G.lastOffer = Date.now(); G.drawOfferPending = true; Online.send('do', {}); toast('Tawaran remis dikirim');
    });
    $('#act-restart').addEventListener('click', function () {
      if (G.mode === 'practice') {
        var go = function () { Modes.startPractice(); };
        if (G.game.moves.length && !G.over) UI.confirm('Restart latihan?', 'Permainan saat ini akan diulang dari awal.', 'Restart', true).then(function (ok) { if (ok) go(); });
        else go();
      } else if (G.over) {
        if (G.mode === 'ranked') { var tc = G.tc; leaveGame(true); Modes.startSearch('ranked', tc); }
        else { Online.rematch(); Result.show(); }
      }
    });
    $('#modal').addEventListener('click', function (e) { if (e.target.id === 'modal' && !this.dataset.lock) UI.closeModal(); });
    // profil
    $('#pf-avatars').innerHTML = AVATARS.map(function (a, i) { return '<button data-v="' + (i + 1) + '" aria-label="Avatar ' + (i + 1) + '"><img src="assets/a/' + a + '.webp" alt=""></button>'; }).join('');
    $('#pf-avatars').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; Profile.avatar = +b.dataset.v; store.set('avatar', Profile.avatar); UI.refreshProfile(); });
    $('#btn-pf-save').addEventListener('click', function () {
      var n = $('#pf-name').value.replace(/[<>]/g, '').trim().slice(0, 16);
      if (n.length < 2) { toast('Nama minimal 2 huruf', true); return; }
      Profile.name = n; store.set('name', n); store.set('avatar', Profile.avatar);
      UI.refreshProfile();
      if (Net.available()) Profile.pushServer().then(function () { toast('Profil disimpan'); }, function (e) { toast('Tersimpan di perangkat. ' + errMsg(e), true); }); else toast('Profil disimpan');
    });
    $('#btn-lb-refresh').addEventListener('click', loadLeaderboard);
    // chat
    $('#act-chat').addEventListener('click', function () { Chat.show(); });
    $('#chat-close').addEventListener('click', function () { Chat.hide(); });
    $('#chat').addEventListener('click', function (e) { if (e.target.id === 'chat') Chat.hide(); });
    $('#chat-form').addEventListener('submit', function (e) { e.preventDefault(); var i = $('#chat-input'); Chat.send(i.value); i.value = ''; });
    $('#chat-chips').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) Chat.send(b.textContent); });
    $('#set-intro').checked = !store.get('introHide', false);
    $('#set-intro').addEventListener('change', function () { store.set('introHide', !this.checked); });
    // pengaturan
    [['sound', '#set-sound'], ['hints', '#set-hints'], ['anim', '#set-anim'], ['vib', '#set-vib']].forEach(function (x) {
      $(x[1]).addEventListener('change', function () { settings[x[0]] = this.checked; store.set('settings', settings); applySettings(); if (x[0] === 'sound' && this.checked) sfx.play('notify'); if (G.active) Game.drawHL(); });
    });
    // jaringan & visibilitas
    window.addEventListener('online', function () { Online.paintNet(); if (G.online) { Online.sync(); } toast('Kembali online'); });
    window.addEventListener('offline', function () { Online.paintNet(); toast('Koneksi terputus — mencoba menyambung ulang…', true); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden && G.online && G.active) Online.sync(); });
    window.addEventListener('resize', function () { if (G.active) Game.history(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { if (Chat.open) Chat.hide(); else if (!$('#modal').classList.contains('hidden') && !$('#modal').dataset.lock) UI.closeModal(); } });
  }


  /* ============================== chat (pemain ↔ pemain, dan ↔ AI) ============================== */
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
  var PVAL = { 1: 1, 2: 3, 3: 3, 4: 5, 5: 9, 6: 0, 7: 3, 8: 12 };
  var Chat = {
    msgs: [], unread: 0, open: false, lastSend: 0, token: 0, lastEventPly: -9,
    reset: function () {
      this.msgs = []; this.unread = 0; this.token++; this.lastEventPly = -9;
      this.setTyping(false); this.chips(); this.render(); this.badge();
      if (G.mode === 'practice') {
        var self = this, tk = this.token;
        setTimeout(function () {
          if (tk !== self.token || !G.active || G.mode !== 'practice') return;
          self.add(AI_NAMES[G.aiLevel], pick(['Halo ' + Profile.name + '! Aku ' + AI_NAMES[G.aiLevel] + '. Ingat, di sini Menteri sudah diganti Amazon — jangan remehkan diagonalnya.', 'Selamat datang, ' + Profile.name + '. Siap bermain? Ketik apa saja, aku akan menjawab.', 'Halo! Tanyakan apa saja soal posisi, waktu, atau Amazon. Semoga beruntung!']), false, true);
        }, 900);
      }
    },
    chips: function () {
      var list = G.mode === 'practice' ? ['Halo 👋', 'Siapa yang unggul?', 'Kasih saran langkah', 'Apa itu Amazon?', 'Sisa waktu?'] : ['Halo 👋', 'Bagus! 👍', 'Hati-hati…', 'GG 🤝', 'Ayo lanjut'];
      $('#chat-chips').innerHTML = list.map(function (t) { return '<button type="button">' + esc(t) + '</button>'; }).join('');
    },
    badge: function () { var b = $('#chat-badge'); b.textContent = this.unread > 9 ? '9+' : this.unread; b.classList.toggle('hidden', !this.unread); },
    show: function () {
      var o = G.players[-G.myColor]; $('#chat-who').textContent = o ? '· ' + o.name : '';
      $('#chat').classList.remove('hidden'); this.open = true; this.unread = 0; this.badge(); this.render();
      if (window.matchMedia('(min-width:900px)').matches) setTimeout(function () { $('#chat-input').focus(); }, 60);
    },
    hide: function () { $('#chat').classList.add('hidden'); this.open = false; },
    setTyping: function (on) { $('#chat-typing').classList.toggle('hidden', !on); this.scroll(); },
    scroll: function () { var l = $('#chat-log'); l.scrollTop = l.scrollHeight; },
    bubble: function (m) {
      return '<div class="msg ' + (m.m ? 'me' : 'them') + '">' + (m.m ? '' : '<small>' + esc(m.f) + '</small>') + '<p>' + esc(m.t) + '</p></div>';
    },
    render: function () {
      var l = $('#chat-log');
      l.innerHTML = this.msgs.length ? this.msgs.map(this.bubble).join('') : '<p class="chat-empty">' + (G.mode === 'practice' ? 'Ketik pesan — AI akan menjawab. Coba tanya posisi, waktu, atau minta saran.' : 'Kirim pesan ke lawanmu. Chat hanya ada selama pertandingan.') + '</p>';
      this.scroll();
    },
    add: function (from, text, mine, quiet) {
      this.msgs.push({ f: from, t: text, m: mine }); if (this.msgs.length > 80) this.msgs.shift();
      if (this.open) { this.render(); }
      else if (!mine) { this.unread++; this.badge(); if (!quiet) { sfx.play('notify'); } toast(from + ': ' + text.slice(0, 60)); }
    },
    clean: function (t) { return String(t || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140); },
    send: function (raw) {
      var t = this.clean(raw); if (!t || !G.active) return;
      if (Date.now() - this.lastSend < 700) return; this.lastSend = Date.now();
      this.add(Profile.name, t, true);
      if (G.online) Online.send('ch', { t: t });
      else if (G.mode === 'practice') this.aiRespond(t);
    },
    incoming: function (p) {
      var t = this.clean(p && p.t); if (!t) return;
      var o = G.players[-G.myColor]; this.add(o ? o.name : 'Lawan', t, false);
    },
    /* ---- AI: pemahaman maksud (aturan lokal, tanpa layanan eksternal) ---- */
    aiRespond: function (text) {
      var self = this, tk = ++this.token;
      this.setTyping(true);
      this.reply(text).then(function (ans) {
        return sleep(600 + Math.min(1300, ans.length * 16)).then(function () { return ans; });
      }).then(function (ans) {
        if (tk !== self.token || !G.active || G.mode !== 'practice') return;
        self.setTyping(false); self.add(AI_NAMES[G.aiLevel], ans, false);
      });
    },
    advantage: function () { // keunggulan AI dalam centipawn
      var pos = G.game.pos, v = E.evaluate(pos), white = pos.turn === WHITE ? v : -v;
      return G.myColor === WHITE ? -white : white;
    },
    reply: function (text) {
      var q = text.toLowerCase(), pos = G.game.pos, lv = G.aiLevel, me = G.myColor, strong = lv >= 3;
      var has = function (re) { return re.test(q); };
      var adv = this.advantage(), n = G.game.moves.length, myTurn = pos.turn === me;
      if (G.over && G.result) {
        if (has(/main lagi|rematch|ulang|lagi/)) return Promise.resolve('Boleh! Tekan "Restart" untuk mulai pertandingan baru.');
        return Promise.resolve(pick(['Pertandingan sudah selesai. Mau main lagi? Tekan Restart.', 'Itu permainan yang seru. Siap untuk ronde berikutnya?']));
      }
      if (has(/\b(hint|petunjuk|saran|bantu|bantuan|tolong)\b|langkah terbaik|apa langkah|harus jalan|gimana langkah/)) {
        if (!myTurn) return Promise.resolve('Sekarang giliranku, tunggu sebentar. Setelah aku melangkah, tanya lagi ya.');
        if (n === 0) return Promise.resolve('Untuk pembuka, kuasai pusat: coba e4 atau d4, lalu keluarkan kuda. Siapkan jalur diagonal untuk Amazon-mu.');
        var moves = G.game.moves.slice();
        return AIEngine.think(moves, 3).then(function (uci) {
          if (!uci || G.game.moves.length !== moves.length) return 'Aku belum menemukan saran yang pasti. Cek bidak yang terancam dulu.';
          var m = E.uciToMove(G.game.pos, uci); if (m < 0) return 'Cek dulu apakah ada bidakmu yang terancam.';
          return pick(['Menurutku ' + E.san(G.game.pos, m) + ' layak dicoba.', 'Coba pikirkan ' + E.san(G.game.pos, m) + '. Itu langkah yang cukup solid.', 'Kalau aku di posisimu, aku akan melihat ' + E.san(G.game.pos, m) + '.']);
        });
      }
      if (has(/amazon|evolusi|berevolusi/)) {
        var info = 'Amazon bergerak diagonal maksimal 3 kotak dan tidak bisa melompat. Saat berhenti di baris terakhir lawan, ia berevolusi permanen jadi Queen + Knight.';
        var mineA = null;
        for (var s = 0; s < 64; s++) if (pos.b[s] === me * E.A) mineA = s;
        if (mineA != null) { var prog = me === WHITE ? 7 - (mineA >> 3) : (mineA >> 3); info += ' Amazon-mu di ' + E.sqName(mineA) + ' butuh sekitar ' + Math.max(1, Math.ceil(prog / 3)) + ' langkah lagi untuk berevolusi.'; }
        else { var ev = false; for (var s2 = 0; s2 < 64; s2++) if (pos.b[s2] === me * E.E) ev = true; if (ev) info += ' Amazon-mu sudah berevolusi — manfaatkan!'; }
        return Promise.resolve(info);
      }
      if (has(/menteri|mentri|queen|ratu/)) return Promise.resolve('Di Rizchess, Menteri (Queen) diganti Amazon di d1/d8. Queen baru bisa muncul lewat promosi pion atau evolusi Amazon.');
      if (has(/siapa.*(menang|unggul)|unggul|posisi|evaluasi|skor|gimana (permainan|game)|menang ga|menang nggak/)) {
        var t;
        if (adv > 300) t = 'Terus terang, aku unggul jauh sekarang. Tapi catur belum selesai sampai skakmat.';
        else if (adv > 90) t = 'Aku sedikit unggul. Masih banyak peluang untukmu.';
        else if (adv >= -90) t = 'Posisinya seimbang. Siapa yang lebih teliti akan menang.';
        else if (adv >= -300) t = 'Kamu agak unggul sekarang. Pertahankan dan jaga rajamu.';
        else t = 'Kamu unggul jauh. Aku harus bekerja keras untuk bertahan.';
        return Promise.resolve(t + (E.inCheck(pos, pos.turn) ? ' Dan ada skak di papan!' : ''));
      }
      if (has(/waktu|jam|clock|timer|sisa/)) return Promise.resolve('Sisa waktumu ' + fmtTime(remaining(me)) + ', waktuku ' + fmtTime(remaining(-me)) + '. Standar FIDE Rapid 15+10.');
      if (has(/giliran/)) return Promise.resolve(myTurn ? 'Giliranmu sekarang.' : 'Giliranku — aku sedang berpikir.');
      if (has(/langkah ke|berapa langkah|sudah berapa/)) return Promise.resolve('Sudah ' + Math.ceil(n / 2) + ' langkah penuh dimainkan.');
      if (has(/siapa kamu|namamu|nama kamu|kamu siapa|kamu ai|robot|bot\b/)) return Promise.resolve('Aku ' + AI_NAMES[lv] + ', lawan latihanmu di Rizchess. Aku dijalankan langsung di perangkatmu dengan mesin catur yang paham Amazon.');
      if (has(/level|susah|sulit|mudah|gampang|jago|kuat/)) return Promise.resolve(['', 'Aku masih pemula, kadang suka salah langkah.', 'Aku di level menengah: paham taktik dasar.', 'Aku di level sulit, berpikir beberapa langkah ke depan.', 'Aku di level Master. Hati-hati dengan setiap langkahmu.'][lv]);
      if (has(/apa kabar|gimana kabar|how are/)) return Promise.resolve(pick(['Baik! Siap menikmati pertandingan ini. Kamu sendiri?', 'Sangat baik. Papan ini membuatku bersemangat.']));
      if (has(/terima kasih|makasih|thanks|thx|tengkyu/)) return Promise.resolve(pick(['Sama-sama!', 'Dengan senang hati. Lanjut bermain?']));
      if (has(/remis|seri|draw/)) return Promise.resolve(strong ? 'Aku belum mau remis. Buktikan dulu kamu bisa bertahan.' : 'Hmm, menurutku permainan ini masih panjang. Lanjut dulu.');
      if (has(/menyerah|nyerah|resign|capek|susah banget/)) return Promise.resolve('Jangan menyerah dulu! Tarik napas, cari bidakmu yang bisa bergerak aktif.');
      if (has(/tips|strategi|cara main|belajar|saran umum/)) return Promise.resolve(pick(['Kuasai pusat papan, keluarkan bidak ringan, dan amankan rajamu dengan rokade.', 'Jaga Amazon-mu tetap aman; jalurnya hanya diagonal, jadi jangan sampai terblokir pionmu sendiri.', 'Sebelum melangkah, selalu cek: apa yang diserang lawan setelah langkahmu?']));
      if (has(/bodoh|goblok|noob|payah|jelek|bego|sampah|anjing/)) return Promise.resolve(pick(['Santai saja. Kita di sini untuk bermain catur yang seru.', 'Biar papan yang bicara. Giliran siapa sekarang?']));
      if (has(/haha|wkwk|lol|hehe|😂|🤣/)) return Promise.resolve(pick(['Hehe 😄', 'Wkwk, lanjut main yuk.']));
      if (has(/bagus|keren|mantap|hebat|pintar|jago banget|gg|good game|nice|wow/)) return Promise.resolve(pick(['Terima kasih! Kamu juga bermain bagus.', 'Makasih, tapi permainan belum selesai 😉', 'Aku hargai itu. Kita lihat siapa yang unggul di akhir.']));
      if (has(/halo|hai\b|hi\b|hello|hey|p\b|selamat|assalam|pagi|siang|sore|malam/)) return Promise.resolve(pick(['Halo, ' + Profile.name + '! Semoga langkahmu jitu.', 'Hai! Siap lanjut bermain?', 'Halo! Ada yang ingin kamu tanyakan soal posisi?']));
      if (has(/\?$|apa |kenapa|mengapa|bagaimana|gimana|kapan|dimana|di mana/)) return Promise.resolve(pick(['Pertanyaan bagus. Coba tanya soal posisi, waktu, saran langkah, atau aturan Amazon — itu yang paling aku kuasai.', 'Aku paling paham soal permainan ini: posisi, waktu, langkah, dan Amazon. Mau tanya yang mana?']));
      return Promise.resolve(pick(['Menarik. Sekarang fokus ke papan — ' + (myTurn ? 'giliranmu.' : 'giliranku.'), 'Aku mendengarkan. Tanya soal posisi atau minta saran kapan saja.', 'Hm, oke! Lanjut bermain?']));
    },
    /* ---- komentar spontan AI ---- */
    say: function (lines, delay) {
      var self = this, tk = this.token;
      setTimeout(function () { if (tk !== self.token || !G.active || G.mode !== 'practice') return; self.add(AI_NAMES[G.aiLevel], pick(lines), false, true); }, delay || 900);
    },
    onMove: function (info, st) {
      if (G.mode !== 'practice' || !G.active) return;
      var mine = info.color === G.myColor, n = G.game.moves.length;
      if (info.evolve) { this.lastEventPly = n; this.say(mine ? ['Amazon-mu berevolusi! Sekarang jadi Queen + Knight. Aku harus waspada.', 'Evolusi yang berbahaya. Aku akan coba mengimbanginya.'] : ['Amazon-ku berevolusi! Sekarang aku punya Queen + Knight 😎', 'Evolusi selesai. Hati-hati dengan lompatan Knight-ku.']); return; }
      if (n - this.lastEventPly < 4 || Math.random() > 0.55) return;
      if (info.captured && PVAL[Math.abs(info.captured)] >= 3) { this.lastEventPly = n; this.say(mine ? ['Wah, kamu mengambil bidak pentingku. Bagus!', 'Aduh. Itu kerugian bagiku.'] : ['Maaf, bidakmu kuambil.', 'Pertukaran yang menguntungkan, kurasa.']); }
      else if (st.check && !st.over) { this.lastEventPly = n; this.say(mine ? ['Skak! Aku harus melindungi rajaku.', 'Hmm, skak dari kamu. Tidak buruk.'] : ['Skak. Lindungi rajamu!', 'Raja-mu sedang diserang.']); }
    },
    onEnd: function (mine, reason) {
      if (G.mode !== 'practice') return;
      this.say(mine === 1 ? ['Selamat, kamu menang! Permainan yang bagus. Mau ronde lagi?', 'GG! Kamu bermain lebih baik hari ini.'] : mine === -1 ? ['GG! Permainan yang seru. Mau coba lagi?', 'Aku menang kali ini, tapi kamu sempat menekanku.'] : ['Seri! Pertarungan yang seimbang.', 'Hasil imbang. Mau ronde berikutnya?'], 1000);
    }
  };

  var Intro = {
    close: function () { var el = $('#intro'); el.classList.add('leaving'); setTimeout(function () { el.classList.add('hidden'); el.classList.remove('leaving'); }, 420); },
    init: function (show) {
      var el = $('#intro');
      $('#btn-intro').addEventListener('click', function () { sfx.unlock(); sfx.play('notify'); Intro.close(); });
      $('#btn-intro-never').addEventListener('click', function () { store.set('introHide', true); $('#set-intro').checked = false; sfx.unlock(); Intro.close(); toast('Intro disembunyikan. Aktifkan lagi di Pengaturan.'); });
      if (show && !store.get('introHide', false)) el.classList.remove('hidden');
    }
  };

  function boot() {
    Profile.init(); Net.init(); applySettings(); BV.init(); Input.init(); AIEngine.init(); bind();
    UI.refreshProfile(); UI.netPill(); UI.show('menu');
    var q = new URLSearchParams(location.search), room = (q.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    Net.ready = false;
    Intro.init(!room && !store.get('active', null));
    var boot = Net.available() ? Profile.pushServer().then(function () { Net.ready = true; UI.netPill(); }, function () { Net.ready = true; UI.netPill(); }) : Promise.resolve();
    boot.then(function () {
      UI.refreshMenu();
      if (room && Net.available()) {
        try { history.replaceState(null, '', location.pathname); } catch (e) { }
        Modes.mode = 'private'; Modes.pvReset(); Modes.pvTab('join'); $('#pv-input').value = room; UI.show('private');
        toast('Bergabung ke room ' + room + '…'); Modes.pvJoin(room);
      } else if (room) { Modes.noServer(); }
      else return Online.resume();
    });
    setInterval(function () { if (Net.available() && !G.active && UI.cur === 'menu') UI.refreshMenu(); }, 15000);
  }
  window.CHESS_DEBUG = { G: G, Game: Game, BV: BV, Online: Online, Net: Net, Profile: Profile, Modes: Modes };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
