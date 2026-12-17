// What the cable view (cable_view.js) draws of the cables the page's side knows of (issue #234): the runs of the sandbox (power.js runsOf of the own
// cables, fog_memory.js `cables` of the enemy's) or of the server (protocol.js decodeCable), the same shape: {id, side, points, pieces: [{id, hp, live}]}.
//
//   const feed = createCableFeed(cableView);
//   feed.update(runs);   // every frame: the mesh is built again only when a run is new, longer or gone; a changed state writes one piece
//   feed.reset();        // a new match
// A run is drawn under the id of its first piece, so the pieces of one tap can be found back: hook for #236.

/** A piece's state for the view. */
export const pieceState = (p) => (p.hp <= 0 ? 'cut' : p.live ? 'live' : 'dead');

export function createCableFeed(view) {
  let shape = '', states = new Map(), last = null;
  return {
    /** `runs`: the known runs now. Handing the same array again costs nothing (it is then taken as unchanged). */
    update(runs) {
      if (runs === last) return;
      last = runs;
      const key = runs.map((r) => `${r.pieces[0]?.id}:${r.pieces.length}`).join();
      if (key !== shape) {
        shape = key;
        states = new Map(runs.filter((r) => r.pieces.length).map((r) => [r.pieces[0].id, r.pieces.map(pieceState)]));
        view.set(runs.filter((r) => r.pieces.length).map((r) => ({ id: r.pieces[0].id, points: r.points, states: states.get(r.pieces[0].id) })));
        return;
      }
      for (const r of runs) {
        const was = states.get(r.pieces[0]?.id);
        r.pieces.forEach((p, k) => { const s = pieceState(p); if (was[k] !== s) { was[k] = s; view.setState(r.pieces[0].id, k, s); } });
      }
    },
    reset() { shape = ''; last = null; states.clear(); view.set([]); },
  };
}
