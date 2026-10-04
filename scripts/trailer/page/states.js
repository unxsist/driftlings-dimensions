// Run in a play page (studio runfile): play the solution and note, for each Driftling named in
// `arg.ids`, the ticks where its state changes, with its drawn position. arg: { ids, maxTicks, ms }.
async (arg) => {
  const v = window.__v2;
  v.solve();
  const sess = v.session.debug;
  const ids = arg?.ids ?? [0];
  const last = new Map();
  const out = [];
  const maxTicks = arg?.maxTicks ?? 3000;
  while (!sess.sim.finished && sess.sim.tick < maxTicks) {
    await window.__clock.step(arg?.ms ?? 1000 / 60);
    for (const i of ids) {
      const s = sess.sim.lem.state[i];
      if (s === undefined || last.get(i) === s) continue;
      last.set(i, s);
      const p = sess.driftlings.positionOf(i);
      out.push({ tick: sess.sim.tick, id: i, state: s, at: p ? [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)] : null });
    }
  }
  return out;
}
