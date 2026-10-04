// Run in a play page (studio runfile): play the level's own solution through the real game on the
// virtual clock, fast, and note when and where each interesting thing happens (a plank laid, a wall
// bashed, a kite soaring, a signpost planted, the first home…), with the Driftlings' drawn positions.
async (arg) => {
  const v = window.__v2;
  const maxTicks = arg?.maxTicks ?? 60 * 240;
  const ms = arg?.ms ?? 50;
  v.solve();
  const sess = v.session.debug;
  const log = [];
  const seen = new Map();
  const ev = sess.events;
  const orig = ev.handle.bind(ev);
  ev.handle = (evs) => {
    for (const e of evs) {
      const key = e.t + (e.kind ? ":" + e.kind : "");
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      if (e.t === "turn" || e.t === "land" || (e.t === "work" && e.k > 0 && e.k < e.n - 1)) continue;
      if (n > (arg?.perKind ?? 4) && !["saved"].includes(e.t)) continue;
      const p = e.id !== undefined ? sess.driftlings.positionOf(e.id) : null;
      const pos = e.pos ? [e.pos[0] / 1024, e.pos[1] / 1024, e.pos[2] / 1024] : null;
      log.push({ tick: sess.sim.tick, ...e, at: p ? [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)] : null, pos });
    }
    return orig(evs);
  };
  while (!sess.sim.finished && sess.sim.tick < maxTicks) await window.__clock.step(ms);
  ev.handle = orig;
  const saved = log.filter((e) => e.t === "saved");
  return {
    ticks: sess.sim.tick, finished: sess.sim.finished, saved: sess.sim.stats.saved, total: sess.level.driftlings,
    firstHome: saved[0]?.tick, lastHome: saved[saved.length - 1]?.tick,
    entrance: sess.entrance.core.toArray().map((x) => +x.toFixed(2)), home: sess.homeAt?.toArray().map((x) => +x.toFixed(2)),
    events: log.filter((e) => e.t !== "saved" && e.t !== "spawn").slice(0, arg?.limit ?? 60),
  };
}
