import { AmbientLight, Box3, DirectionalLight, PerspectiveCamera, RenderTarget, Scene, Vector3, type WebGPURenderer } from "three/webgpu";
import { loadKit } from "../../world/kits";
import { CATALOG, assemblePart } from "../../world/kitCatalog";
import { partThumbs } from "../tools/dress";
import type { Editor } from "../editor";

/** 128 px: a row is 512 bytes, which WebGPU reads back without padding. */
const SIZE = 128;

/**
 * Little pictures of the catalogue's parts for the Dress shelves: each part rendered once into a
 * small target by the game's own renderer (soft light from above, a three-quarter view), read back
 * and kept as an image. Done a few parts per frame after the editor is up; drawing each part once
 * also compiles its materials, so placing one later never stutters.
 */
export async function renderThumbs(ed: Editor, renderer: WebGPURenderer) {
  const world = ed.spec.world;
  const parts = [...CATALOG[world], ...Object.values(CATALOG).flat().filter((p) => !CATALOG[world].includes(p))];
  const rt = new RenderTarget(SIZE, SIZE, { samples: 4 });
  const scene = new Scene();
  scene.add(new AmbientLight("#fff2e0", 1.6));
  const sun = new DirectionalLight("#ffe6c4", 3.2);
  sun.position.set(3, 6, 4);
  scene.add(sun);
  const cam = new PerspectiveCamera(30, 1, 0.05, 200);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const cx = canvas.getContext("2d")!;
  const box = new Box3(), size = new Vector3(), centre = new Vector3();
  for (const p of parts) {
    const key = `${p.kit}/${p.part}`;
    if (partThumbs.has(key)) continue;
    const kit = await loadKit(p.kit);
    const o = assemblePart(kit, p.part);
    if (!o) continue;
    scene.add(o);
    box.setFromObject(o);
    box.getSize(size);
    box.getCenter(centre);
    const r = Math.max(size.x, size.y, size.z) * 0.62 + 0.05;
    cam.position.copy(centre).add(new Vector3(1, 0.75, 1.15).normalize().multiplyScalar(r / Math.tan((15 * Math.PI) / 180)));
    cam.lookAt(centre);
    cam.near = 0.01;
    cam.far = r * 20;
    cam.updateProjectionMatrix();
    // Wait for a frame between parts, so editing stays smooth while they render.
    await new Promise((res) => requestAnimationFrame(res));
    if (ed.mode !== "edit") {
      scene.remove(o);
      continue;
    }
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.setRenderTarget(prev);
    scene.remove(o);
    try {
      const px = (await renderer.readRenderTargetPixelsAsync(rt, 0, 0, SIZE, SIZE)) as Uint8Array;
      const img = cx.createImageData(SIZE, SIZE);
      // The target holds linear colour: to sRGB.
      for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
        const i = (y * SIZE + x) * 4, o2 = i;
        for (let c = 0; c < 3; c++) img.data[o2 + c] = Math.round(255 * Math.pow(Math.min(1, px[i + c]! / 255), 1 / 2.2));
        img.data[o2 + 3] = px[i + 3]!;
      }
      cx.putImageData(img, 0, 0);
      partThumbs.set(key, canvas.toDataURL("image/png"));
    } catch (e) {
      console.warn("[create] part picture:", (e as Error).message);
      break;
    }
    if (ed.tool.id === "dress") ed.onRefresh("tool");
  }
  rt.dispose();
}
