import { LanternHud, type HudCallbacks } from "../hud/lanternHud";

/**
 * The page's one lantern HUD, lent to whichever play session is attached. It's made once (it
 * listens to the settings for good), and its buttons call the session that has it now; a
 * session going takes the HUD off the page, the next one puts it back.
 */
let shared: { hud: LanternHud; to: HudCallbacks | null } | null = null;

export function mountHud(to: HudCallbacks): LanternHud {
  if (!shared) {
    const s: { hud: LanternHud | null; to: HudCallbacks | null } = { hud: null, to };
    s.hud = new LanternHud({
      onSkill: (k) => s.to?.onSkill(k),
      onPause: () => s.to?.onPause(),
      onSpeed: () => s.to?.onSpeed(),
      onNuke: () => s.to?.onNuke(),
      onRestart: () => s.to?.onRestart(),
      onRewind: () => s.to?.onRewind(),
      onRate: (d) => s.to?.onRate(d),
      onSettings: () => s.to?.onSettings(),
      onMap: () => s.to?.onMap(),
      onSkillInfo: (k) => s.to?.onSkillInfo?.(k),
    });
    shared = s as { hud: LanternHud; to: HudCallbacks | null };
    return shared.hud;
  }
  shared.to = to;
  if (!shared.hud.el.isConnected) document.body.append(shared.hud.world, shared.hud.el);
  return shared.hud;
}

/** Take the HUD off the page (cards and all); its buttons do nothing until it's mounted again. */
export function unmountHud(hud: LanternHud) {
  if (shared?.hud === hud) shared.to = null;
  hud.target(null);
  hud.markers([]);
  hud.el.querySelectorAll(".card-wrap").forEach((c) => c.remove());
  hud.world.remove();
  hud.el.remove();
}
