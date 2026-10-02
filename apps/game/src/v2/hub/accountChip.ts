import "./account.css";
import { LIMITS, type Provider, type ProvidersResponse } from "@driftlings/net";
import { ICONS, plain } from "../ui/kit";
import { account, logout, onAccount, providers, rename, startEmail, startOAuth, type AccountNotice } from "../net";
import { art, button, h, toast, trapFocus } from "./dom";
import { failText } from "./sheet";

const MAIL = '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3.5 7l8.5 6.5L20.5 7"/>';
const LINK = '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>';
const PROVIDER_NAME: Record<Provider, string> = { email: "Email", google: "Google", discord: "Discord" };

/**
 * The account chip in the hub's corner: this device's cozy name, a tap to rename, and links to
 * keep the account on other devices (email, Google, Discord: whichever the server offers).
 */
export function accountChip(): HTMLElement {
  const name = h("span.nm", {}, "Guest");
  const chip = button(
    "button.hb-chip.sp-pill.cream",
    { "aria-haspopup": "dialog", "aria-expanded": "false", title: "Your account", onclick: () => toggle() },
    h("img.head", { src: "/ui/kit/head_home.webp", alt: "" }),
    name,
    art(plain('<path d="M7 10l5 5 5-5"/>', "currentColor", 2.4), "caret"),
  );
  const box = h("div.hb-chip-wrap", {}, chip);
  let pop: HTMLElement | null = null;
  let untrap: (() => void) | null = null;

  const paint = () => {
    const p = account().player;
    name.textContent = p?.name ?? "Guest";
    chip.classList.toggle("linked", !!p?.linked);
  };
  onAccount((_, notice) => {
    paint();
    if (pop) fill();
    if (notice) noticeToast(notice);
  });
  paint();

  function toggle(open = !pop) {
    if (!open) {
      untrap?.();
      pop?.remove();
      pop = null;
      chip.setAttribute("aria-expanded", "false");
      removeEventListener("pointerdown", outside, true);
      removeEventListener("keydown", onKey, true);
      chip.focus();
      return;
    }
    pop = h("div.hb-account.sp-panel", { role: "dialog", "aria-label": "Your account" });
    box.append(pop);
    chip.setAttribute("aria-expanded", "true");
    fill();
    untrap = trapFocus(pop);
    pop.querySelector<HTMLInputElement>("input")?.focus();
    addEventListener("pointerdown", outside, true);
    addEventListener("keydown", onKey, true);
  }
  const outside = (e: Event) => {
    if (pop && !box.contains(e.target as Node)) toggle(false);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && pop) {
      e.stopPropagation();
      e.preventDefault();
      toggle(false);
    }
  };

  /** The popover's contents for the account as it is now. */
  function fill() {
    if (pop) fillAccount(pop);
  }

  return box;
}

/**
 * Your account, filled into `into` (the hub chip's popover, the settings' Account tab): your cozy
 * name, linked sign-ins, and ways to link one. Call again when the account changes (onAccount).
 */
export function fillAccount(into: HTMLElement) {
  const { player, identities } = account();

  // Your cozy name.
  const input = h("input.name-field", { type: "text", maxlength: LIMITS.nameMax, minlength: LIMITS.nameMin, autocomplete: "nickname", spellcheck: "false", "aria-label": "Your cozy name", placeholder: "Pick a cozy name" });
  input.value = player?.name ?? "";
  const msg = h("p.msg", { role: "status" });
  const save = button("button.save.sp-pill.moss", { type: "submit" }, art(plain(ICONS.check, "#fff", 2.6)), "Save");
  const form = h("form.rename", {}, input, save);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const want = input.value.trim();
    if (want.length < LIMITS.nameMin) {
      msg.textContent = `Names are ${LIMITS.nameMin} to ${LIMITS.nameMax} letters long.`;
      return;
    }
    if (want === player?.name) return;
    save.disabled = true;
    try {
      await rename(want);
      toast(`Hello, ${want}!`);
    } catch (err) {
      msg.textContent = failText(err, "rename");
      save.disabled = false;
    }
  });

  const parts: HTMLElement[] = [h("h3", {}, "Your cozy name"), form, msg];

  // Linked sign-ins.
  if (identities.length) {
    parts.push(
      h("h3", {}, "Linked"),
      h("ul.linked", {}, ...identities.map((i) => h("li", {}, art(plain(ICONS.check, "currentColor", 2.6)), h("b", {}, PROVIDER_NAME[i.provider]), i.email ? h("span", {}, i.email) : null))),
    );
  }

  // Linking (for players who haven't yet, or to add another way in).
  const linkBox = h("div.link-box", {}, h("p.muted", {}, "Looking for which ways in this island offers…"));
  const linkHead = h("h3", {}, art(plain(LINK, "currentColor", 2.2)), player?.linked ? "Add another way in" : "Keep it on every device");
  parts.push(linkHead, linkBox);
  providers()
    .then((p) => {
      // Nothing left to link: no section at all.
      const left = (["email", "google", "discord"] as const).some((x) => p[x] && !identities.some((i) => i.provider === x));
      if (!left && identities.length) {
        linkHead.remove();
        linkBox.remove();
      } else linkButtons(linkBox, p, identities.map((i) => i.provider));
    })
    .catch(() => linkBox.replaceChildren(h("p.muted", {}, "Linking is out of reach just now.")));

  if (player?.linked) parts.push(button("button.signout", { onclick: () => void logout().then(() => toast("Signed out of this device.")) }, "Sign out of this device"));
  into.replaceChildren(...parts);
}

function linkButtons(into: HTMLElement, p: ProvidersResponse, have: Provider[]) {
  const items: HTMLElement[] = [];
  const missing = (x: Provider) => p[x] && !have.includes(x);
  if (!p.email && !p.google && !p.discord) {
    into.replaceChildren(h("p.muted", {}, "Linking isn't switched on for this server yet. Your account lives on this device for now."));
    return;
  }
  items.push(h("p.muted", {}, account().player?.linked ? "Sign in with another account too:" : "Link an account to keep your name, islands and scores, and play on another device."));
  if (missing("email")) {
    const mail = h("input.mail-field", { type: "email", autocomplete: "email", placeholder: "you@example.com", "aria-label": "Your email address", required: true });
    const send = button("button.sp-pill.sky", { type: "submit" }, art(plain(MAIL, "currentColor", 2.2)), "Send me a link");
    const note = h("p.msg", { role: "status" });
    const f = h("form.email", {}, mail, send);
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      send.disabled = true;
      try {
        await startEmail(mail.value.trim());
        f.replaceChildren(h("p.sent", {}, "A sign-in link is on its way. Open it on this device to link your account."));
      } catch (err) {
        note.textContent = failText(err, "link");
        send.disabled = false;
      }
    });
    items.push(f, note);
  }
  const oauth = (["google", "discord"] as const).filter(missing);
  if (oauth.length) {
    items.push(
      h(
        "div.oauth",
        {},
        ...oauth.map((x) =>
          button(`button.sp-pill.${x === "google" ? "cream" : "lilac"}`, {
            onclick: () => void startOAuth(x).catch((err) => toast(failText(err, "link"), "warn")),
          }, `Link ${PROVIDER_NAME[x]}`),
        ),
      ),
    );
  }
  into.replaceChildren(...items);
}

/** What to tell the player after a sign-in came back. */
function noticeToast(n: AccountNotice) {
  if (n.kind === "linked") toast(n.merged ? "Linked! Your islands and scores came along." : "Signed in. Welcome back!");
  else if (n.kind === "auth-error") toast(n.code === "cancelled" ? "Sign-in cancelled." : "That sign-in link didn't work (it may have expired). Try again?", "warn");
}
