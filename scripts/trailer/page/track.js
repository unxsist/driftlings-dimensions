// Run in a play page (studio runfile): play the solution and sample where the given Driftlings are
// drawn every `every` ticks between `from` and `to`. arg: { ids, from, to, every }.
async (arg) => {
  const v = window.__v2;
  v.solve();
  const sess = v.session.debug;
  const out = [];
  while (sess.sim.tick < arg.from - 40 && !sess.sim.finished) await window.__clock.step(50);
  while (sess.sim.tick < arg.to && !sess.sim.finished) {
    await window.__clock.step(1000 / 60);
    if (sess.sim.tick % (arg.every ?? 30) !== 0 || sess.sim.tick < arg.from) continue;
    for (const i of arg.ids) {
      const p = sess.driftlings.positionOf(i);
      out.push([sess.sim.tick, i, sess.sim.lem.state[i], p ? [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)] : null]);
    }
  }
  return out.map((r) => r.join(" ")).join("\n");
}
