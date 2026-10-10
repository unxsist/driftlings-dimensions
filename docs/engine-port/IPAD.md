# The iPad build

Godot exports C# games to iOS only from macOS, so the iPad build is made on a Mac with
`scripts/port/ios.sh`. It builds the game, bakes the islands, exports a signed development `.ipa`
through Xcode and, with `--install`, puts it on an iPad.

## Once, on the Mac
1. **Xcode** from the App Store. Open it once (it installs its components), then
   `sudo xcode-select -s /Applications/Xcode.app`.
2. **Your Apple ID in Xcode:** Xcode › Settings › Accounts › +. A free account gives a
   "Personal Team" (builds run 7 days, then install again); a paid developer account's team gives
   builds that last a year. The team id is the 10 characters shown next to the team.
3. **The .NET 10 SDK:** https://dotnet.microsoft.com/download/dotnet/10.0 (`dotnet --list-sdks`
   shows a 10.x).
4. **Godot 4.7.2 .NET** (`Godot_v4.7.2-stable_mono_macos.universal.zip`) into
   `/Applications/Godot_mono.app` (or set `GODOT=/path/to/Godot`). Open it once, then Editor ›
   Manage Export Templates › Download, for 4.7.2.stable.mono (it has `ios.zip`).
5. **The repo:** `git clone`, `git checkout godot-slice`, then `pnpm install` isn't needed for
   this (the game reads the level files directly).

## Once, on the iPad
1. Connect it to the Mac with a cable, unlock it and tap **Trust**.
2. Settings › Privacy & Security › **Developer Mode** on (it restarts).

## Each build
```bash
scripts/port/ios.sh <team id> --install
```
- Without `--install` it leaves `build/ios/Driftlings.ipa` (install it with Xcode's Devices
  window, or `xcrun devicectl device install app --device <id> build/ios/Driftlings.ipa`).
- `--device <name or id>` picks an iPad when more than one is connected (`xcrun devicectl list devices`).
- The first time an app from your team is installed: on the iPad, Settings › General › VPN &
  Device Management › your developer certificate › Trust.
- If no `.ipa` comes out, the Xcode project is in `build/ios/`: open it and look at Signing &
  Capabilities (the team, and a bundle id that's free for your team: change
  `application/bundle_identifier` in `godot/export_presets.cfg` if `io.github.unxsist.driftlings`
  is taken).

## What's set for the iPad
- iPad only (`application/targeted_device_family=1`), iPadOS 16 or later, arm64.
- It turns freely, upright or on its side; the interface lays out in points (`FitUi` in
  `godot/src/Lifetime.cs`) and rearranges for an upright screen.
- The home indicator hides, and ProMotion iPads run at up to 120 Hz.
- A touch screen starts on the medium graphics preset (Settings › Graphics changes it); the
  quality ladder steps down if it can't hold its frame rate.
- Saves (settings, progress, drafts, the community token) live in the app's own storage, visible
  in the Files app.
- Built ahead of time and trimmed: everything saved goes through generated JSON code, and the
  game's own assembly is kept whole (`TrimmerRootAssembly` in `godot/Driftlings.csproj`).

## First run on a Mac (Xcode 27, an iPad Air M4)
It works. What it took:
- No admin rights needed: Godot can live in `~/Applications` (`GODOT=~/Applications/Godot_mono.app/Contents/MacOS/Godot`),
  the .NET SDK in `~/.dotnet` (Microsoft's `dotnet-install.sh`; put it on `PATH`), and
  `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` stands in for `sudo xcode-select`.
- The ahead-of-time compiler warns about GodotSharp's own reflection; those warnings don't fail
  the build (`IlcTreatWarningsAsErrors` in `godot/Driftlings.csproj`), and ReadyToRun is off for iOS.
- Godot still makes an `.ipa` when the C# fails to build: the script checks the game's framework
  is in it, and keeps Godot's output in `build/ios/export.log`.
- A free team's profile only lists devices Xcode has seen: the first install on a new iPad fails
  ("This provisioning profile cannot be installed on this device"), and the script then builds
  for that iPad, which registers it, and installs that build.
