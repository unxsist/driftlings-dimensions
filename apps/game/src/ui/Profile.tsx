import { For, Show, createResource, createSignal } from "solid-js";
import type { PlayerSearchResult } from "@lr/net";
import { Modal } from "./common";
import { setModal, toast } from "../app/controller";
import { api } from "../net";

/** Player profile: cute generated name, optional sign-in to sync across devices, and friends. */
export function Profile() {
  const [me, { refetch }] = createResource(() => api.me().catch(() => null));
  const [name, setName] = createSignal("");
  const [q, setQ] = createSignal("");
  const [found, setFound] = createSignal<PlayerSearchResult[]>([]);
  const rename = async () => {
    try {
      await api.rename(name());
      toast("Name updated ✿", "info", 1500);
      setName("");
      void refetch();
    } catch (e) {
      toast((e as Error).message || "That name didn't work", "info");
    }
  };
  const search = async () => {
    try {
      setFound((await api.searchPlayers(q())).players);
    } catch {
      setFound([]);
    }
  };
  const toggle = async (p: PlayerSearchResult) => {
    try {
      const r = p.following ? await api.unfollow(p.id) : await api.follow(p.id);
      setFound((list) => list.map((x) => (x.id === p.id ? { ...x, following: r.following } : x)));
      void refetch();
    } catch {
      toast("Couldn't reach the server", "info");
    }
  };
  const signIn = async (provider: "github" | "google" | "discord") => {
    try {
      location.href = await api.oauthUrl(provider, location.origin + location.pathname);
    } catch (e) {
      toast((e as Error).message || "Sign-in isn't configured on this server yet", "info", 4000);
    }
  };
  return (
    <Modal onClose={() => setModal(null)}>
      <h2>Your profile</h2>
      <Show when={me()} fallback={<p class="muted">{me.loading ? "Looking you up…" : "The leaderboard server is offline. You can still play; runs sync later."}</p>}>
        <p class="muted" style={{ margin: "8px 0" }}>
          You're <b class="hand" style={{ "font-size": "24px", color: "var(--accent)" }}>{me()!.player.name}</b>
          <Show when={me()!.player.oauthProvider}> · signed in with {me()!.player.oauthProvider}</Show>
        </p>
        <div class="row">
          <input value={name()} onInput={(e) => setName(e.currentTarget.value)} placeholder="New name (3–24 chars)" maxLength={24}
            style={{ flex: 1, padding: "9px 12px", "border-radius": "10px", border: "2px solid rgba(59,51,80,0.15)", font: "inherit" }} />
          <button class="btn small" disabled={name().trim().length < 3} onClick={rename}>Rename</button>
        </div>
        <Show when={!me()!.player.oauthProvider}>
          <h3 style={{ "margin-top": "16px" }}>Keep your progress everywhere</h3>
          <p class="small muted">Optional: link an account to claim your name and sync across devices.</p>
          <div class="row">
            <button class="btn ghost small" onClick={() => signIn("github")}>GitHub</button>
            <button class="btn ghost small" onClick={() => signIn("google")}>Google</button>
            <button class="btn ghost small" onClick={() => signIn("discord")}>Discord</button>
          </div>
        </Show>
        <h3 style={{ "margin-top": "16px" }}>Friends</h3>
        <p class="small muted">Follow players to see them on the Friends leaderboards.</p>
        <div class="row">
          <input value={q()} onInput={(e) => setQ(e.currentTarget.value)} onKeyDown={(e) => e.key === "Enter" && search()} placeholder="Search by name"
            style={{ flex: 1, padding: "9px 12px", "border-radius": "10px", border: "2px solid rgba(59,51,80,0.15)", font: "inherit" }} />
          <button class="btn sky small" onClick={search}>Search</button>
        </div>
        <table class="board" style={{ "margin-top": "8px" }}>
          <tbody>
            <For each={found()}>
              {(p) => (
                <tr>
                  <td>{p.name}</td>
                  <td class="val"><button class={`tab ${p.following ? "on" : ""}`} onClick={() => toggle(p)}>{p.following ? "Following" : "Follow"}</button></td>
                </tr>
              )}
            </For>
            <Show when={!found().length}>
              <For each={me()!.following}>{(p) => <tr><td>{p.name}</td><td class="val small muted">following</td></tr>}</For>
            </Show>
          </tbody>
        </table>
      </Show>
    </Modal>
  );
}
