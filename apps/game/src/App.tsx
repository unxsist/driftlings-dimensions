import { Match, Show, Switch } from "solid-js";
import { fps, getSave, modal, screen } from "./app/controller";
import { StampLayer, Tip, Toasts } from "./ui/common";
import { Title } from "./ui/Title";
import { MapScreen } from "./ui/MapScreen";
import { PlayHud } from "./ui/PlayHud";
import { Results } from "./ui/Results";
import { Achievements, Daily, HallOfFame, Help, PauseMenu, PhotoPanel, Settings, SkillTree, Wardrobe } from "./ui/Modals";
import { Editor } from "./ui/Editor";
import { Community } from "./ui/Community";
import { Profile } from "./ui/Profile";

export function App() {
  return (
    <>
      <Switch>
        <Match when={screen() === "loading"}><div class="loading">gathering lemmings…</div></Match>
        <Match when={screen() === "title"}><Title /></Match>
        <Match when={screen() === "map"}><MapScreen /></Match>
        <Match when={screen() === "play"}><PlayHud /><PhotoPanel /></Match>
        <Match when={screen() === "editor"}><Editor /></Match>
        <Match when={screen() === "community"}><Community /></Match>
      </Switch>
      <Tip />
      <Toasts />
      <StampLayer />
      <Switch>
        <Match when={modal() === "pause"}><PauseMenu /></Match>
        <Match when={modal() === "results"}><Results /></Match>
        <Match when={modal() === "settings"}><Settings /></Match>
        <Match when={modal() === "achievements"}><Achievements /></Match>
        <Match when={modal() === "tree"}><SkillTree /></Match>
        <Match when={modal() === "wardrobe"}><Wardrobe /></Match>
        <Match when={modal() === "daily"}><Daily /></Match>
        <Match when={modal() === "help"}><Help /></Match>
        <Match when={modal() === "profile"}><Profile /></Match>
        <Match when={modal() === "fame"}><HallOfFame /></Match>
      </Switch>
      <Show when={getSave().settings.showFps}><div class="fps">{fps()} fps</div></Show>
    </>
  );
}
