/* CHESS — mesin catur + bidak Amazon + AI.
 * Dipakai oleh halaman (script.js), Web Worker (ai-worker.js) dan pengujian Node.
 *
 * Papan: indeks sq = rank*8 + file. rank 0 = baris awal putih, file 0 = kolom a.
 * Bidak: bilangan bertanda. Putih positif, hitam negatif.
 *   1 P  2 N  3 B  4 R  5 Q  6 K  7 A (Amazon mode awal)  8 E (Amazon evolusi)
 *
 * ATURAN AMAZON
 *  - Mode awal : bergerak diagonal (membentuk X) maksimal 3 kotak, tidak bisa melompat.
 *                Menangkap bidak lawan pertama yang ada di jalurnya (juga maks 3 kotak).
 *  - Evolusi   : saat berhenti di baris terakhir wilayah lawan (rank 8 untuk putih,
 *                rank 1 untuk hitam) berubah PERMANEN menjadi Queen + Knight.
 *  - Posisi awal: Amazon menggantikan Queen di kotak d1 / d8.
 */
(function (root) {
  'use strict';

  var P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6, A = 7, E = 8;
  var WHITE = 1, BLACK = -1;
  var AMAZON_START = true; // Amazon menggantikan Queen

  // ---------- tabel pra-hitung ----------
  var DIRS = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]]; // 0..3 lurus, 4..7 diagonal
  var RAYS = [];   // RAYS[sq][dir] = array kotak
  var KN = [], KG = [];
  (function () {
    var KNM = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
    for (var sq = 0; sq < 64; sq++) {
      var f = sq & 7, r = sq >> 3, rays = [];
      for (var d = 0; d < 8; d++) {
        var a = [], x = f + DIRS[d][0], y = r + DIRS[d][1];
        while (x >= 0 && x < 8 && y >= 0 && y < 8) { a.push(y * 8 + x); x += DIRS[d][0]; y += DIRS[d][1]; }
        rays.push(a);
      }
      RAYS.push(rays);
      var kn = [], kg = [];
      for (var i = 0; i < 8; i++) {
        var nx = f + KNM[i][0], ny = r + KNM[i][1];
        if (nx >= 0 && nx < 8 && ny >= 0 && ny < 8) kn.push(ny * 8 + nx);
        nx = f + DIRS[i][0]; ny = r + DIRS[i][1];
        if (nx >= 0 && nx < 8 && ny >= 0 && ny < 8) kg.push(ny * 8 + nx);
      }
      KN.push(kn); KG.push(kg);
    }
  })();

  var CR = new Uint8Array(64).fill(15);
  CR[0] = 15 & ~2; CR[7] = 15 & ~1; CR[4] = 15 & ~3;
  CR[56] = 15 & ~8; CR[63] = 15 & ~4; CR[60] = 15 & ~12;

  // ---------- zobrist ----------
  var seed = 0x9e3779b9;
  function rnd() { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed >>> 0; }
  var Z1 = [], Z2 = [];
  for (var zi = 0; zi < 16 * 64; zi++) { Z1.push(rnd()); Z2.push(rnd()); }
  var ZT1 = rnd(), ZT2 = rnd(), ZC1 = [], ZC2 = [], ZE1 = [], ZE2 = [];
  for (var zc = 0; zc < 16; zc++) { ZC1.push(rnd()); ZC2.push(rnd()); }
  for (var ze = 0; ze < 8; ze++) { ZE1.push(rnd()); ZE2.push(rnd()); }
  function zidx(piece, sq) { return ((piece > 0 ? piece : 8 - piece) << 6) | sq; } // piece<0: 8+|piece|

  // ---------- posisi ----------
  function Position() {
    this.b = new Int8Array(64);
    this.turn = WHITE;
    this.castle = 0;
    this.ep = -1;
    this.half = 0;
    this.full = 1;
    this.ksq = [0, 4, 60]; // [_, putih, hitam]
    this.h1 = 0; this.h2 = 0;
    this.sp = 0;
    this.uCap = new Int8Array(2048); this.uEpc = new Uint8Array(2048); this.uMoved = new Int8Array(2048);
    this.uCastle = new Uint8Array(2048); this.uEp = new Int8Array(2048);
    this.uHalf = new Int16Array(2048); this.uMove = new Int32Array(2048);
    this.uH1 = new Uint32Array(2048); this.uH2 = new Uint32Array(2048);
  }
  function kidx(c) { return c === WHITE ? 1 : 2; }

  Position.prototype.computeHash = function () {
    var h1 = 0, h2 = 0;
    for (var s = 0; s < 64; s++) {
      var p = this.b[s];
      if (p) { var z = zidx(p, s); h1 ^= Z1[z]; h2 ^= Z2[z]; }
    }
    if (this.turn === BLACK) { h1 ^= ZT1; h2 ^= ZT2; }
    h1 ^= ZC1[this.castle]; h2 ^= ZC2[this.castle];
    if (this.ep >= 0) { h1 ^= ZE1[this.ep & 7]; h2 ^= ZE2[this.ep & 7]; }
    this.h1 = h1 >>> 0; this.h2 = h2 >>> 0;
  };

  Position.prototype.clone = function () {
    var p = new Position();
    p.b.set(this.b); p.turn = this.turn; p.castle = this.castle; p.ep = this.ep;
    p.half = this.half; p.full = this.full; p.ksq = this.ksq.slice(); p.h1 = this.h1; p.h2 = this.h2;
    return p;
  };

  var START_FEN_STD = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  var START_FEN_AMAZON = 'rnbakbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBAKBNR w KQkq - 0 1';
  var PCH = { p: P, n: N, b: B, r: R, q: Q, k: K, a: A, e: E };

  function fromFen(fen) {
    var pos = new Position();
    var parts = fen.trim().split(/\s+/);
    var rows = parts[0].split('/');
    for (var i = 0; i < 8; i++) {
      var rank = 7 - i, file = 0, row = rows[i];
      for (var j = 0; j < row.length; j++) {
        var ch = row[j];
        if (ch >= '1' && ch <= '8') { file += +ch; continue; }
        var low = ch.toLowerCase(), t = PCH[low];
        var c = ch === low ? BLACK : WHITE;
        pos.b[rank * 8 + file] = t * c;
        if (t === K) pos.ksq[kidx(c)] = rank * 8 + file;
        file++;
      }
    }
    pos.turn = parts[1] === 'b' ? BLACK : WHITE;
    var cs = parts[2] || '-', cb = 0;
    if (cs.indexOf('K') >= 0) cb |= 1; if (cs.indexOf('Q') >= 0) cb |= 2;
    if (cs.indexOf('k') >= 0) cb |= 4; if (cs.indexOf('q') >= 0) cb |= 8;
    pos.castle = cb;
    pos.ep = (parts[3] && parts[3] !== '-') ? (parts[3].charCodeAt(0) - 97) + (parts[3].charCodeAt(1) - 49) * 8 : -1;
    pos.half = +(parts[4] || 0); pos.full = +(parts[5] || 1);
    pos.computeHash();
    return pos;
  }
  function toFen(pos) {
    var CH = ['', 'p', 'n', 'b', 'r', 'q', 'k', 'a', 'e'], out = [];
    for (var r = 7; r >= 0; r--) {
      var s = '', empty = 0;
      for (var f = 0; f < 8; f++) {
        var p = pos.b[r * 8 + f];
        if (!p) { empty++; continue; }
        if (empty) { s += empty; empty = 0; }
        var ch = CH[Math.abs(p)]; s += p > 0 ? ch.toUpperCase() : ch;
      }
      if (empty) s += empty;
      out.push(s);
    }
    var c = (pos.castle & 1 ? 'K' : '') + (pos.castle & 2 ? 'Q' : '') + (pos.castle & 4 ? 'k' : '') + (pos.castle & 8 ? 'q' : '');
    return out.join('/') + ' ' + (pos.turn === WHITE ? 'w' : 'b') + ' ' + (c || '-') + ' ' +
      (pos.ep >= 0 ? sqName(pos.ep) : '-') + ' ' + pos.half + ' ' + pos.full;
  }
  function newPosition(opts) {
    var amazon = !opts || opts.amazon !== false;
    return fromFen(amazon ? START_FEN_AMAZON : START_FEN_STD);
  }

  function sqName(s) { return String.fromCharCode(97 + (s & 7)) + (1 + (s >> 3)); }
  function nameSq(n) { return (n.charCodeAt(0) - 97) + (n.charCodeAt(1) - 49) * 8; }

  // ---------- serangan ----------
  function isAttacked(pos, sq, by) {
    var b = pos.b, f = sq & 7, i, a, p;
    // pion
    if (by === WHITE) {
      if (sq >= 8) {
        if (f > 0 && b[sq - 9] === P) return true;
        if (f < 7 && b[sq - 7] === P) return true;
      }
    } else if (sq < 56) {
      if (f > 0 && b[sq + 7] === -P) return true;
      if (f < 7 && b[sq + 9] === -P) return true;
    }
    // kuda (+ Amazon evolusi)
    a = KN[sq];
    for (i = 0; i < a.length; i++) { p = b[a[i]] * by; if (p === N || p === E) return true; }
    // raja
    a = KG[sq];
    for (i = 0; i < a.length; i++) { if (b[a[i]] * by === K) return true; }
    // lurus
    var d, ray, k;
    for (d = 0; d < 4; d++) {
      ray = RAYS[sq][d];
      for (k = 0; k < ray.length; k++) {
        p = b[ray[k]];
        if (p) { p *= by; if (p === R || p === Q || p === E) return true; break; }
      }
    }
    // diagonal
    for (d = 4; d < 8; d++) {
      ray = RAYS[sq][d];
      for (k = 0; k < ray.length; k++) {
        p = b[ray[k]];
        if (p) { p *= by; if (p === B || p === Q || p === E || (p === A && k < 3)) return true; break; }
      }
    }
    return false;
  }
  function inCheck(pos, color) { return isAttacked(pos, pos.ksq[kidx(color)], -color); }

  // ---------- pembangkit langkah ----------
  // m = from | to<<6 | promo<<12
  function mv(from, to, promo) { return from | (to << 6) | ((promo || 0) << 12); }
  function mFrom(m) { return m & 63; }
  function mTo(m) { return (m >> 6) & 63; }
  function mPromo(m) { return (m >> 12) & 15; }

  function genPseudo(pos, tactical, out) {
    var b = pos.b, us = pos.turn, them = -us, ep = pos.ep;
    var lastRank = us === WHITE ? 7 : 0, homeRank = us === WHITE ? 1 : 6;
    var s, p, t, i, d, ray, k, a, to, q, lim;
    for (s = 0; s < 64; s++) {
      p = b[s] * us;
      if (p <= 0) continue;
      var f = s & 7, r = s >> 3;
      if (p === P) {
        var fwd = s + 8 * us, nr = r + us;
        var promoRank = (nr === lastRank);
        if (b[fwd] === 0) {
          if (promoRank) { out.push(mv(s, fwd, Q), mv(s, fwd, N), mv(s, fwd, R), mv(s, fwd, B)); }
          else if (!tactical) {
            out.push(mv(s, fwd));
            if (r === homeRank && b[fwd + 8 * us] === 0) out.push(mv(s, fwd + 8 * us));
          }
        }
        for (i = -1; i <= 1; i += 2) {
          var nf = f + i; if (nf < 0 || nf > 7) continue;
          to = nr * 8 + nf;
          if (b[to] * us < 0) {
            if (promoRank) out.push(mv(s, to, Q), mv(s, to, N), mv(s, to, R), mv(s, to, B));
            else out.push(mv(s, to));
          } else if (to === ep && b[to] === 0) out.push(mv(s, to));
        }
      } else if (p === N || p === E) {
        a = KN[s];
        for (i = 0; i < a.length; i++) {
          to = a[i]; t = b[to] * us;
          if (t <= 0) {
            if (t < 0 || !tactical) out.push(mv(s, to));
          }
        }
      }
      if (p === B || p === Q || p === E || p === R || p === A) {
        var d0 = 0, d1 = 8;
        if (p === B || p === A) d0 = 4;
        else if (p === R) d1 = 4;
        lim = (p === A) ? 3 : 8;
        for (d = d0; d < d1; d++) {
          ray = RAYS[s][d];
          var n = ray.length < lim ? ray.length : lim;
          for (k = 0; k < n; k++) {
            to = ray[k]; t = b[to] * us;
            if (t > 0) break;
            if (t < 0) { out.push(mv(s, to)); break; }
            if (!tactical) out.push(mv(s, to));
            else if (p === A && (to >> 3) === lastRank) out.push(mv(s, to)); // evolusi = langkah taktis
          }
        }
      } else if (p === K) {
        a = KG[s];
        for (i = 0; i < a.length; i++) {
          to = a[i]; t = b[to] * us;
          if (t < 0 || (t === 0 && !tactical)) out.push(mv(s, to));
        }
        if (!tactical) {
          var hr = us === WHITE ? 0 : 56;
          if (s === hr + 4) {
            var ks = us === WHITE ? 1 : 4, qs = us === WHITE ? 2 : 8;
            if ((pos.castle & ks) && b[hr + 5] === 0 && b[hr + 6] === 0 && b[hr + 7] === R * us &&
              !isAttacked(pos, hr + 4, them) && !isAttacked(pos, hr + 5, them)) out.push(mv(s, hr + 6));
            if ((pos.castle & qs) && b[hr + 3] === 0 && b[hr + 2] === 0 && b[hr + 1] === 0 && b[hr] === R * us &&
              !isAttacked(pos, hr + 4, them) && !isAttacked(pos, hr + 3, them)) out.push(mv(s, hr + 2));
          }
        }
      }
    }
    return out;
  }

  // ---------- jalankan / batalkan ----------
  function makeMove(pos, m) {
    var b = pos.b, from = m & 63, to = (m >> 6) & 63, promo = (m >> 12) & 15;
    var us = pos.turn, piece = b[from], type = piece < 0 ? -piece : piece, cap = b[to];
    var sp = pos.sp++;
    pos.uCap[sp] = 0; pos.uEpc[sp] = 0; pos.uMoved[sp] = piece; pos.uCastle[sp] = pos.castle; pos.uEp[sp] = pos.ep;
    pos.uHalf[sp] = pos.half; pos.uMove[sp] = m; pos.uH1[sp] = pos.h1; pos.uH2[sp] = pos.h2;
    var h1 = pos.h1, h2 = pos.h2, z;
    // hapus ep & castle dari hash
    if (pos.ep >= 0) { h1 ^= ZE1[pos.ep & 7]; h2 ^= ZE2[pos.ep & 7]; }
    h1 ^= ZC1[pos.castle]; h2 ^= ZC2[pos.castle];

    var capSq = to;
    if (type === P && cap === 0 && (from & 7) !== (to & 7)) { capSq = to - 8 * us; cap = b[capSq]; pos.uEpc[sp] = 1; } // en passant
    if (cap) {
      pos.uCap[sp] = cap;
      z = zidx(cap, capSq); h1 ^= Z1[z]; h2 ^= Z2[z];
      b[capSq] = 0;
    }
    // pindahkan
    z = zidx(piece, from); h1 ^= Z1[z]; h2 ^= Z2[z];
    b[from] = 0;
    var np = piece;
    if (type === P) {
      if (promo) np = promo * us;
      else if ((to >> 3) === (us === WHITE ? 7 : 0)) np = Q * us; // jaga-jaga
    } else if (type === A && (to >> 3) === (us === WHITE ? 7 : 0)) {
      np = E * us; // EVOLUSI
    }
    b[to] = np;
    z = zidx(np, to); h1 ^= Z1[z]; h2 ^= Z2[z];
    if (type === K) {
      pos.ksq[kidx(us)] = to;
      if (to - from === 2) { // rokade sisi raja
        var rk = b[from + 3]; b[from + 3] = 0; b[from + 1] = rk;
        z = zidx(rk, from + 3); h1 ^= Z1[z]; h2 ^= Z2[z]; z = zidx(rk, from + 1); h1 ^= Z1[z]; h2 ^= Z2[z];
      } else if (from - to === 2) { // sisi ratu
        var rq = b[from - 4]; b[from - 4] = 0; b[from - 1] = rq;
        z = zidx(rq, from - 4); h1 ^= Z1[z]; h2 ^= Z2[z]; z = zidx(rq, from - 1); h1 ^= Z1[z]; h2 ^= Z2[z];
      }
    }
    pos.castle &= CR[from] & CR[to];
    pos.ep = -1;
    if (type === P && (to - from === 16 || from - to === 16)) {
      var epSq = (from + to) >> 1, tf = to & 7;
      if ((tf > 0 && b[to - 1] === -us * P) || (tf < 7 && b[to + 1] === -us * P)) pos.ep = epSq;
    }
    if (pos.ep >= 0) { h1 ^= ZE1[pos.ep & 7]; h2 ^= ZE2[pos.ep & 7]; }
    h1 ^= ZC1[pos.castle]; h2 ^= ZC2[pos.castle];
    h1 ^= ZT1; h2 ^= ZT2;
    pos.h1 = h1 >>> 0; pos.h2 = h2 >>> 0;
    pos.half = (type === P || cap) ? 0 : pos.half + 1;
    if (us === BLACK) pos.full++;
    pos.turn = -us;
  }

  function unmakeMove(pos) {
    var sp = --pos.sp, m = pos.uMove[sp], b = pos.b;
    var from = m & 63, to = (m >> 6) & 63, piece = pos.uMoved[sp], cap = pos.uCap[sp];
    var us = -pos.turn, type = piece < 0 ? -piece : piece;
    pos.turn = us;
    if (us === BLACK) pos.full--;
    b[from] = piece; b[to] = 0;
    if (cap) {
      if (pos.uEpc[sp]) b[to - 8 * us] = cap; else b[to] = cap;
    }
    if (type === K) {
      pos.ksq[kidx(us)] = from;
      if (to - from === 2) { b[from + 3] = b[from + 1]; b[from + 1] = 0; }
      else if (from - to === 2) { b[from - 4] = b[from - 1]; b[from - 1] = 0; }
    }
    pos.castle = pos.uCastle[sp]; pos.ep = pos.uEp[sp]; pos.half = pos.uHalf[sp];
    pos.h1 = pos.uH1[sp]; pos.h2 = pos.uH2[sp];
  }

  function legalMoves(pos, tactical) {
    var pseudo = genPseudo(pos, !!tactical, []), out = [], us = pos.turn, i;
    for (i = 0; i < pseudo.length; i++) {
      makeMove(pos, pseudo[i]);
      if (!isAttacked(pos, pos.ksq[kidx(us)], -us)) out.push(pseudo[i]);
      unmakeMove(pos);
    }
    return out;
  }

  function perft(pos, depth) {
    if (depth === 0) return 1;
    var mvs = legalMoves(pos), n = 0;
    if (depth === 1) return mvs.length;
    for (var i = 0; i < mvs.length; i++) { makeMove(pos, mvs[i]); n += perft(pos, depth - 1); unmakeMove(pos); }
    return n;
  }

  // ---------- notasi ----------
  var PROMO_CH = { 2: 'n', 3: 'b', 4: 'r', 5: 'q' };
  function moveToUci(m) { return sqName(mFrom(m)) + sqName(mTo(m)) + (mPromo(m) ? PROMO_CH[mPromo(m)] : ''); }
  function uciToMove(pos, uci) {
    var from = nameSq(uci.slice(0, 2)), to = nameSq(uci.slice(2, 4)), pc = uci[4];
    var promo = 0; if (pc) promo = PCH[pc];
    var ms = legalMoves(pos);
    for (var i = 0; i < ms.length; i++) {
      if (mFrom(ms[i]) === from && mTo(ms[i]) === to && mPromo(ms[i]) === promo) return ms[i];
    }
    return -1;
  }
  var LETTER = ['', '', 'N', 'B', 'R', 'Q', 'K', 'A', 'A'];

  /** Info langkah (dihitung SEBELUM dijalankan) untuk UI: tipe, tangkapan, rokade, ep, evolusi. */
  function describe(pos, m) {
    var from = mFrom(m), to = mTo(m), piece = pos.b[from], us = pos.turn, type = Math.abs(piece);
    var cap = pos.b[to], capSq = to, ep = false;
    if (type === P && cap === 0 && (from & 7) !== (to & 7)) { ep = true; capSq = to - 8 * us; cap = pos.b[capSq]; }
    return {
      from: from, to: to, piece: piece, type: type, captured: cap, capSq: capSq, ep: ep,
      castle: type === K && Math.abs(to - from) === 2 ? (to > from ? 'K' : 'Q') : null,
      promo: mPromo(m), evolve: type === A && (to >> 3) === (us === WHITE ? 7 : 0)
    };
  }

  function san(pos, m) {
    var d = describe(pos, m), s;
    if (d.castle) s = d.castle === 'K' ? 'O-O' : 'O-O-O';
    else {
      s = '';
      if (d.type === P) { if (d.captured) s += String.fromCharCode(97 + (d.from & 7)); }
      else {
        s += LETTER[d.type];
        var ms = legalMoves(pos), same = [];
        for (var i = 0; i < ms.length; i++) {
          if (ms[i] !== m && mTo(ms[i]) === d.to && Math.abs(pos.b[mFrom(ms[i])]) === d.type) same.push(mFrom(ms[i]));
        }
        if (same.length) {
          var sf = false, sr = false;
          for (var j = 0; j < same.length; j++) { if ((same[j] & 7) === (d.from & 7)) sf = true; if ((same[j] >> 3) === (d.from >> 3)) sr = true; }
          if (!sf) s += String.fromCharCode(97 + (d.from & 7));
          else if (!sr) s += (1 + (d.from >> 3));
          else s += sqName(d.from);
        }
      }
      if (d.captured) s += 'x';
      s += sqName(d.to);
      if (d.promo) s += '=' + LETTER[d.promo];
      if (d.evolve) s += '=E';
    }
    makeMove(pos, m);
    if (inCheck(pos, pos.turn)) s += legalMoves(pos).length ? '+' : '#';
    unmakeMove(pos);
    return s;
  }

  // ---------- status permainan ----------
  function insufficient(pos) {
    var minors = 0, bishopColors = 0, knights = 0, bishops = 0;
    for (var s = 0; s < 64; s++) {
      var t = Math.abs(pos.b[s]);
      if (!t || t === K) continue;
      if (t === P || t === R || t === Q || t === A || t === E) return false;
      minors++;
      if (t === N) knights++;
      else { bishops++; bishopColors |= (((s & 7) + (s >> 3)) & 1) ? 2 : 1; }
    }
    if (minors <= 1) return true;
    if (knights === 0 && bishopColors !== 3) return true; // semua gajah sewarna
    return false;
  }
  /** bisa memberi skakmat? (untuk kemenangan waktu) */
  function hasMatingMaterial(pos, color) {
    var minors = 0;
    for (var s = 0; s < 64; s++) {
      var p = pos.b[s] * color;
      if (p <= 0 || p === K) continue;
      if (p === P || p === R || p === Q || p === A || p === E) return true;
      minors++;
    }
    return minors >= 2;
  }
  function repetitionCount(pos) {
    var n = 1, lim = Math.min(pos.half, pos.sp);
    for (var i = 2; i <= lim; i += 2) {
      var k = pos.sp - i;
      if (k >= 0 && pos.uH1[k] === pos.h1 && pos.uH2[k] === pos.h2) n++;
    }
    return n;
  }
  function status(pos) {
    var ms = legalMoves(pos), chk = inCheck(pos, pos.turn);
    if (!ms.length) {
      if (chk) return { over: true, result: pos.turn === WHITE ? 'black' : 'white', reason: 'checkmate', check: true };
      return { over: true, result: 'draw', reason: 'stalemate', check: false };
    }
    if (insufficient(pos)) return { over: true, result: 'draw', reason: 'insufficient', check: chk };
    if (repetitionCount(pos) >= 3) return { over: true, result: 'draw', reason: 'repetition', check: chk };
    if (pos.half >= 100) return { over: true, result: 'draw', reason: 'fifty', check: chk };
    return { over: false, check: chk };
  }

  // ---------- Game: posisi + riwayat ----------
  function Game(opts) {
    this.pos = newPosition(opts);
    this.moves = [];   // uci
    this.sans = [];
    this.infos = [];   // describe() tiap langkah
  }
  Game.prototype.legal = function () { return legalMoves(this.pos); };
  Game.prototype.play = function (m) {
    var info = describe(this.pos, m);
    info.san = san(this.pos, m);
    info.uci = moveToUci(m);
    info.color = this.pos.turn;
    makeMove(this.pos, m);
    this.moves.push(info.uci); this.sans.push(info.san); this.infos.push(info);
    return info;
  };
  Game.prototype.playUci = function (uci) {
    var m = uciToMove(this.pos, uci);
    if (m < 0) return null;
    return this.play(m);
  };
  Game.prototype.undo = function () {
    if (!this.moves.length) return null;
    unmakeMove(this.pos);
    this.moves.pop(); this.sans.pop();
    return this.infos.pop();
  };
  Game.prototype.status = function () { return status(this.pos); };
  Game.fromMoves = function (list, opts) {
    var g = new Game(opts);
    for (var i = 0; i < list.length; i++) { if (!g.playUci(list[i])) return null; }
    return g;
  };

  // ---------- evaluasi & AI ----------
  var VAL = [0, 100, 320, 330, 500, 900, 0, 300, 1250];
  var PST = {
    1: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, -20, -20, 10, 10, 5, 5, -5, -10, 0, 0, -10, -5, 5, 0, 0, 0, 20, 20, 0, 0, 0,
      5, 5, 10, 25, 25, 10, 5, 5, 10, 10, 20, 30, 30, 20, 10, 10, 50, 50, 50, 50, 50, 50, 50, 50, 0, 0, 0, 0, 0, 0, 0, 0],
    2: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 5, 5, 0, -20, -40, -30, 5, 10, 15, 15, 10, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30,
      -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 10, 15, 15, 10, 0, -30, -40, -20, 0, 0, 0, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
    3: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 5, 0, 0, 0, 0, 5, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 0, 10, 10, 10, 10, 0, -10,
      -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 0, 0, 0, 0, 0, 0, -10, -20, -10, -10, -10, -10, -10, -10, -20],
    4: [0, 0, 0, 5, 5, 0, 0, 0, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 5, 10, 10, 10, 10, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
    5: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 5, 0, 0, 0, 0, -10, -10, 5, 5, 5, 5, 5, 0, -10, 0, 0, 5, 5, 5, 5, 0, -5,
      -5, 0, 5, 5, 5, 5, 0, -5, -10, 0, 5, 5, 5, 5, 0, -10, -10, 0, 0, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
    6: [20, 30, 10, 0, 0, 10, 30, 20, 20, 20, 0, 0, 0, 0, 20, 20, -10, -20, -20, -20, -20, -20, -20, -10, -20, -30, -30, -40, -40, -30, -30, -20,
      -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30],
    k_end: [-50, -30, -30, -30, -30, -30, -30, -50, -30, -30, 0, 0, 0, 0, -30, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30,
      -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -20, -10, 0, 0, -10, -20, -30, -50, -40, -30, -20, -20, -30, -40, -50]
  };
  var MATE = 30000;

  function evaluate(pos) { // dari sudut pandang pihak yang jalan
    var b = pos.b, score = 0, nonPawn = 0, s, p, t, c, sq, bonus;
    for (s = 0; s < 64; s++) {
      p = b[s]; if (!p) continue;
      c = p > 0 ? 1 : -1; t = p * c;
      if (t !== P && t !== K) nonPawn += VAL[t];
    }
    var endgame = nonPawn < 2200;
    for (s = 0; s < 64; s++) {
      p = b[s]; if (!p) continue;
      c = p > 0 ? 1 : -1; t = p * c;
      sq = c === 1 ? s : (s ^ 56);
      var v = VAL[t];
      if (t <= 6) v += (t === K && endgame) ? PST.k_end[sq] : PST[t][sq];
      else if (t === A) {
        var prog = sq >> 3; // 0..7 menuju baris terakhir
        v += prog * prog * 5 + ((sq & 7) > 1 && (sq & 7) < 6 ? 6 : 0);
      } else { // E
        v += PST[5][sq] + PST[2][sq];
      }
      score += c * v;
    }
    return pos.turn === WHITE ? score : -score;
  }

  // transposition table
  var TT_BITS = 18, TT_SIZE = 1 << TT_BITS;
  var ttK = new Int32Array(TT_SIZE), ttS = new Int16Array(TT_SIZE), ttD = new Int8Array(TT_SIZE),
    ttF = new Int8Array(TT_SIZE), ttM = new Int32Array(TT_SIZE);

  function AI() {
    this.nodes = 0; this.deadline = 0; this.stop = false;
    this.killers = []; for (var i = 0; i < 128; i++) this.killers.push([0, 0]);
    this.hist = new Int32Array(2 * 64 * 64);
  }
  function orderScore(ai, pos, m, ttMove, ply) {
    if (m === ttMove) return 1e7;
    var from = m & 63, to = (m >> 6) & 63, p = pos.b[from], cap = pos.b[to], sc = 0;
    var t = p < 0 ? -p : p;
    if (cap) sc = 1e5 + 10 * VAL[cap < 0 ? -cap : cap] - VAL[t] / 10;
    else if (t === P && (from & 7) !== (to & 7)) sc = 1e5 + 1000;
    if ((m >> 12) & 15) sc += 9e4 + VAL[(m >> 12) & 15];
    if (t === A && (to >> 3) === (p > 0 ? 7 : 0)) sc += 9e4 + 1000;
    if (!cap) {
      var k = ai.killers[ply];
      if (m === k[0]) sc = 8e4; else if (m === k[1]) sc = 7.9e4;
      else sc += ai.hist[((p > 0 ? 0 : 1) * 64 + from) * 64 + to];
    }
    return sc;
  }
  function sortMoves(ai, pos, ms, ttMove, ply) {
    var n = ms.length, sc = new Array(n), i, j;
    for (i = 0; i < n; i++) sc[i] = orderScore(ai, pos, ms[i], ttMove, ply);
    for (i = 1; i < n; i++) { // insertion sort
      var m = ms[i], s = sc[i];
      for (j = i - 1; j >= 0 && sc[j] < s; j--) { ms[j + 1] = ms[j]; sc[j + 1] = sc[j]; }
      ms[j + 1] = m; sc[j + 1] = s;
    }
  }
  AI.prototype.checkTime = function () {
    if ((this.nodes & 1023) === 0 && Date.now() > this.deadline) this.stop = true;
  };
  AI.prototype.quiesce = function (pos, alpha, beta, ply) {
    this.nodes++; this.checkTime(); if (this.stop) return 0;
    var stand = evaluate(pos);
    if (ply > 60) return stand;
    if (stand >= beta) return beta;
    if (stand > alpha) alpha = stand;
    var ms = genPseudo(pos, true, []), us = pos.turn;
    sortMoves(this, pos, ms, 0, ply);
    for (var i = 0; i < ms.length; i++) {
      makeMove(pos, ms[i]);
      if (isAttacked(pos, pos.ksq[kidx(us)], -us)) { unmakeMove(pos); continue; }
      var sc = -this.quiesce(pos, -beta, -alpha, ply + 1);
      unmakeMove(pos);
      if (this.stop) return 0;
      if (sc >= beta) return beta;
      if (sc > alpha) alpha = sc;
    }
    return alpha;
  };
  AI.prototype.search = function (pos, depth, alpha, beta, ply) {
    this.nodes++; this.checkTime(); if (this.stop) return 0;
    var us = pos.turn, chk = isAttacked(pos, pos.ksq[kidx(us)], -us);
    if (ply >= 100) return evaluate(pos);
    if (ply > 0 && (pos.half >= 100 || repetitionCount(pos) >= 2)) return 0;
    if (chk) depth++;
    if (depth <= 0) return this.quiesce(pos, alpha, beta, ply);
    var idx = pos.h1 & (TT_SIZE - 1), ttMove = 0, origAlpha = alpha;
    if (ttK[idx] === (pos.h2 | 0)) {
      ttMove = ttM[idx];
      if (ttD[idx] >= depth && ply > 0) {
        var ts = ttS[idx], fl = ttF[idx];
        if (ts > MATE - 200) ts -= ply; else if (ts < -MATE + 200) ts += ply;
        if (fl === 0) return ts;
        if (fl === 1 && ts >= beta) return ts;
        if (fl === 2 && ts <= alpha) return ts;
      }
    }
    var ms = genPseudo(pos, false, []);
    sortMoves(this, pos, ms, ttMove, ply);
    var best = -MATE - 1, bestMove = 0, legal = 0, i;
    for (i = 0; i < ms.length; i++) {
      var m = ms[i];
      makeMove(pos, m);
      if (isAttacked(pos, pos.ksq[kidx(us)], -us)) { unmakeMove(pos); continue; }
      legal++;
      var sc;
      var quiet = !pos.uCap[pos.sp - 1] && !((m >> 12) & 15);
      if (legal > 4 && depth >= 3 && quiet && !chk && ply > 0) { // reduksi langkah akhir
        sc = -this.search(pos, depth - 2, -alpha - 1, -alpha, ply + 1);
        if (sc > alpha && !this.stop) sc = -this.search(pos, depth - 1, -beta, -alpha, ply + 1);
      } else sc = -this.search(pos, depth - 1, -beta, -alpha, ply + 1);
      unmakeMove(pos);
      if (this.stop) return 0;
      if (sc > best) { best = sc; bestMove = m; }
      if (sc > alpha) {
        alpha = sc;
        if (alpha >= beta) {
          if (!pos.b[(m >> 6) & 63]) {
            var kk = this.killers[ply];
            if (kk[0] !== m) { kk[1] = kk[0]; kk[0] = m; }
            var fp = pos.b[m & 63];
            this.hist[((fp > 0 ? 0 : 1) * 64 + (m & 63)) * 64 + ((m >> 6) & 63)] += depth * depth;
          }
          break;
        }
      }
    }
    if (!legal) return chk ? -MATE + ply : 0;
    var store = best;
    if (store > MATE - 200) store += ply; else if (store < -MATE + 200) store -= ply;
    ttK[idx] = pos.h2 | 0; ttS[idx] = store; ttD[idx] = depth; ttM[idx] = bestMove;
    ttF[idx] = best <= origAlpha ? 2 : (best >= beta ? 1 : 0);
    return best;
  };

  // tingkat: 1 Pemula, 2 Menengah, 3 Sulit, 4 Master
  var LEVELS = {
    1: { depth: 1, time: 400, noise: 160, blunder: 0.22 },
    2: { depth: 2, time: 800, noise: 60, blunder: 0.04 },
    3: { depth: 6, time: 1500, noise: 12, blunder: 0 },
    4: { depth: 14, time: 3200, noise: 0, blunder: 0 }
  };

  /** Pilih langkah untuk posisi `pos` (tidak diubah). Mengembalikan {move, uci, score, depth, nodes}. */
  function chooseMove(pos, level, timeScale) {
    var cfg = LEVELS[level] || LEVELS[2], ai = new AI(), start = Date.now();
    ttK.fill(0);
    var work = pos.clone();
    // salin tumpukan hash supaya pengulangan terdeteksi
    for (var i = 0; i < pos.sp; i++) { work.uH1[i] = pos.uH1[i]; work.uH2[i] = pos.uH2[i]; }
    work.sp = pos.sp;
    var legal = legalMoves(work);
    if (!legal.length) return null;
    if (legal.length === 1) return { move: legal[0], uci: moveToUci(legal[0]), score: 0, depth: 0, nodes: 0 };
    var budget = cfg.time * (timeScale || 1);
    ai.deadline = start + budget;
    var scored = [], us = work.turn, d, best = null, bestScore = 0, reached = 0;

    if (level <= 2) {
      // nilai semua langkah dengan pencarian dangkal, lalu pilih dengan 'noise'
      for (i = 0; i < legal.length; i++) {
        makeMove(work, legal[i]);
        var sc = -ai.search(work, cfg.depth - 1, -MATE, MATE, 1);
        unmakeMove(work);
        scored.push({ m: legal[i], s: sc });
      }
      reached = cfg.depth;
    } else {
      var rootMoves = legal.slice(), rootScores = null;
      for (d = 1; d <= cfg.depth; d++) {
        ai.stop = false;
        var alpha = -MATE - 10, bestSoFar = -MATE - 10, results = [], aborted = false;
        sortMoves(ai, work, rootMoves, best ? best.m : 0, 0);
        for (i = 0; i < rootMoves.length; i++) {
          makeMove(work, rootMoves[i]);
          var sc2 = -ai.search(work, d - 1, -MATE - 10, -alpha, 1);
          unmakeMove(work);
          if (ai.stop) { aborted = true; break; }
          results.push({ m: rootMoves[i], s: sc2 });
          if (sc2 > bestSoFar) { bestSoFar = sc2; alpha = Math.max(alpha, bestSoFar - (cfg.noise || 0)); }
        }
        if (aborted) break;
        results.sort(function (a, b) { return b.s - a.s; });
        scored = results; best = results[0]; reached = d;
        rootMoves = results.map(function (x) { return x.m; });
        if (Math.abs(best.s) > MATE - 200) break; // ketemu mat
        if (Date.now() > ai.deadline) break;
      }
      if (!scored.length) scored = legal.map(function (m) { return { m: m, s: 0 }; });
    }
    scored.sort(function (a, b) { return b.s - a.s; });
    var top = scored[0], pick = top;
    if (cfg.blunder && Math.random() < cfg.blunder) {
      pick = scored[Math.floor(Math.random() * scored.length)];
    } else if (cfg.noise) {
      var pool = scored.filter(function (x) { return x.s >= top.s - cfg.noise; });
      if (top.s > MATE - 200) pool = [top]; // jangan lewatkan mat
      pick = pool[Math.floor(Math.random() * pool.length)];
    } else if (work.sp < 8 && level >= 3) {
      var pool2 = scored.filter(function (x) { return x.s >= top.s - 8; });
      pick = pool2[Math.floor(Math.random() * pool2.length)];
    }
    return { move: pick.m, uci: moveToUci(pick.m), score: pick.s, depth: reached, nodes: ai.nodes, ms: Date.now() - start };
  }

  var api = {
    P: P, N: N, B: B, R: R, Q: Q, K: K, A: A, E: E, WHITE: WHITE, BLACK: BLACK,
    Position: Position, Game: Game, newPosition: newPosition, fromFen: fromFen, toFen: toFen,
    START_FEN_AMAZON: START_FEN_AMAZON, START_FEN_STD: START_FEN_STD,
    legalMoves: legalMoves, makeMove: makeMove, unmakeMove: unmakeMove, perft: perft,
    isAttacked: isAttacked, inCheck: inCheck, status: status, describe: describe, san: san,
    moveToUci: moveToUci, uciToMove: uciToMove, sqName: sqName, nameSq: nameSq,
    mFrom: mFrom, mTo: mTo, mPromo: mPromo, mv: mv, evaluate: evaluate,
    hasMatingMaterial: hasMatingMaterial, insufficient: insufficient, repetitionCount: repetitionCount,
    chooseMove: chooseMove, LEVELS: LEVELS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ChessEngine = api;
})(typeof self !== 'undefined' ? self : this);
