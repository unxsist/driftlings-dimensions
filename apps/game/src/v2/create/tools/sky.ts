import type { WeatherSpec } from "@driftlings/levels3";
import type { Editor } from "../editor";
import { TOOL_ART } from "../icons";
import { el, note, pill, section, slider } from "../ui/widgets";
import type { Tool } from "./tool";
import { pct as percent, t } from "../../i18n";

/**
 * Sky: the time of day, where the sun stands, and the air (fireflies, haze, drifting motes), all
 * live as you slide. Half way on the air sliders is the world's own amount. Never re-grows the
 * island.
 */
export class SkyTool implements Tool {
  readonly id = "sky" as const;
  get name() {
    return t("create.tool.sky");
  }
  readonly art = TOOL_ART.sky!;
  readonly felt = "butter" as const;
  readonly show = { paths: 0.3 };

  constructor(private ed: Editor) {}

  help() {
    return t("sky.help");
  }

  private set(k: keyof WeatherSpec, v: number | undefined, live: boolean) {
    const f = (s: Editor["spec"]) => {
      s.weather ??= {};
      if (v === undefined) delete s.weather[k];
      else s.weather[k] = Math.round(v * 1000) / 1000;
      if (!Object.keys(s.weather).length) delete s.weather;
    };
    if (live) this.ed.doc.live(f);
    else this.ed.doc.edit(f);
  }

  panel(box: HTMLElement) {
    const ed = this.ed, w = ed.spec.weather ?? {}, shell = ed.world.shell;
    const tod = w.tod ?? shell.tod;
    const sunAz = w.sunAz ?? Math.round(((0.3 * 180) / Math.PI + 360) % 360);
    const pct = (v: number) => (Math.abs(v - 0.5) < 0.02 ? t("sky.own") : percent(v * 2));
    const slide = (k: keyof WeatherSpec, label: string, value: number, min: number, max: number, format: (v: number) => string, ends?: [string, string]) =>
      slider({ label, value, min, max, step: max > 1 ? 1 : 0.01, format, ends, onInput: (v) => this.set(k, v, true), onChange: () => ed.doc.end() });
    box.append(
      section(t("sky.timeOfDay"),
        slide("tod", t("sky.time"), tod, 0, 1, (v) => (v < 0.12 ? t("sky.dusk") : v < 0.3 ? t("sky.evening") : v < 0.55 ? t("sky.golden") : v < 0.8 ? t("sky.afternoon") : t("sky.noon")), [t("sky.dusk"), t("sky.noon")]),
        slide("sunAz", t("sky.sunFrom"), sunAz, 0, 359, (v) => compass(v)),
      ),
      section(t("sky.air"),
        slide("fireflies", t("sky.fireflies"), w.fireflies ?? 0.5, 0, 1, pct, [t("sky.none"), t("sky.twice")]),
        slide("haze", t("sky.haze"), w.haze ?? 0.5, 0, 1, pct, [t("sky.clear"), t("sky.misty")]),
        slide("motes", t("sky.motes"), w.motes ?? 0.5, 0, 1, pct, [t("sky.none"), t("sky.plenty")]),
        note(t("sky.halfWay"), "dim"),
      ),
      el("div", { class: "ce-actions" }, pill(t("sky.reset"), () => {
        ed.doc.edit((s) => delete s.weather);
      }, { color: "stone" })),
    );
  }
}

function compass(deg: number) {
  const names = t("sky.compass").split("|");
  return `${names[Math.round(deg / 45) % 8]} (${Math.round(deg)}°)`;
}
