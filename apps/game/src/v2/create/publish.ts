import { decodeReplay, verifyReplay } from "@driftlings/pathsim";
import { compile } from "@driftlings/levels3";
import { ApiError, OfflineError, ensureAccount, publishLevel, serverStatus, shareUrl, uploadThumb } from "../net";
import type { Editor } from "./editor";
import { putIsland } from "./drafts";
import { bounds } from "./geometry";
import { problemText } from "./problems";
import { failText } from "../hub/sheet";
import { t } from "../i18n";

/**
 * A picture of the island for its card: the camera framed on the whole island from a pleasant
 * angle, the editor's markings hidden, one frame drawn, then copied straight off the canvas and
 * scaled down to a 16:9 WebP (480×270 by default).
 */
export async function snapshot(ed: Editor, w = 480, h = 270): Promise<Blob | null> {
  const rig = ed.world.rig;
  const keep = { goal: rig.goal.clone(), target: rig.target.clone(), yaw: rig.yaw, pitch: rig.pitchBias, zoom: rig.zoom, zoomGoal: rig.zoomGoal };
  const overlay = ed.overlay.group.visible;
  ed.overlay.visible = false;
  ed.props.hideGhost();
  ed.frameIsland(true, true);
  rig.yaw = 0.8;
  rig.pitchBias = 0.05;
  const b = bounds(ed.spec, 4);
  rig.goal.y = rig.target.y = b.y;
  let bmp: ImageBitmap | null = null;
  const labels = ed.labels.el.style.display;
  ed.labels.visible = false;
  try {
    // Let the page draw a few real frames of the new view (the post's history settles), then copy
    // the canvas straight after one is drawn (this callback runs after the game's own this frame).
    const hold = () => {
      rig.target.copy(rig.goal);
      rig.zoom = rig.zoomGoal;
    };
    for (let k = 0; k < 5; k++) {
      hold();
      await new Promise((r) => requestAnimationFrame(r));
    }
    bmp = await new Promise<ImageBitmap>((res, rej) => requestAnimationFrame(() => createImageBitmap(ed.canvas).then(res, rej)));
  } catch (e) {
    console.warn("[create] snapshot:", (e as Error).message);
  } finally {
    rig.goal.copy(keep.goal);
    rig.target.copy(keep.target);
    rig.yaw = keep.yaw;
    rig.pitchBias = keep.pitch;
    rig.zoom = keep.zoom;
    rig.zoomGoal = keep.zoomGoal;
    ed.overlay.visible = overlay;
    ed.labels.el.style.display = labels;
  }
  if (!bmp) return null;
  // Crop the middle to 16:9, then scale down.
  const sw = bmp.width, sh = bmp.height;
  const cw = Math.min(sw, (sh * 16) / 9), ch = Math.min(sh, (sw * 9) / 16);
  const oc = new OffscreenCanvas(w, h);
  const cx = oc.getContext("2d")!;
  cx.imageSmoothingQuality = "high";
  cx.drawImage(bmp, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, w, h);
  bmp.close();
  try {
    const blob = await oc.convertToBlob({ type: "image/webp", quality: 0.82 });
    return blob.type === "image/webp" ? blob : await oc.convertToBlob({ type: "image/png" });
  } catch {
    return null;
  }
}

export type PublishOutcome =
  | { ok: true; code: string; url: string; thumb: boolean }
  | { ok: false; why: "no-clear" | "stale-clear" | "errors" | "offline" | "outdated" | "refused"; message: string; problems?: string[] };

/**
 * Share the island: it needs a kept clear that still wins it and no errors. The clear is played
 * again here on the level as it is (so the score sent is exactly the one the server will find),
 * then the level and the run go to the community server, then its picture. A server that's out
 * of reach leaves the draft as it is.
 */
export async function publish(ed: Editor): Promise<PublishOutcome> {
  const spec = structuredClone(ed.spec);
  if (ed.problems.some((p) => p.level === "error")) return { ok: false, why: "errors", message: t("share.fixRed") };
  const clear = ed.record.clear;
  if (!clear) return { ok: false, why: "no-clear", message: t("share.noClear") };
  let level;
  try {
    level = compile(spec).level;
  } catch (e) {
    const error = (e as Error).message.replace(/^[^:]*: /, "");
    return { ok: false, why: "errors", message: problemText({ code: "compile", msg: "compile", params: { error }, text: error }) };
  }
  let claimed;
  try {
    const v = verifyReplay(level, decodeReplay(clear.replay));
    if (!v.passed) return { ok: false, why: "stale-clear", message: t("share.staleLoses") };
    claimed = { saved: v.saved, score: v.score, ticks: v.ticks };
  } catch {
    return { ok: false, why: "stale-clear", message: t("share.staleOld") };
  }
  const status = await serverStatus(true);
  if (status === "offline") return { ok: false, why: "offline", message: t("share.offline") };
  if (status === "outdated") return { ok: false, why: "outdated", message: t("share.outdated") };
  const thumbP = snapshot(ed);
  try {
    await ensureAccount();
    const res = await publishLevel(spec, clear.replay, claimed);
    let thumb = false;
    const blob = await thumbP;
    if (blob) {
      try {
        await uploadThumb(res.code, blob);
        thumb = true;
      } catch (e) {
        console.warn("[create] the picture didn't upload:", (e as Error).message);
      }
      ed.record.thumb = blob;
    }
    const url = shareUrl(res.code);
    ed.record.published = { code: res.code, url, at: Date.now(), key: ed.compiled?.key ?? "" };
    await putIsland(ed.record);
    return { ok: true, code: res.code, url, thumb };
  } catch (e) {
    if (e instanceof OfflineError) return { ok: false, why: "offline", message: t("share.offline") };
    if (e instanceof ApiError) {
      const problems = (e.data.problems ?? []).map(problemText);
      return { ok: false, why: "refused", message: failText(e, "share"), problems };
    }
    return { ok: false, why: "refused", message: t("fail.what.share") };
  }
}
