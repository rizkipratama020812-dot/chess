/* Web Worker: AI catur berjalan di thread terpisah supaya UI tetap halus. */
importScripts('engine.js');
self.onmessage = function (e) {
  var d = e.data;
  try {
    var g = ChessEngine.Game.fromMoves(d.moves);
    if (!g) { self.postMessage({ id: d.id, error: 'moves' }); return; }
    var r = ChessEngine.chooseMove(g.pos, d.level, d.timeScale || 1);
    self.postMessage({ id: d.id, uci: r ? r.uci : null, score: r ? r.score : 0, depth: r ? r.depth : 0 });
  } catch (err) { self.postMessage({ id: d.id, error: String(err) }); }
};
