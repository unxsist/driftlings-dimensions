# Native apps: research (1 Oct 2026)

How to ship Driftlings: Dimensions (three.js WebGPU, a WebGL2 fallback, Vite static build) as
apps for desktop, the Steam Deck, iPad and Android tablets. Gathered from the web on 1 Oct 2026.
Anything marked *unverified* still needs testing on hardware.

## Summary

| Platform | Engine in the obvious wrapper | WebGPU | Recommended wrapper |
|---|---|---|---|
| Windows 10/11 | WebView2 (Tauri), Chromium 152 (Electron 44) | Yes. Chromium has shipped WebGPU on Windows (D3D12) since 113. WebView2 exposing it is partly verified (community reports). | Electron (or Tauri 2) |
| macOS | WKWebView (Tauri/Capacitor), Chromium (Electron) | WKWebView: yes on macOS 26. Older macOS with Safari 26: *unverified*. Electron: yes. | Electron (or Tauri 2) |
| Linux desktop | WebKitGTK (Tauri) | **No.** WebKit's `ENABLE_WEBGPU` is off for the GTK/WPE ports, and WebKitGTK 2.54 doesn't mention it. WebGL2 fallback only. | Electron |
| Linux desktop | Chromium (Electron) | On by default for Intel Gen12+ (Chrome 144) and NVIDIA on Wayland (147). **AMD still needs flags.** | Electron + flags |
| Steam Deck (AMD RDNA2, RADV) | Chromium (Electron) | Not by default (AMD). Works behind `--enable-unsafe-webgpu` and X11 flags; on the Deck itself *unverified*. | Native Linux Electron build |
| iPad (iPadOS 26+) | WKWebView (Capacitor) | Yes on iPadOS 26+ (no entitlement). Older iPadOS: WebGL2 only. | Capacitor 8 |
| Android tablets | System WebView (Chromium) | Probably, where Chrome has it: Android 12+ on Qualcomm/ARM/Intel GPUs (121), Imagination on Android 16+ (139), Samsung Xclipse not yet. No WebView-specific launch note: **test on a device.** | Capacitor 8 |

## Wrappers

- **Electron 44 (Chromium 152).** About 100 MB per platform, and the same engine everywhere.
  - You can pass GPU switches yourself, which WebView2 and WKWebView don't allow.
  - It's the only route that gets WebGPU on the Steam Deck.
  - Ship a native Linux build to Steam: WebView2 is missing from Proton prefixes, so Tauri games
    fail there. Electron under Proton is *unverified*.
- **Tauri 2 (2.12).** Tiny bundles, desktop and mobile. But it uses the system webview, so Linux and
  the Deck get WebKitGTK and no WebGPU.
  - Tauri 3 adds an official Chromium (CEF) runtime, still alpha (`tauri-runtime-cef` 3.0.0-alpha.5,
    with open Linux bugs). Worth revisiting once it's stable.
- **Capacitor 8 (8.5).** The mature route to iPad and Android.
  - It serves `webDir` from a secure local origin.
  - It has no good desktop story.

## Steam Deck

- Chromium on Linux AMD needs flags: `--enable-unsafe-webgpu --ozone-platform=x11 --ignore-gpu-blocklist`
  (the gpuweb wiki adds `--use-angle=vulkan --enable-features=Vulkan,VulkanFromANGLE`).
- In Electron these must be set before `app.ready`, or they're ignored.
- X11 through XWayland is the stable path, which fits gamescope.
- Don't enable Skia Graphite.
- Unverified on Deck hardware: keep the WebGL fallback reachable from the settings.

## Recommendation

- **Desktop and Steam Deck: Electron**, one Chromium everywhere. Use the Linux flags above on AMD.
- **iPad and Android tablets: Capacitor 8.** Recommend iPadOS 26 for WebGPU, and fall back to WebGL2
  on older iPads and on Android GPUs without WebGPU.
- **Decide at startup from what's there, not from the platform name:**
  - check `isSecureContext`, `navigator.gpu` and `requestAdapter()`;
  - listen for `device.lost`.
- **Risks:**
  - The Deck/AMD flag path is untested on hardware.
  - WebGPU in Android WebView isn't officially documented.
  - WebGPU memory and stability on iPadOS 26.x is unknown.
  - Thermals on tablets and the Deck: they need their own quality preset.

## Minimal prototypes

- **Electron:** `apps/desktop/main.js`.
  - Load the Vite `dist/` through a custom `protocol.handle("app", …)` scheme registered as
    standard and secure. `file://` breaks ES modules and Workers.
  - On Linux, append the GPU switches before `app.whenReady()`.
  - Package with electron-builder (AppImage, nsis, dmg).
- **Capacitor:** `capacitor.config.ts` with `webDir: "apps/game/dist"`, then `npx cap add ios` and
  `npx cap add android`, and `npx cap sync` after each build.

## Sources

- gpuweb implementation status: https://github.com/gpuweb/gpuweb/wiki/Implementation-Status
- What's new in WebGPU (Chrome): https://developer.chrome.com/docs/web-platform/webgpu/news ·
  [144](https://developer.chrome.com/blog/new-in-webgpu-144) ·
  [147–148](https://developer.chrome.com/blog/new-in-webgpu-147-148) ·
  [121, Android](https://developer.chrome.com/blog/new-in-webgpu-121)
- Intent to ship WebGPU on Android: https://groups.google.com/a/chromium.org/g/blink-dev/c/YFWuDlCKTP4
- MDN compat data for `GPU`: https://github.com/mdn/browser-compat-data/blob/main/api/GPU.json
- WebKit features in Safari 26.0: https://webkit.org/blog/17333/webkit-features-in-safari-26-0/
- WebGPU in WKWebView (Apple forums): https://developer.apple.com/forums/thread/770862
- iOS WebGPU crash (fixed): https://bugs.webkit.org/show_bug.cgi?id=302711
- WebKit feature defaults: https://github.com/WebKit/WebKit/blob/main/Source/cmake/WebKitFeatures.cmake
- WebKitGTK 2.54: https://webkitgtk.org/2026/09/16/webkitgtk-2.54-highlights.html
- Tauri webview versions: https://v2.tauri.app/reference/webview-versions/ ·
  Linux graphics: https://v2.tauri.app/develop/debug/linux-graphics/
- tauri-runtime-cef: https://github.com/tauri-apps/tauri/releases/tag/tauri-runtime-cef-v3.0.0-alpha.5
- Electron releases: https://releases.electronjs.org/
- Electron WebGPU on Linux AMD: https://gist.github.com/arximus88/f8d93ae1568a5c49e4206250f323b178
- Capacitor WebGPU request: https://github.com/ionic-team/capacitor/issues/8044
- WebView2 under Proton: https://steamcommunity.com/app/3451970/discussions/0/669472405704577652/
- Electron in the Steam Linux Runtime: https://github.com/ValveSoftware/steam-runtime/issues/579
- Gamepad in WKWebView needs first responder: https://github.com/apache/cordova-ios/issues/1397
