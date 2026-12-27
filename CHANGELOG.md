# Changelog

English | [简体中文](CHANGELOG.zh-CN.md)

## 1.2.0 - 2026-12-27

Compared with `v1.1.5`. See the [release notes](docs/releasenote/RELEASE_NOTES-1.2.0.md#english).

Open **Settings → 游戏资料更新** to see versions and sources for 14 datasets. Release builds check the Stable channel at startup by default and verify signatures and file hashes. You can disable automatic checks, check manually, or roll back and restore individual datasets. Verified local copies and bundled data work offline.

- Updates cover quests, expeditions, equipment improvements and classification, routes, and combat rules. Reopen the relevant panel or restart the app when prompted.
- Open **资源日志 → 持有道具** to view your current account’s item inventory.
- Settings sections now collapse. With automatic updates enabled, the sidebar downloads portraits on demand and reuses cached images offline. Ship names appear when portraits are unavailable.

## 1.1.5 - 2026-12-23

Compared with `v1.1.4`. See the [release notes](docs/releasenote/RELEASE_NOTES-1.1.5.md#english).

### Added

- **Route prediction** covers 37 regular maps. It uses Fleet 1's ship types,
  speed, equipment, and line of sight. Select a map stage or a route at a
  choice node. Tap a node to inspect branching rules, cumulative probabilities,
  and enemy fleets and formations recorded by KCNav / TsunDB. Icons distinguish node types.
- **Resource logs** show starting and returning stock, later expenses, and net
  changes by sortie. Filter by date range and map. Repair costs and fleet or
  land-base resupply after returning to port count toward the relevant sortie.
  Shipboard fuel and ammunition deficits appear separately to avoid double counting.
  Charts show balances and changes between samples for eight resources.
- **Fleet export** supports multiple fleets and optional land bases from one area.
  Copy DeckBuilder v4 JSON or a link, or open noro6 or Jervis directly. Exports
  preserve fleet numbers, seven-ship formations, expansion slots, improvement
  stars, and proficiency. Native Jervis links also carry combined fleet type,
  modernization bonuses, and current aircraft counts.
- **Quest counters** can be adjusted locally with the plus and minus buttons
  or by entering a number. Arsenal quests check recognized equipment requirements
  against unlocked, unequipped items. Each item counts only once.
- **Web shortcut blocking** is on by default. It covers F5, Ctrl+R, mouse back
  and forward buttons, and common navigation and zoom shortcuts. Turn it off
  under Settings → Interface. The toolbar refresh button remains available.

### Changed

- Equipment rows show total, equipped, and spare counts by model. Expand a row
  to see counts by improvement level and the ships or bases using each item.
  The list no longer displays equipment instance IDs.
- Completed quests add a cyan glow around the quest button while preserving its
  size and inactive text brightness. On tri-fold displays, the vertical toolbar
  sits below the game on the left and the completion count is left-aligned.

### Fixed

- Battle preview and results now show a ship's recovered HP after damage control
  activates. A repair team restores 20% of maximum HP, rounded down. A goddess
  restores full HP. Multiple hits in one attack or torpedo salvo resolve together.
- Damage control uses the expansion slot first, then regular slots in order.
  Night battles, later nodes, and advance warnings account for gear already
  consumed on the same sortie. New battle replays show when HP was restored.
  Older records remain unchanged.

### Scope

- Route estimates use community rules and assume the fleet keeps advancing.
  For combined fleets, the preview models Fleet 1 sailing alone. Branches with
  undetermined probabilities are marked as unknown.
- Per-sortie balances require inventory snapshots at departure and on return.
  Older sorties without these snapshots cannot be reconstructed.

## 1.1.4 - 2026-12-18

Compared with `v1.1.3`. See the [release notes](docs/releasenote/RELEASE_NOTES-1.1.4.md#english).

### Fixed

- Support both `osapi.games.dmm.com` and `osapi.dmm.com`. When DMM loads
  the game and news in separate frames, the app opens the game as the main page
  and listens for API responses there. This fixes a black screen and stale
  fleet, resource, and equipment data after entering port.
- Preserve navigation parameters and the full-reload marker across redirects.
  Navigation logs omit signed URLs.
- Keep known inventory counts when a response omits the item list. The app
  also refreshes counts from the separate inventory endpoint.
- Updated ranking score decoding and retained support for legacy plain-text scores.

### Added

- Game entry errors show the host and error code. Temporary network failures and
  selected HTTP errors trigger up to three retries, with delays of 2, 5, and 10
  seconds. You can stop retries or reload manually. Certificate errors require
  manual action. Failed asset and API requests leave the game running.
- Battle results, sortie logs, and battle details show both ship and item drops.
  The drop filter also matches item names. Once inventory syncs, parentheses
  show the current count. Sortie drops update the count and practice battles do not.

### Calculation changes

- Air power uses separate aircraft eligibility rules for fleets and land bases.
  Fixed fractional proficiency bonuses, land-based reconnaissance defense
  multipliers, and air states at exactly one third and two thirds of enemy air power.
- Corrected line-of-sight equipment categories, improvement bonuses, and selected
  map branch coefficients. Striking forces use a six-slot baseline. Combined
  fleets score the main and escort fleets separately before adding the results.
- Transport points exclude heavily damaged and evacuated ships. Corrected
  ship and equipment contributions and removed duplicate built-in landing craft
  bonuses. Combined fleets round A-rank transport points once after summing both fleets.

## 1.1.3 - 2026-10-15

Compared with `v1.1.2`. See the [release notes](docs/releasenote/RELEASE_NOTES-1.1.3.md#english).

### Added

- Local custom ship artwork management, accessible from Launcher and Settings:
  search by name, catalog number, or master ID; import PNG/JPG/WebP for individual
  ship forms, resource types, and normal/damaged states; preview, replace, and delete overrides.
  The feature is disabled by default and falls back to normal resources when overrides are unavailable.
- Calendar Kit reminders in a dedicated local calendar, with explicit calendar
  authorization, registration status, optional important-event mode (off by default),
  and a 15-360 minute event duration (30 minutes by default).
- Akashi repair and Nozaki food-supply timers, with per-account persistence,
  eligibility checks, status notifications, and once-per-stage Toasts. Select
  repair at 20 minutes or food supply at 15/30/45 minutes; defaults are 20 and 15/30.
- Modernization result Toasts with individual stat gains and remaining improvement
  capacity, plus an independent settings toggle.
- Main/escort MVP names and highlighting in battle results, heavily damaged ship
  name highlighting, and in-port resupply indicators.
- Completed/all-local-goals-satisfied quest counts in panel tabs and the tri-fold
  dashboard, including a shortcut to the quest view. Game confirmation remains authoritative.

### Changed

- New expedition, time-point, and harbor reminders use Calendar Kit; existing
  agent reminders retain their original lifecycle without duplicate registration.
  Events alert at their scheduled start with no extra calendar lead time.
- Practice reminders register only remaining occurrences on the current Beijing
  calendar day, replacing daily recurrence; the next day requires running the app.
  Monthly reminders now cover 11 future cycles. Calendar sounds and vibration
  follow system settings.
- Harbor reminder selections update only the relevant events without restarting
  the timer. The ongoing notification prioritizes harbor timing in its title and
  retains three expedition rows for fleets 2-4.
- Aircraft counts now show stage-2 attacking aircraft after/before combat with
  green/red aircraft icons. Two aerial rounds use the first stage-2 entry count
  and the last stage-2 remaining count; missing stage-2 data is not replaced by stage 1.
- Expanded AACI types 15/27/53 and shared ship conditions, including Hiryu Kai San
  and Kitakami Kai San; corrected Atlanta, Akizuki, Tenryu, and UIT/I-504 detection.
- Updated opening-ASW capability tags for additional ships/forms and corrected
  sonar, aircraft, and depleted-slot checks for affected ships.

### Fixed

- API delivery now retries in order, acknowledges accepted packets, and suppresses
  duplicates. Queue saturation defers delivery instead of dropping older updates;
  foreground/network recovery resumes pending delivery.
- Failed responses no longer clear valid fleet/battle state. Heavy parsing falls
  back after a worker timeout, and calendar operations no longer block game-state ingestion.
- Quest 50%/80% progress calibration no longer rounds small incomplete goals up
  to completion; uncertain counts retain their estimate indicator.
- Corrected calendar query compatibility, legacy recurring-practice cleanup,
  reminder deduplication, and premature expedition/harbor calendar alerts.

## 1.1.2 - 2026-09-17

Compared with `v1.1.1`.

### Added

- Three-pane mode for fully unfolded tri-fold devices and sufficiently large
  fullscreen landscape tablets, with a 2:1 game/information layout, swappable
  sides, and independent game scaling. Fully unfolded portrait tri-fold layouts
  share the new scale preference.
- A single-column battle preview and an expedition/quest/repair dashboard in the
  information pane. Double-tapping cycles dashboard views and preserves the selection;
  expeditions show countdowns and return times, and the quest view includes unclaimed completions.
- First-fleet quest formation checks and local per-goal counters using 425 bundled
  poi quest definitions. Counters cover sortie/battle, practice, expedition,
  supply, repair, arsenal, modernization, and node-arrival events, with per-account
  persistence and recurring resets. Estimated progress is marked with `≈`.
- Scrollable quest details with separate goal counts, period labels, and green
  highlighting for satisfied goals; formation indicators are limited to formation checks.
- Expedition background reminder settings, registration status, and retry controls,
  backed by system calendar reminders that remain registered after app exit.
- Independent, default-off practice refresh, monthly ranking settlement, and EO
  medal reminders. Notification times in Beijing time (UTC+8) are daily 01:45/13:45,
  month-end 20:30, and month-end 20:00, respectively. Monthly reminders are registered
  for a rolling 12-month window; this channel does not trigger app Toasts or vibration.
- Release checksum generator `dist/generate-checksum.sh` and additional ship avatars.

### Changed

- Quest state synchronization supports modern full-tab responses and legacy
  pagination, reconciles accepted counts including unclaimed completions, and
  preserves counters when quests are stopped or canceled on another device.
- Quest titles and descriptions convert HTML `<br>` tags to native line breaks.
- Expedition notifications refresh after permission grants, foreground transitions,
  and manual retries; reminder registration and notification updates are serialized.
- Removed unused battle, persistence, and infrastructure code, and added focused
  regression scripts for quest tracking, reminders, and tri-fold layouts.

### Fixed

- Fixed duplicate expedition notifications, stale reminders after schedule changes,
  and cancellation races around return time; failed registrations can retry.
- Mute preferences now survive restarts, rapid toggles retain the last choice,
  and restoring an unmuted preference preserves an existing nonzero system volume.
- DMM purchase/cashier resources under `dmmapis.com` bypass generic tracking filters;
  first-party domain matching now rejects lookalike hostname suffixes.

## 1.1.1 - 2026-08-04

Compared with `v1.1.0`.

### Added

- Detection of a seven-ship third fleet as a striking force. Bottom and floating
  panels select it automatically and no longer report it as an idle expedition fleet.
- Type 47 C3H AACI detection for Shiratsuyu Kai Ni, Shigure Kai Ni/Kai San,
  Murasame Kai Ni, and Harusame Kai Ni, including the C-model Kai San H,
  upgraded 25 mm AA gun, and air-radar equipment combinations.
- Map-node recognition for no-event, aerial reconnaissance, escort success,
  transport, air raid, long-range air raid, radar fire, anchorage repair, and
  both legacy and current route-selection formats.
- Carrier night air-attack power and night carrier cut-in loadout detection in
  ship battle scenarios, including night fighters, attackers, dive bombers,
  and supported special night aircraft.

### Changed

- Combined-fleet battle parsing now follows `api_active_deck` for main/escort
  indices, supports legacy and current night packets, opening-night and
  night-to-day battles, and predicts the active enemy night fleet.
- Fleet and LBAS fighter-power calculations now use corrected improvement
  coefficients, proficiency ranges, air-state boundaries, reconnaissance
  multipliers, and land-attacker/heavy-bomber rules. Hidden proficiency
  uncertainty is displayed as a power range.
- Land-base air-raid previews now match bases to the active map area and show
  resource/base damage kind, base HP loss, and total surviving aircraft.
- Event-map gauges update immediately after selecting difficulty and preserve
  current multi-gauge number/type data while ignoring unselected placeholders.
- Quest parsing now ignores empty server placeholders and updates accepted or
  stopped quests immediately. The All tab synchronizes disappeared quests,
  while the panel shows only currently active quests.
- The combined-fleet sidebar is available in port and switches between the main
  and escort fleets by clicking its heading or double-tapping the sidebar.

### Fixed

- Fixed combined-fleet escort attackers/targets, initial HP, cumulative damage,
  battle-record snapshots, and stale simulator state after refreshing into a
  night battle.
- Fixed air-state normalization and S1/S2 surviving-aircraft totals; land-base
  air raids now record base damage and no-damage outcomes correctly.
- Ship scenarios now apply current chuuha/taiha state to day, torpedo, ASW, and
  night power, with correct midget-submarine opening torpedoes, armored-carrier
  behavior, and empty aircraft-slot handling.
- LoS and Formula 33 calculations now exclude escaped ships.

## 1.1.0 - 2026-06-21

Compared with `v1.0.2`.

### Added

- Sortie log information page, accessible from the game control buttons, with
  recent battle records and filters for time, map, cell, rank, and drop ship.
- Battle detail replay backed by persisted `BattleSegment` data, including phase
  summaries, per-hit attacker/target, damage, critical state, HP bars, aerial
  combat details, and land-based air waves.
- Storage migration `014_add_battle_segment` to persist `segmentJson` for new
  battle records. Older records remain readable with summary-only details.
- AACI tab in the ship battle scenario panel, showing detected anti-air cut-ins
  with priority, multiplier, percent shootdown, and fixed shootdown values.
- Quest reward-claim parsing through the new `QUEST_CLAIMED` event so claimed
  quests are removed from local state and storage.

### Changed

- Battle normalization now preserves shelling special attack codes from
  `api_sp_list` and handles zero-based shelling/torpedo indices, including
  torpedo list-item formats.
- Battle result records now use merged battle-segment HP for enemy fleets at
  result time, improving post-battle enemy HP display.
- Ship and equipment information pages now render rows in batches to reduce
  initial page construction cost for large inventories.
- Battle preview aerial detail opens with a larger single-tap touch target and
  refreshes when escaped-ship state changes.
- Floating panels and full-screen information pages now block accidental
  launcher back-swipe navigation while they are open.
- Packaged equipment improvement data was refreshed.

### Fixed

- Completed-but-unclaimed quests remain visible until their reward is claimed,
  then disappear from state and storage.
- Morale color handling now treats `cond = 50` as high morale.
- Fixed typos and minor UI wording issues around the new 1.1.0 flows.

## 1.0.2 - 2026-06-17

Compared with `v1.0.1`.

### Added

- Equipment improvement information viewer backed by `rawfile/data/improvement.json`,
  including improvement days, secretary ships, normal/guaranteed dev material
  and screw costs, consumed equipment, base resource costs, and MAX conversion
  targets.
- Persistent improvement favorites with priority sorting and `addEquip:` command
  support for adding favorite equipment from the game context.
- Aerial combat detail panel in battle preview, showing aircraft stage losses,
  contact, anti-air cut-in information, and land-based air waves.
- Arsenal event parsing and Toast alerts for equipment development, ship
  construction start/completion, and equipment improvement results, with
  separate settings toggles.
- Jet carrier cut-ins in day battle scenario estimates.
- Additional ship and equipment attributes in state and info pages, including
  ship armor/evasion and equipment armor, speed, range, rarity, cost, and
  distance.
- Equipment classification rules for land attack bombers and anti-air
  resistance groups.

### Changed

- Improvement recipes now use current ElectronicObserver/wiki-derived data and
  show only today's secretary ships for today-improvable equipment.
- Battle preview now shows output/received damage totals beside HP bars, and the
  aerial combat detail popup is centered with Chinese labels.
- Quest state handling now merges partial quest pages and removes completed or
  inactive quests from the visible panel list.
- Map gauge ordering and display logic were refined.
- Equipment and ship info pages were expanded with richer filters and stat
  display.

### Fixed

- Escaped ships are normalized from battle results and stay grayed out as
  escaped until returning to port.
- Fixed the expedition check "All" tab showing an empty-data state after
  filtering.
- Corrected carrier attack checks and the land-based aircraft UI description.
- Fixed missing state properties and lint issues around the 1.0.2 changes.

## 1.0.1 - 2026-06-12

Compared with `v1.0.0`.

### Added

- Expedition check panel with area filters, per-mission requirement details,
  fleet stat checks, ship type rules, equipment requirements, and big-success
  assessment.
- Land-based air corps and repair dock panels in the game information panel.
- Ship battle scenario estimation panel, including day battle, special attack,
  night battle, anti-submarine, and improvement bonus calculations.
- Damage calculation modules for attack power, day attack rate, equipment
  improvement bonuses, and scenario construction.
- Night Zuiun and expanded special attack handling in rate and attack
  calculations.
- Static equipment classification data and icon overrides for special equipment
  cases such as seaplane bomber and depth charge icons.
- Fleet state icon assets, additional ship avatar assets, and reorganized
  equipment icon resources under `rawfile/icons/equip`.

### Changed

- Updated fleet panels with richer fleet stats, horizontal scrolling, fleet icon
  states, equipment badges, range display, and better state refresh behavior.
- Reworked responsive layout and split-scene decisions for bottom panel,
  floating overlay, portrait fit, and narrow screens.
- Improved land-based air corps state parsing and squadron/base merging.
- Updated quest parsing to use API label types and expanded reset type handling.
- Replaced older expedition condition data with `rawfile/data/expedition_req.json`.
- Expanded README documentation and added Simplified Chinese documentation.

### Fixed

- Prevented orientation ping-pong after manual portrait fit and restricted
  rotation controls to narrow screens.
- Fixed stale panel header and fleet statistics updates.
- Fixed touch wheel delta calculation and several unintended UI behaviors.
- Corrected application vendor/name metadata and equipment icon mismatches.
