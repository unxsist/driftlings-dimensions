import { render } from "solid-js/web";
import "./styles.css";
import { App } from "./App";
import { boot } from "./app/controller";

const canvas = document.getElementById("stage") as HTMLCanvasElement;
render(() => <App />, document.getElementById("ui")!);
boot(canvas);

if (import.meta.env.DEV) {
  void import("./app/controller").then((c) => ((window as unknown as { __lr: unknown }).__lr = c));
}
