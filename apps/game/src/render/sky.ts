import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from "three";
import type { Lighting, Palette } from "./palette";

/** Gradient sky dome with a soft sun glow and faint painterly noise. */
export class Sky {
  readonly mesh: Mesh;
  private mat: ShaderMaterial;

  constructor(pal: Palette, light: Lighting) {
    const tint = new Color(light.skyTint).lerp(new Color("#ffffff"), 0.45);
    this.mat = new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTop: { value: new Color(pal.skyTop).multiply(tint) },
        uHorizon: { value: new Color(pal.skyHorizon).multiply(tint) },
        uBottom: { value: new Color(pal.skyBottom).multiply(tint) },
        uSun: { value: new Vector3(...light.sunDir).normalize() },
        uSunColor: { value: new Color(light.sunColor) },
        uStars: { value: light.night ? 1 : 0 },
        uTime: { value: 0 },
        uFlash: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop, uHorizon, uBottom, uSunColor, uSun;
        uniform float uStars, uTime, uFlash;
        varying vec3 vDir;
        float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main() {
          vec3 d = normalize(vDir);
          float y = d.y;
          vec3 col = y > 0.0 ? mix(uHorizon, uTop, pow(clamp(y * 1.6, 0.0, 1.0), 0.7)) : mix(uHorizon, uBottom, smoothstep(0.0, 0.55, -y));
          float n = fract(sin(dot(floor(d.xz * 40.0 + d.y * 17.0), vec2(12.9898, 78.233))) * 43758.5453);
          col *= 0.985 + 0.03 * n;
          float s = max(dot(d, uSun), 0.0);
          col += uSunColor * (pow(s, 64.0) * 0.6 + pow(s, 6.0) * 0.18);
          if (uStars > 0.0) {
            vec2 cell = vec2(atan(d.z, d.x) * 160.0, d.y * 160.0);
            vec2 g = floor(cell);
            float r = h(g);
            float tw = 0.6 + 0.4 * sin(uTime * 2.0 + r * 40.0);
            float dotShape = smoothstep(0.3, 0.0, length(fract(cell) - 0.5));
            col += vec3(step(0.994, r) * dotShape * tw * 0.9);
          }
          col += uFlash * vec3(0.8, 0.85, 1.0);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.mesh = new Mesh(new SphereGeometry(400, 32, 16), this.mat);
    this.mesh.renderOrder = -10;
    this.mesh.frustumCulled = false;
  }

  update(t: number, flash = 0) {
    this.mat.uniforms.uTime!.value = t;
    this.mat.uniforms.uFlash!.value = flash;
  }
}
