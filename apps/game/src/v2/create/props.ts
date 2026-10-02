import { Box3, Group, Sphere, Vector3, type Object3D, type Scene } from "three/webgpu";
import type { PropSpec } from "@driftlings/levels3";
import { loadKit, type KitName } from "../world/kits";
import { assemblePart } from "../world/kitCatalog";
import { kitOf, placeProps } from "../world/placedProps";
import { disposeObject } from "../world/dispose";

/**
 * The level's hand-placed props while editing: each its own object (so moving, turning or sizing
 * one is just a transform, never a rebuild), kept in step with `spec.props`. For a test run they
 * are swapped for the merged group the game itself would build (`placeProps`), and back after.
 * Also the ghost: the part the Dress tool is about to place, following the pointer.
 */
export class PropLayer {
  readonly group = new Group();
  private items: { key: string; o: Object3D | null; r: number; local: Sphere }[] = [];
  private kits = new Map<KitName, Map<string, Object3D>>();
  private ghostObj: Object3D | null = null;
  private ghostKey = "";
  private merged: Group | null = null;
  /** A kit finished loading: the editor redraws. */
  onLoaded: () => void = () => {};

  constructor(scene: Scene, private heightAt: (x: number, z: number) => number) {
    this.group.name = "editor-props";
    scene.add(this.group);
  }

  /** Load a kit if it isn't yet (props of it then appear). */
  private need(kit: KitName): boolean {
    if (this.kits.has(kit)) return true;
    this.kits.set(kit, new Map());
    void loadKit(kit).then((parts) => {
      this.kits.set(kit, parts);
      this.onLoaded();
    });
    return false;
  }

  private build(p: PropSpec): Object3D | null {
    const kit = kitOf(p.kit);
    if (!kit || !this.need(kit)) return null;
    return assemblePart(this.kits.get(kit), p.part);
  }

  /** Bring the objects in line with the spec's props. */
  sync(props: PropSpec[] | undefined) {
    const list = props ?? [];
    while (this.items.length > list.length) {
      const it = this.items.pop()!;
      if (it.o) disposeObject(it.o);
    }
    list.forEach((p, i) => {
      const key = `${p.kit}/${p.part}`;
      let it = this.items[i];
      if (!it || it.key !== key || !it.o) {
        if (it?.o) disposeObject(it.o);
        const o = this.build(p);
        const local = new Sphere();
        let r = 0.8;
        if (o) {
          const box = new Box3().setFromObject(o);
          box.getBoundingSphere(local);
          // How far it reaches across the ground (not up): the ring's size.
          r = Math.max(0.5, Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2);
          this.group.add(o);
        }
        it = this.items[i] = { key, o, r, local };
      }
      const o = it.o;
      if (!o) return;
      const [x, z] = p.at;
      o.position.set(x, this.heightAt(x, z) + (p.y ?? 0), z);
      o.rotation.y = ((p.rot ?? 0) * Math.PI) / 180;
      o.scale.setScalar(p.scale ?? 1);
    });
  }

  /** The island grew: everything stands on the new ground. */
  reground(props: PropSpec[] | undefined) {
    this.sync(props);
  }

  /** A prop's bounding sphere in the world (for picking). */
  sphere(i: number, props: PropSpec[] | undefined): Sphere | null {
    const it = this.items[i], p = props?.[i];
    if (!it?.o || !p) return null;
    const s = p.scale ?? 1;
    const c = it.local.center.clone().multiplyScalar(s).applyAxisAngle(new Vector3(0, 1, 0), it.o.rotation.y).add(it.o.position);
    return new Sphere(c, Math.max(0.5, it.local.radius * s));
  }

  /** How far a prop reaches across the ground (the ring gizmo's size). */
  radius(i: number, props: PropSpec[] | undefined): number {
    const it = this.items[i];
    return it ? Math.min(6, it.r * (props?.[i]?.scale ?? 1)) : 1;
  }

  /** The part about to be placed, at (x, z) (null: none). */
  ghost(p: PropSpec | null) {
    const key = p ? `${p.kit}/${p.part}` : "";
    if (key !== this.ghostKey) {
      if (this.ghostObj) disposeObject(this.ghostObj);
      this.ghostObj = null;
      this.ghostKey = key;
    }
    if (!p) return;
    if (!this.ghostObj) {
      this.ghostObj = this.build(p);
      if (!this.ghostObj) {
        this.ghostKey = "";
        return;
      }
      this.ghostObj.traverse((c) => (c.castShadow = false));
      this.group.add(this.ghostObj);
    }
    const o = this.ghostObj;
    o.position.set(p.at[0], this.heightAt(p.at[0], p.at[1]) + (p.y ?? 0), p.at[1]);
    o.rotation.y = ((p.rot ?? 0) * Math.PI) / 180;
    o.scale.setScalar(p.scale ?? 1);
    o.visible = true;
  }

  hideGhost() {
    if (this.ghostObj) this.ghostObj.visible = false;
  }

  /** Before a test run: the props as the game builds them (merged), the editing ones hidden. */
  async mergeForTest(props: PropSpec[] | undefined) {
    this.hideGhost();
    this.group.visible = false;
    if (!props?.length) return;
    this.merged = await placeProps(props, this.heightAt);
    this.group.parent?.add(this.merged);
  }

  /** After a test run: back to editable props. */
  unmerge() {
    if (this.merged) disposeObject(this.merged);
    this.merged = null;
    this.group.visible = true;
  }
}
