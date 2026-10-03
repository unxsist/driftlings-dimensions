import "./account.css";
import { LIMITS, type Provider, type ProvidersResponse } from "@driftlings/net";
import { ICONS, plain } from "../ui/kit";
import { account, logout, onAccount, providers, rename, startEmail, startOAuth, type AccountNotice } from "../net";
import { art, button, h, toast, trapFocus } from "./dom";
import { failText } from "./sheet";
import { t } from "../i18n";

const MAIL = '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3.5 7l8.5 6.5L20.5 7"/>';
const LINK = '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>';
/** A way to sign in, by name (Google and Discord are names; email is a word). */
const providerName = (p: Provider): string => (p === "email" ? t("acct.email") : p === "google" ? "Google" : "Discord");

/**
 * The account chip in the hub's corner: this device's cozy name, a tap to rename, and links to
 * keep the account on other devices (email, Google, Discord: whichever the server offers).
 */
export function accountChip(): HTMLElement {
  const name = h("span.nm", {}, t("acct.guest"));
  const chip = button(
    "button.hb-chip.sp-pill.cream",
    { "aria-haspopup": "dialog", "aria-expanded": "false", title: t("acct.yours"), onclick: () => toggle() },
    h("img.head", { src: "/ui/kit/head_home.webp", alt: "" }),
    name,
    art(plain('<path d="M7 10l5 5 5-5"/>', "currentColor", 2.4), "caret"),
  );
  const box = h("div.hb-chip-wrap", {}, chip);
  let pop: HTMLElement | null = null;
  let untrap: (() => void) | null = null;

  const paint = () => {
    const p = account().player;
    name.textContent = p?.name ?? t("acct.guest");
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
    pop = h("div.hb-account.sp-panel", { role: "dialog", "aria-label": t("acct.yours") });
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
  const input = h("input.name-field", { type: "text", maxlength: LIMITS.nameMax, minlength: LIMITS.nameMin, autocomplete: "nickname", spellcheck: "false", "aria-label": t("acct.name"), placeholder: t("acct.pickName") });
  input.value = player?.name ?? "";
  const msg = h("p.msg", { role: "status" });
  const save = button("button.save.sp-pill.moss", { type: "submit" }, art(plain(ICONS.check, "#fff", 2.6)), t("acct.save"));
  const form = h("form.rename", {}, input, save);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const want = input.value.trim();
    if (want.length < LIMITS.nameMin) {
      msg.textContent = t("acct.nameLength", { min: LIMITS.nameMin, max: LIMITS.nameMax });
      return;
    }
    if (want === player?.name) return;
    save.disabled = true;
    try {
      await rename(want);
      toast(t("acct.hello", { name: want }));
    } catch (err) {
      msg.textContent = failText(err, "rename");
      save.disabled = false;
    }
  });

  const parts: HTMLElement[] = [h("h3", {}, t("acct.name")), form, msg];

  // Linked sign-ins.
  if (identities.length) {
    parts.push(
      h("h3", {}, t("acct.linked")),
      h("ul.linked", {}, ...identities.map((i) => h("li", {}, art(plain(ICONS.check, "currentColor", 2.6)), h("b", {}, providerName(i.provider)), i.email ? h("span", {}, i.email) : null))),
    );
  }

  // Linking (for players who haven't yet, or to add another way in).
  const linkBox = h("div.link-box", {}, h("p.muted", {}, t("acct.looking")));
  const linkHead = h("h3", {}, art(plain(LINK, "currentColor", 2.2)), player?.linked ? t("acct.another") : t("acct.keep"));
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
    .catch(() => linkBox.replaceChildren(h("p.muted", {}, t("acct.linkAway"))));

  if (player?.linked) parts.push(button("button.signout", { onclick: () => void logout().then(() => toast(t("acct.signedOut"))) }, t("acct.signOut")));
  into.replaceChildren(...parts);
}

function linkButtons(into: HTMLElement, p: ProvidersResponse, have: Provider[]) {
  const items: HTMLElement[] = [];
  const missing = (x: Provider) => p[x] && !have.includes(x);
  if (!p.email && !p.google && !p.discord) {
    into.replaceChildren(h("p.muted", {}, t("acct.noLinking")));
    return;
  }
  items.push(h("p.muted", {}, account().player?.linked ? t("acct.alsoSignIn") : t("acct.linkWhy")));
  if (missing("email")) {
    const mail = h("input.mail-field", { type: "email", autocomplete: "email", placeholder: t("acct.mailPlaceholder"), "aria-label": t("acct.mail"), required: true });
    const send = button("button.sp-pill.sky", { type: "submit" }, art(plain(MAIL, "currentColor", 2.2)), t("acct.sendLink"));
    const note = h("p.msg", { role: "status" });
    const f = h("form.email", {}, mail, send);
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      send.disabled = true;
      try {
        await startEmail(mail.value.trim());
        f.replaceChildren(h("p.sent", {}, t("acct.sent")));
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
          }, t("acct.linkWith", { provider: providerName(x) })),
        ),
      ),
    );
  }
  into.replaceChildren(...items);
}

/** What to tell the player after a sign-in came back. */
function noticeToast(n: AccountNotice) {
  if (n.kind === "linked") toast(n.merged ? t("acct.merged") : t("acct.welcome"));
  else if (n.kind === "auth-error") toast(n.code === "cancelled" ? t("acct.cancelled") : t("acct.authFailed"), "warn");
}
