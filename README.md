<p align="center">
  <img src="entry/src/main/resources/phone-xxxldpi/media/icon.png" width="96" height="96" alt="KanColleObserver">
</p>

<h1 align="center">KanColleObserver</h1>

<p align="center">
  Play Kantai Collection on HarmonyOS with fleet status, route planning, and sortie logs alongside the game.
</p>

<p align="center">
  <a href="docs/releasenote/RELEASE_NOTES-1.1.5.md#english"><img src="https://img.shields.io/badge/version-v1.1.5-087e8b" alt="v1.1.5"></a>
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

> **[What’s new in v1.1.5](docs/releasenote/RELEASE_NOTES-1.1.5.md#english)** · Plan routes, review resource costs, and export fleets from the toolbar. Battle previews now show recovered HP after damage control activates.

## Quick start

1. Get a HAP from [GitHub Releases](https://github.com/CsCesium/KantaiHomo/releases) or [build from source](#build-from-source). The v1.1.5 release package requires HarmonyOS 6.1 (API 23) or later. If the HAP is unsigned, sign it before installation.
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

- **Anti-air cut-ins** Fleet panels and individual ship details share [ship eligibility lists](entry/src/main/resources/rawfile/data/aaci_ships.json) and [parameters for 49 types](entry/src/main/resources/rawfile/data/aaci_parameters.json). The parameters include fixed shootdowns, multiplier, base activation rate, priority and description. Check versions, roll back or restore each table separately in Settings. Changes take effect after a full restart. Verified cached data and the bundled tables work offline.
- **Special attacks** Both fleet panels use the same [flagship and partner lists](entry/src/main/resources/rawfile/data/special_attacks.json) for ten attack types. Check the version, roll back or restore in Settings. Both lists switch together after a full restart. Verified cached data and the bundled lists work offline.
- **Line of sight** Node scores, route predictions and branch guides share [coefficients and thresholds for 12 permanent map nodes](entry/src/main/resources/rawfile/data/los_branches.json). Settings lets you roll back or restore this table independently of the map data. Changes take effect after a full restart. Verified cached data and the bundled table work offline.
- **Transport points (TP)** Both fleet panels use the same [table of ship types, equipment and ship bonuses](entry/src/main/resources/rawfile/data/transport_points.json). Equipment IDs are used when the game omits the category or reports zero. You can roll back or restore the table in Settings. Changes take effect after a full restart.
- **Battle scenarios** Double-tap a ship name to see attack estimates. The [night battle and anti-submarine table](entry/src/main/resources/rawfile/data/damage_scenarios.json) supports independent updates, rollback and restore after a full restart. Day attacks, torpedoes and anti-air cut-ins remain available if this table cannot load.
- **Route configuration** [Routing equipment, node labels and icons](entry/src/main/resources/rawfile/data/route_config.json) update together after a full restart. You can roll them back separately from the atlas, line of sight and transport points. If the table fails to load, you can still browse maps and enemies and tap Refresh to retry.
- **Opening anti-submarine attacks** Both fleet panels share the [opening ASW lists](entry/src/main/resources/rawfile/data/opening_asw.json). Settings shows the current source and any pending version. Fully quit and restart the app to apply updates, rollbacks or restores. Verified local data and the bundled lists work offline.
- **Equipment filters** Check the display group version and source in Settings. Reopen the equipment or improvement page after an update, rollback, or restore. Offline, the app uses verified cached data or the [bundled table](entry/src/main/resources/rawfile/data/equipment_groups.json). New groups without a local icon use text labels. Equipment classification rules are managed separately.
- **Navigation.** F5, Ctrl+R, and mouse back and forward buttons are blocked by default. Use the toolbar to refresh or disable shortcut blocking under Settings → Interface. Reopen the game to apply some web settings.
- **Sign-in and cache.** Configure DMM autofill, saved sessions, the home page, and the user agent. Temporary connection failures at game entry trigger retries after 2, 5, and 10 seconds. You can stop retries and manage image and optional audio caches.
- **Local records.** Local counters are stored per account. `≈` marks an estimate. 🆗 indicates that a local fleet or equipment check passed. The game determines completion. Sortie balances require inventory snapshots at departure and return.
- **Calendar.** Grant calendar read/write access and register reminders in Settings. Events remain after exit. System settings control alerts and vibration. Practice reminders cover the rest of the current day in Beijing time. Open the app again the next day to renew them. Monthly reminders cover the next 11 cycles.
- **Harbor timers.** Akashi’s repair timer runs for 20 minutes. Nozaki’s supply reminders are available at 15, 30, and 45 minutes. Estimates use the observed fleet. Return to port to check recovery.
- **[Custom artwork](entry/src/main/ets/features/shipMods/README.md).** Import PNG, JPG, or WebP files by ship form, resource type, and damage state. Enable overrides and refresh the game. Clearing the regular cache preserves your custom files.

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

[GitHub Actions](.github/workflows/release_hap.yml) tests and builds unsigned HAPs. Manual runs only upload artifacts. A new `vX.Y.Z` tag on a commit on `main` publishes a GitHub Release after all checks pass. See the [release guide (中文)](.github/CI.md).

<details>
<summary><strong>Compare the default lite build with a local full build</strong></summary>

Regular builds and tests need no private checkout. For a local comparison, use Node.js 22 and PowerShell 7.2 or later on Windows. Run `pwsh -File scripts/ci/build-avatar-lite.ps1` after SDK and dependency setup. The script reads the sibling `KantaiHomo-Resources` checkout or the path supplied with `-ResourceRepo`. It verifies the image hashes and reconstructs numeric IDs only in the temporary full build. Both HAPs and a `comparison.json` size and SHA-256 report are saved under `.ci/artifacts/avatar-test-*/`. Keep the full build private.

**Both packages share the regular app's bundle ID.** The application repository no longer contains portrait files. The public Beta channel currently serves no portrait index or images, so the sidebar displays ship names. With a valid signed index, the app can download portraits on demand and reuse verified cached images while automatic updates are off.

For device testing, add `-DeviceTests` to produce two signed debug builds and their matching `ohosTest` modules. Check each pair against `comparison.json` and verify the installed app's signer before upgrading in place. The lite test module uses a transparent PNG as a simulated response. Native tests use an isolated temporary directory to cover shared requests, decoding, offline reuse and cleanup.

With a local copy of the resources repository, run `node scripts/ci/review-avatar-sources.mjs <resources-path>` to inventory image hashes, ship IDs and the earliest matching imports in local Git history. The review files under `.ci/artifacts/avatar-review-*/` leave authorship and distribution rights unconfirmed.

</details>

<details>
<summary><strong>Tests and code navigation</strong></summary>

Run all [regression tests](scripts/) from the repository root with Node.js 22. After installing dependencies, run a single file with a command such as `node scripts/test-route-prediction.cjs`.

```powershell
npm ci --ignore-scripts
npm test
```

- [Pages and panels](entry/src/main/ets/app/pages/) · [ArkWeb host](entry/src/main/ets/infra/web/) · [Local storage](entry/src/main/ets/infra/storage/)
- [Battle prediction](docs/battleprediction.md) · [Data pipeline](docs/memory-state-pipeline.md) · [Routing rules](entry/src/main/ets/features/routePrediction/)
- [Quest tracking](entry/src/main/ets/features/quests/README.md) · [Reminders](entry/src/main/ets/features/alerts/README.md) · [Release notes archive](docs/releasenote/)

</details>

## Data sources and acknowledgements

- **Quests.** The 425 definitions come from [poi](https://github.com/poooi/poi)’s `assets/data/fcd/questgoal.json`, snapshot `2026/09/15/02`. Counting and progress reconciliation also draw on poi. The app includes the [MIT license and copyright notice](entry/src/main/resources/rawfile/data/quest_goals.LICENSE.txt). Nationality mappings reference [ElectronicObserver’s ship classes](https://github.com/ElectronicObserverEN/ElectronicObserver/blob/master/ElectronicObserver.Core/Types/ShipClass.cs). Users contributed formation requirements.
- **Routes.** [Map and enemy fleet data](scripts/update-route-data.mjs) come from [KCNav / TsunDB](https://tsunkit.net/). Route probabilities assume continuous advancement. Actual paths can vary.
- **Equipment.** Bundled improvement data comes from [akashi-list.me](https://akashi-list.me/). The updater also supports the [ElectronicObserverEN/Data](https://github.com/ElectronicObserverEN/Data) improvement table.
- **Icons.** The battle panel uses Microsoft's Windows 8.0 Airplane artwork from EmojiAll. See the [source notice](entry/src/main/resources/rawfile/icons/airplane_windows8.NOTICE.txt).

## License

The code is available under the [MIT License](LICENSE). Third-party data, names, and artwork belong to their respective owners. This project has no affiliation with DMM, C2, or KADOKAWA.
