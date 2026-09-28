import { Show } from "solid-js";
import { Icon } from "./icons";
import { getSave, goMap, playDaily, setModal, setScreen, totalStars } from "../app/controller";
import { initAudio, audio } from "../audio";

export function Title() {
  const start = () => {
    void initAudio().then(() => audio.sfx("uiClick"));
    goMap();
  };
  return (
    <>
      <div class="title-wrap passthrough">
        <h1 class="logo">
          Lemmings
          <span>reignited</span>
        </h1>
        <div class="tagline">Tiny lemmings. Many dimensions. Very little common sense.</div>
        <div class="menu interactive">
          <button class="btn big" onClick={start}>
            {totalStars(getSave()) > 0 ? "Continue" : "Play"}
          </button>
          <button class="btn sky" onClick={() => { void initAudio(); playDaily(); }}>Daily Challenge</button>
          <button class="btn lav" onClick={() => { void initAudio(); setScreen("community"); }}>Community Levels</button>
          <button class="btn mint" onClick={() => { void initAudio(); setScreen("editor"); }}>Level Editor</button>
          <div class="row">
            <button class="btn ghost small" onClick={() => setModal("achievements")}>Achievements</button>
            <button class="btn ghost small" onClick={() => setModal("settings")}>Settings</button>
            <button class="btn ghost small" onClick={() => setModal("help")}>How to play</button>
            <button class="btn ghost small" onClick={() => setModal("profile")}>Profile</button>
          </div>
        </div>
      </div>
      <div class="corner">
        <Show when={totalStars(getSave()) > 0}>
          <span class="pill">{Icon.star(true)} {totalStars(getSave())}</span>
          <span class="pill">{Icon.gem()} {getSave().gems}</span>
        </Show>
        <span class="pill hand" style={{ "font-size": "18px" }}>poke a lemming ✿</span>
      </div>
    </>
  );
}
