<p align="center">
  <img src="entry/src/main/resources/phone-xxxldpi/media/icon.png" width="96" height="96" alt="KanColleObserver">
</p>

<h1 align="center">KanColleObserver</h1>

<p align="center">
  Play Kantai Collection on HarmonyOS with fleet status, route planning, and sortie logs alongside the game.
</p>

<p align="center">
  <a href="docs/releasenote/RELEASE_NOTES-1.2.0.md#english"><img src="https://img.shields.io/badge/version-v1.2.0-087e8b" alt="v1.2.0"></a>
  <img src="https://img.shields.io/badge/HarmonyOS-6.1%20%7C%20API%2023-2463eb" alt="HarmonyOS 6.1 / API 23">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-458443" alt="MIT"></a>
</p>

<p align="center">
  <b>English</b> · <a href="README.zh-CN.md">简体中文</a>
  · <a href="https://github.com/CsCesium/KantaiHomo/releases">Downloads</a>
  · <a href="CHANGELOG.md">Changelog</a>
  · <a href="#build-from-source">Build</a>
  · <a href="https://github.com/CsCesium/KantaiHomo/issues">Issues</a>
</p>

**KanColleObserver (KCO)** is an unofficial KanColle browser for phones, tablets, and 2-in-1 devices. It runs the DMM game in ArkWeb, displays fleet, battle, and quest information in native panels, and keeps sortie records on your device.

> **[What’s new in v1.2.0](docs/releasenote/RELEASE_NOTES-1.2.0.md#english)** · Update 14 game datasets independently, view your item inventory, and navigate collapsible settings.

## Quick start

1. Get a HAP from [GitHub Releases](https://github.com/CsCesium/KantaiHomo/releases) or [build from source](#build-from-source). The v1.2.0 release package requires HarmonyOS 6.1 (API 23) or later. If the HAP is unsigned, sign it before installation.
2. Open the app, sign in to DMM, and [start the game](https://play.games.dmm.com/game/kancolle). Fleet and resource panels populate when you reach port.
3. Open **航线预测** (Route prediction) beside the sortie log in the toolbar menu. Pick a map and tap a node. After returning to port, open **资源日志 → 出击明细** to review the sortie’s balance.

## Features

| At a glance | What you can do |
| --- | --- |
| Sortie planning | Check air power, line of sight, transport points, anti-air cut-ins, and land bases. Model Fleet 1 sailing alone on 37 regular maps and inspect branch probabilities and enemy fleets. |
| Fleet export | Open multiple fleets and optional land bases in [noro6](https://noro6.github.io/kc-web/) or [Jervis](https://jervis.vercel.app/). Copy a link or DeckBuilder v4 JSON. |
| Battles | Preview normal and combined fleet battles, day and night phases, air raids, and damage control. Check critical damage warnings, main and escort MVPs, aircraft losses, and drops. |
| Sortie history | Filter records by date and map. Track repairs and fleet or land-base resupply after each sortie, and chart eight resources over time. |
| Port | Expand equipment by model to see improvement levels and holders. Check expedition requirements, quest formations, and spare equipment for arsenal quests. Adjust quest counters locally. |
| Reminders | Track expeditions, repairs, practice resets, monthly ranking deadlines, and EO medals. Set timers for Akashi repairs and Nozaki food supply. |
| Layout and input | Rotate, zoom, use floating panels, or enable touch hover and two-finger scrolling. Swap the game and dashboard on unfolded tri-fold phones and large landscape tablets. |

<details>
<summary><strong>Settings and data notes</strong></summary>

- **Game data.** Release builds check Stable at startup by default. In Settings, you can disable automatic updates, check versions, roll back, or restore 14 datasets, including quests, expeditions, equipment, and routes. Reopen the relevant page or restart the app as indicated. Verified cached data and bundled tables work offline.
- **Sidebar portraits.** Startup checks include a portrait index. When automatic updates are enabled, the sidebar downloads visible portraits on demand and stores each distinct image once. With updates off, it uses cached portraits or shows ship names.
- **Navigation.** F5, Ctrl+R, and mouse back and forward buttons are blocked by default. Use the toolbar to refresh or disable shortcut blocking under Settings → Interface. Reopen the game to apply some web settings.
- **Sign-in and cache.** Configure DMM autofill, saved sessions, the home page, and the user agent. Temporary connection failures at game entry trigger retries after 2, 5, and 10 seconds. You can stop retries and manage image and optional audio caches.
- **Local records.** Local counters are stored per account. `≈` marks an estimate. 🆗 indicates that a local fleet or equipment check passed. The game determines completion. Sortie balances require inventory snapshots at departure and return.
- **Calendar.** Grant calendar read/write access and register reminders in Settings. Events remain after exit. System settings control alerts and vibration. Practice reminders cover the rest of the current day in Beijing time. Open the app again the next day to renew them. Monthly reminders cover the next 11 cycles.
- **Harbor timers.** Akashi’s repair timer runs for 20 minutes. Nozaki’s supply reminders are available at 15, 30, and 45 minutes. Estimates use the observed fleet. Return to port to check recovery.
- **Custom artwork.** Import PNG, JPG, or WebP files by ship form, resource type, and damage state. Enable overrides and refresh the game. Clearing the regular cache preserves your custom files.

</details>

## Build from source

Open the repository root in DevEco Studio with an SDK that supports API 23. Copy [the example](build-profile.example.json5) to a local `build-profile.json5`. It builds an unsigned HAP with target and compatible SDK versions set to `6.1.0(23)`. Configure signing in the IDE for device installation. Keep signing files and passwords local.

Add DevEco Studio’s `ohpm` and `hvigorw` to PATH and run these commands from the repository root.

```powershell
ohpm install --all
$env:BUILD_MODE = 'release'
hvigorw --mode module -p product=default -p module=entry@default -p buildMode=release assembleHap
```

The HAP is written to `entry/build/default/outputs/default/` with bundle ID `io.github.cesium.kchomo`. For a debug build, set both `BUILD_MODE` and `buildMode` to `debug`.

The [route air simulator](docs/air-simulation/tasks.md) runs on the selected route and compares the current fleet with a virtual loadout. Run `node scripts/test-air-simulation.cjs` with TypeScript available to check the simulation.

## Data sources and acknowledgements

- **Quests.** The 425 definitions come from [poi](https://github.com/poooi/poi)’s `assets/data/fcd/questgoal.json`, snapshot `2026/09/15/02`. Counting and progress reconciliation also draw on poi. The app includes the [MIT license and copyright notice](entry/src/main/resources/rawfile/data/quest_goals.LICENSE.txt). Nationality mappings reference [ElectronicObserver’s ship classes](https://github.com/ElectronicObserverEN/ElectronicObserver/blob/master/ElectronicObserver.Core/Types/ShipClass.cs). Users contributed formation requirements.
- **Routes.** [Map and enemy fleet data](entry/src/main/resources/rawfile/data/routes.json) come from [KCNav / TsunDB](https://tsunkit.net/). Route probabilities assume continuous advancement. Actual paths can vary.
- **Equipment.** Bundled improvement data comes from [akashi-list.me](https://akashi-list.me/). The updater also supports the [ElectronicObserverEN/Data](https://github.com/ElectronicObserverEN/Data) improvement table.
- **Icons.** The battle panel uses Microsoft's Windows 8.0 Airplane artwork from EmojiAll. See the [source notice](entry/src/main/resources/rawfile/icons/airplane_windows8.NOTICE.txt).

## License

The code is available under the [MIT License](LICENSE). Third-party data, names, and artwork belong to their respective owners. This project has no affiliation with DMM, C2, or KADOKAWA.
