// Run in a play or menu page (studio runfile): where the island's set pieces are — the critters by
// kind (critters.where), and named props matching `arg.names` (windmill, waterfall, lantern…).
(arg) => {
  const w = (window.__v2 ?? window.__menu).world;
  const c = w.dressing.critters;
  const kinds = c ? c.where() : [];
  const crit = {};
  for (const k of kinds) crit[k] = c.where(k).map((p) => p.map((x) => +x.toFixed(1)));
  const want = (arg?.names ?? ["mill", "fall", "wheel", "lighthouse", "lantern"]).map((s) => s.toLowerCase());
  const props = {};
  const v = { x: 0, y: 0, z: 0 };
  w.scene.traverse((o) => {
    const n = (o.name || "").toLowerCase();
    const hit = want.find((s) => n.includes(s));
    if (!hit) return;
    o.updateWorldMatrix(true, false);
    const e = o.matrixWorld.elements;
    v.x = e[12]; v.y = e[13]; v.z = e[14];
    (props[hit] ??= []).length < 8 && props[hit].push(`${o.name}@${v.x.toFixed(1)},${v.y.toFixed(1)},${v.z.toFixed(1)}`);
  });
  return { crit, props };
}
