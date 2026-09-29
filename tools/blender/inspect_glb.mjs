// Inspect GLB files: node/mesh names, tri counts, attributes, skins/bones, animations, byte breakdown.
// usage: node tools/blender/inspect_glb.mjs apps/game/public/assets/*.glb
import { readFileSync, statSync } from 'node:fs';

for (const file of process.argv.slice(2)) {
  const buf = readFileSync(file);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const acc = gltf.accessors ?? [];
  let tris = 0;
  const meshInfo = [];
  for (const m of gltf.meshes ?? []) {
    let t = 0;
    const attrs = new Set();
    for (const p of m.primitives) {
      t += (p.indices !== undefined ? acc[p.indices].count : acc[p.attributes.POSITION].count) / 3;
      Object.keys(p.attributes).forEach((a) => attrs.add(`${a}:${acc[p.attributes[a]].type}`));
    }
    tris += t;
    meshInfo.push(`${m.name} (${t} tris; ${[...attrs].join(' ')})`);
  }
  // bytes per usage
  const bvUse = {};
  for (const m of gltf.meshes ?? [])
    for (const p of m.primitives) {
      for (const a of Object.values(p.attributes)) bvUse[acc[a].bufferView] = 'mesh';
      if (p.indices !== undefined) bvUse[acc[p.indices].bufferView] = 'mesh';
    }
  for (const a of gltf.animations ?? [])
    for (const s of a.samplers) {
      bvUse[acc[s.input].bufferView] = 'anim';
      bvUse[acc[s.output].bufferView] = 'anim';
    }
  for (const sk of gltf.skins ?? []) if (sk.inverseBindMatrices !== undefined) bvUse[acc[sk.inverseBindMatrices].bufferView] = 'skin';
  const bytes = { mesh: 0, anim: 0, skin: 0, other: 0 };
  (gltf.bufferViews ?? []).forEach((bv, i) => (bytes[bvUse[i] ?? 'other'] += bv.byteLength));
  const unused = (gltf.bufferViews ?? []).map((_, i) => i).filter((i) => bvUse[i] === undefined);
  if (unused.length) console.log(`  (${unused.length} bufferViews not referenced by mesh/anim/skin)`);
  console.log(`\n== ${file}  ${(statSync(file).size / 1024).toFixed(1)} KB  (mesh ${(bytes.mesh / 1024).toFixed(0)} KB, skin ${(bytes.skin / 1024).toFixed(1)} KB, anim ${(bytes.anim / 1024).toFixed(0)} KB, other ${(bytes.other / 1024).toFixed(0)} KB)`);
  console.log(`extensions: ${(gltf.extensionsUsed ?? []).join(', ') || 'none'}`);
  console.log(`triangles: ${tris}`);
  meshInfo.forEach((m) => console.log('  mesh', m));
  console.log(`materials: ${(gltf.materials ?? []).map((m) => m.name).join(', ')}`);
  const nodes = gltf.nodes ?? [];
  for (const sk of gltf.skins ?? []) console.log(`skin ${sk.name}: ${sk.joints.length} bones: ${sk.joints.map((j) => nodes[j].name).join(', ')}`);
  // nodes parented to joints
  nodes.forEach((n, i) => {
    for (const c of n.children ?? []) if (nodes[c].mesh !== undefined && (gltf.skins ?? []).some((s) => s.joints.includes(i)))
      console.log(`  mesh node "${nodes[c].name}" is child of bone "${n.name}"`);
  });
  const parent = {};
  nodes.forEach((n, i) => (n.children ?? []).forEach((c) => (parent[c] = i)));
  const qmul = (a, b) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
  nodes.forEach((n, i) => {
    if (!['prop', 'hat', 'head', 'eye_L', 'tuft'].includes(n.name)) return;
    let q = [0, 0, 0, 1];
    for (let j = i; j !== undefined; j = parent[j]) q = qmul(nodes[j].rotation ?? [0, 0, 0, 1], q);
    console.log(`  bone ${n.name} world rest rotation (xyzw) ${q.map((v) => v.toFixed(3)).join(', ')}`);
  });
  for (const a of gltf.animations ?? []) {
    const dur = Math.max(...a.samplers.map((s) => acc[s.input].max?.[0] ?? 0));
    console.log(`  anim ${a.name.padEnd(10)} ${dur.toFixed(2)}s  ${a.channels.length} channels`);
  }
}
