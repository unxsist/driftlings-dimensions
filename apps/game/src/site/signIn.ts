import { handleAuthRedirect } from "../v2/net/account";
import { el, startPage } from "./common";
import { w } from "./words";

/**
 * Where a sign-in started in the game comes back to (the server's redirect, `/app-sign-in`
 * `#auth=<code>`): the one-time code, to type into the game (Community › your account), or, for
 * a moderator, used here in the browser instead (the moderation and insights pages need it).
 */

const hash = new URLSearchParams(location.hash.replace(/^#/, ""));
const code = hash.get("auth");
const failed = hash.get("auth_error");
// (The code stays off the address bar, the history and any later page's referrer.)
history.replaceState(null, "", location.pathname);
let here: "no" | "busy" | "done" | "failed" = "no";
let copied = false;

function home(): HTMLElement {
  const a = el("a", "btn btn-ghost", w("island.home"));
  a.href = "/";
  return a;
}

function render() {
  const box = document.querySelector("#signin")!;
  if (!code || failed) return box.replaceChildren(el("h1", "title", w("signin.error.title")), el("p", "lead", w("signin.error.text")), home());
  if (here === "done") return box.replaceChildren(el("h1", "title", w("signin.title")), el("p", "lead", w("signin.done")), home());
  const copy = el("button", "btn btn-glow", w(copied ? "signin.copied" : "signin.copy"));
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(code);
      copied = true;
      render();
    } catch {
      // (No clipboard: the code is there to select.)
    }
  };
  const use = el("button", "btn btn-ghost", w("signin.here"));
  use.disabled = here === "busy";
  use.onclick = async () => {
    here = "busy";
    render();
    // The account module redeems what's in the address's hash.
    history.replaceState(null, "", `${location.pathname}#auth=${encodeURIComponent(code)}`);
    const n = await handleAuthRedirect();
    here = n?.kind === "linked" ? "done" : "failed";
    render();
  };
  box.replaceChildren(
    el("h1", "title", w("signin.title")),
    el("p", "lead", w("signin.text")),
    el("div", "code-card", el("p", "code", code), copy, el("p", "small", w("signin.once"))),
    ...(here === "failed" ? [el("p", "lead", w("signin.error.text"))] : []),
    el("div", "links", use, home()),
  );
}

void startPage(render);
