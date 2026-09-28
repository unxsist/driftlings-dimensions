import {
  BufferGeometry, CapsuleGeometry, ConeGeometry, CylinderGeometry, Group, IcosahedronGeometry, Mesh, MeshStandardMaterial,
  SphereGeometry, TorusGeometry, BoxGeometry,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

/**
 * Procedural lemming parts. Local space: feet at origin, +Y up, +Z forward.
 * A lemming is ~0.62 voxels tall: a blue bean, a green tuft, two dot eyes, stubby feet.
 */
export const LEMMING_COLORS = {
  body: "#5f86e0",
  belly: "#a9c2f5",
  hair: "#72cf5a",
  eyes: "#23232f",
  feet: "#3f5fb0",
  ghostBody: "#c8c2f2",
};

function merge(parts: BufferGeometry[]): BufferGeometry {
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false);
  g.computeVertexNormals();
  return g;
}

export function makePartGeometries() {
  const body = new CapsuleGeometry(0.17, 0.17, 6, 14);
  body.translate(0, 0.33, 0);

  const belly = new SphereGeometry(0.12, 14, 10);
  belly.scale(1, 1.15, 0.45);
  belly.translate(0, 0.29, 0.125);

  const tuftParts: BufferGeometry[] = [];
  const tufts: [number, number, number, number][] = [[0, 0.62, 0.02, 0.0], [-0.06, 0.6, -0.02, 0.5], [0.06, 0.6, -0.01, -0.5], [0, 0.61, -0.07, 0.2]];
  for (const [x, y, z, rz] of tufts) {
    const c = new ConeGeometry(0.07, 0.22, 6);
    c.rotateZ(rz);
    c.rotateX(-0.25);
    c.translate(x, y, z);
    tuftParts.push(c);
  }
  const hair = merge(tuftParts);

  const eyeL = new SphereGeometry(0.03, 10, 8);
  eyeL.scale(0.85, 1.25, 0.6);
  eyeL.translate(-0.065, 0.43, 0.158);
  const eyeR = eyeL.clone();
  eyeR.translate(0.13, 0, 0);
  const eyes = merge([eyeL, eyeR]);

  const foot = new SphereGeometry(0.065, 10, 8);
  foot.scale(1, 0.65, 1.35);
  foot.translate(0, 0.035, 0.02);

  const hardHat = new SphereGeometry(0.19, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  const brim = new CylinderGeometry(0.23, 0.23, 0.025, 16);
  brim.translate(0, 0.005, 0.02);
  const hat = merge([hardHat, brim]);
  hat.translate(0, 0.5, 0);

  const canopy = new ConeGeometry(0.34, 0.16, 8, 1, true);
  canopy.translate(0, 0.95, 0);
  const stick = new CylinderGeometry(0.012, 0.012, 0.42, 5);
  stick.translate(0, 0.72, 0);
  const umbrella = merge([canopy, stick]);

  const closed = new CylinderGeometry(0.02, 0.035, 0.34, 6);
  closed.rotateZ(0.5);
  closed.translate(0.05, 0.38, -0.2);

  const signBoard = new CylinderGeometry(0.13, 0.13, 0.025, 8);
  signBoard.rotateX(Math.PI / 2);
  signBoard.translate(0, 0.92, 0);
  const signPole = new CylinderGeometry(0.014, 0.014, 0.42, 5);
  signPole.translate(0, 0.7, 0);
  const stop = merge([signBoard, signPole]);

  const arrowHead = new ConeGeometry(0.1, 0.16, 3);
  arrowHead.rotateX(Math.PI / 2);
  arrowHead.translate(0, 0.9, 0.16);
  const arrowShaft = new BoxGeometry(0.07, 0.07, 0.22);
  arrowShaft.translate(0, 0.9, 0.0);
  const arrow = merge([arrowHead, arrowShaft, signPole.clone()]);

  const bag = new RoundedBoxGeometry(0.2, 0.18, 0.12, 2, 0.04);
  bag.translate(0, 0.33, -0.19);

  const lantern = new IcosahedronGeometry(0.06, 1);
  lantern.translate(0.2, 0.62, 0.05);

  const halo = new TorusGeometry(0.24, 0.018, 6, 24);
  halo.rotateX(Math.PI / 2);
  halo.translate(0, 0.02, 0);

  // Cosmetic hats.
  const party = new ConeGeometry(0.1, 0.24, 12);
  party.translate(0, 0.72, 0);
  const crownBase = new CylinderGeometry(0.11, 0.1, 0.08, 10, 1, true);
  crownBase.translate(0, 0.62, 0);
  const crownPts: BufferGeometry[] = [crownBase];
  for (let k = 0; k < 5; k++) {
    const sp = new ConeGeometry(0.025, 0.07, 4);
    const a = (k / 5) * Math.PI * 2;
    sp.translate(Math.sin(a) * 0.1, 0.69, Math.cos(a) * 0.1);
    crownPts.push(sp);
  }
  const crown = merge(crownPts);
  const petals: BufferGeometry[] = [];
  for (let k = 0; k < 5; k++) {
    const p = new SphereGeometry(0.04, 8, 6);
    const a = (k / 5) * Math.PI * 2;
    p.translate(Math.sin(a) * 0.05 + 0.08, 0.62, Math.cos(a) * 0.05);
    petals.push(p);
  }
  const flower = merge(petals);
  const topHatBrim = new CylinderGeometry(0.16, 0.16, 0.02, 14);
  topHatBrim.translate(0, 0.6, 0);
  const topHatTop = new CylinderGeometry(0.1, 0.1, 0.2, 14);
  topHatTop.translate(0, 0.71, 0);
  const topHat = merge([topHatBrim, topHatTop]);
  const beanie = new SphereGeometry(0.16, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  beanie.scale(1, 0.8, 1);
  beanie.translate(0, 0.53, 0);
  const pom = new SphereGeometry(0.045, 8, 6);
  pom.translate(0, 0.67, 0);
  const beanieG = merge([beanie, pom]);

  return {
    body, belly, hair, eyes, foot, hat, umbrella, closed, stop, arrow, bag, lantern, halo,
    hats: { party, crown, flower, topHat, beanie: beanieG } as Record<string, BufferGeometry>,
  };
}

export type PartGeometries = ReturnType<typeof makePartGeometries>;

/** A static, non-instanced lemming (golden statues, title screen, results). */
export function makeLemmingModel(geo: PartGeometries, mat?: MeshStandardMaterial): Group {
  const g = new Group();
  const m = (c: string, rough = 0.55) => mat ?? new MeshStandardMaterial({ color: c, roughness: rough });
  g.add(new Mesh(geo.body, m(LEMMING_COLORS.body)));
  g.add(new Mesh(geo.belly, m(LEMMING_COLORS.belly)));
  g.add(new Mesh(geo.hair, m(LEMMING_COLORS.hair)));
  g.add(new Mesh(geo.eyes, m(LEMMING_COLORS.eyes, 0.2)));
  const fl = new Mesh(geo.foot, m(LEMMING_COLORS.feet));
  fl.position.x = -0.075;
  const fr = new Mesh(geo.foot, m(LEMMING_COLORS.feet));
  fr.position.x = 0.075;
  g.add(fl, fr);
  g.traverse((o) => {
    if (o instanceof Mesh) o.castShadow = true;
  });
  return g;
}
