// Run in a play page (studio runfile): play the solution with the release rate set to `arg.rate`
// from the start, and report who got home when (does the solution still hold with a denser crowd?).
async (arg) => {
  const v = window.__v2;
  v.solve();
  const sess = v.session.debug;
  if (arg?.rate) v.send({ tick: sess.sim.tick, kind: "rate", rate: arg.rate });
  const saved = [];
  const ev = sess.events;
  const orig = ev.handle.bind(ev);
  ev.handle = (evs) => {
    for (const e of evs) if (e.t === "saved") saved.push(sess.sim.tick);
    return orig(evs);
  };
  while (!sess.sim.finished && sess.sim.tick < 60 * 300) await window.__clock.step(100);
  ev.handle = orig;
  return { finished: sess.sim.finished, saved: sess.sim.stats.saved, total: sess.level.driftlings, ticks: sess.sim.tick, arrivals: saved };
}
