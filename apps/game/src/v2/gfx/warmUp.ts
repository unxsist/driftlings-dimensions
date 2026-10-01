import type { Object3D, Scene } from "three/webgpu";

/**
 * Shaders compile the first time something is drawn: a signpost planted, a plank laid, an
 * umbrella opened mid-game would each stutter. Draw one of everything in the first frame
 * instead, behind the loading screen: these objects are shown whole (every part, wherever they
 * are, never culled), and the returned function puts everything back after that frame. Pass the
 * scene itself to show everything in it that's hidden for now (rings, arrows, gear, bubbles…).
 */
export function warmUp(scene: Scene, objects: (Object3D | null | undefined)[]): () => void {
  // `?nowarm` skips it (to compare: what's on screen afterwards must be exactly the same).
  if (new URLSearchParams(location.search).has("nowarm")) return () => {};
  // Each object's state before, recorded once (the sets may overlap: the scene and things in it).
  const restore = new Map<Object3D, [boolean, boolean]>();
  const keep = (c: Object3D) => {
    if (!restore.has(c)) restore.set(c, [c.visible, c.frustumCulled]);
  };
  const added: Object3D[] = [];
  for (const o of objects) {
    if (!o) continue;
    if (!o.parent && o !== scene) {
      scene.add(o);
      added.push(o);
    }
    o.traverse((c) => {
      keep(c);
      c.visible = true;
      c.frustumCulled = false;
    });
    // Its ancestors must be shown too.
    for (let p = o.parent; p && p !== scene; p = p.parent) {
      if (p.visible) continue;
      keep(p);
      p.visible = true;
    }
  }
  return () => {
    for (const [c, [visible, culled]] of restore) {
      c.visible = visible;
      c.frustumCulled = culled;
    }
    for (const o of added) o.removeFromParent();
  };
}
