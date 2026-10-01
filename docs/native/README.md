# Driftlings as native apps

Gate D asked how the game becomes an app for desktop, the Steam Deck, iPad and Android tablets.
The research behind this is in [research.md](research.md) (sources, dates, what's unverified).

## Recommendation

| Target | Wrapper | Why |
|---|---|---|
| macOS, Windows, Linux | **Electron** | One Chromium everywhere, so WebGPU behaves as it does in Chrome. We pick the GPU flags ourselves. |
| Steam Deck | **Electron, native Linux build** | Tauri on Linux uses WebKitGTK, which has no WebGPU (WebGL only). Chromium on the Deck's AMD GPU needs `--enable-unsafe-webgpu` and the X11 flags, set in `main.mjs`. |
| iPad | **Capacitor** | WKWebView has WebGPU from iPadOS 26. Older iPads fall back to WebGL2, and auto quality starts them on `low`. |
| Android tablets | **Capacitor** | System WebView follows Chrome (WebGPU on Android 12+ with most GPUs). Others get WebGL2. Needs testing on a real device. |

The game needs no changes for any of this: it already falls back to WebGL by itself, picks its
quality from the frame rate it really gets (`gfx/autoQuality.ts`), and has touch controls. Gamepad
support (for the Deck) is the next piece of input work.

## The desktop prototype (`apps/native`)

`apps/native/main.mjs` is a minimal Electron shell:

- It serves `apps/game/dist` on a secure custom scheme, `app://game/`. That keeps ES modules,
  workers and WebGPU working, which `file://` doesn't.
- Extensionless pages map to `.html`, as on Cloudflare.
- On Linux it sets the WebGPU flags.

```bash
pnpm install                                  # downloads Electron (allowed in pnpm-workspace.yaml)
pnpm --filter @driftlings/native start        # builds the game, then opens it
cd apps/native && npx electron .              # opens the last build
PAGE="play.html?level=1" FULLSCREEN=1 npx electron .
SMOKE=1 SHOT=/tmp/shot.png WAIT=30000 npx electron .   # report the backend, screenshot, quit
```

Tested on this Mac (Electron 44.5.1, Chromium 152): `backend webgpu`, secure context, the menu,
galaxy and levels all run (screenshot: [electron-macos.png](electron-macos.png)). The first launch
spends a few seconds compiling shaders; later launches reuse Chromium's shader cache.

## Next steps (when we go for it)

1. Desktop: electron-builder targets (dmg, nsis, AppImage), an app icon, saves in the app's own
   storage (localStorage already persists per app), and a quit item in the pause menu.
2. Steam Deck:
   - try the AppImage on the Deck in desktop mode, then through Steam;
   - check that `backend` says `webgpu`;
   - set a Deck preset (720p/800p, 60 fps cap);
   - gamepad input (the next input gate).
3. iPad and Android:
   - `npx cap init` with `webDir: "apps/game/dist"`, then `npx cap add ios` and `android`;
   - test WebGPU, memory and thermals on real devices;
   - hide the editor and keyboard hints.
4. Check at startup what the device can do (`navigator.gpu`, `requestAdapter()`, `device.lost`),
   never from the platform's name.
