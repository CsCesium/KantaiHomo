# KanColleObserver v1.1.5

2026-12-23 · 构建号 `1000010` · 上一版 `v1.1.4` · [English](#english)

## 出击前看航线，返港后查消耗

进入母港后，打开游戏工具栏的列表菜单，即可使用三项新功能。

- **航线预测**按第一舰队的编成推演 37 张常规海域地图。选择地图开放阶段和能动分歧去向，点选节点可查看分歧条件、到达概率和历史敌舰编成。联合舰队目前按第一舰队单独出击推演。
- **导出编成**可选择多支舰队，并附上一个海域的基地航空队。可直接打开 noro6 或 Jervis，也可复制分享链接或 DeckBuilder v4 JSON。
- **资源日志**可按海域和时间查询每次出击的净收支，返港后的修理、舰队补给和陆航补给也会计入。切到「资源趋势」可查看八种资源的库存变化。旧出击记录如缺少出发或返港时的库存快照，无法补算收支。

## 战斗、装备与任务

- 修复损管或女神生效后战斗预览仍显示击沉的问题。战果和新日志回放会显示恢复后的耐久，后续战斗和进击提醒也会扣除本次出击已消耗的损管。
- 装备按型号汇总，展开后可查看各改修星级的数量、装备舰娘或所属基地。
- 任务详情支持手动调整本地计数。工厂任务会检查可识别的装备需求，提示未上锁的闲置装备是否足够。
- 任务可领取时，按钮外围显示青蓝色描光，字号和文字亮度保持不变。三折叠模式的工具栏移至游戏下方左侧。

## 升级提示

默认屏蔽 F5、Ctrl+R 和鼠标前进、后退侧键，减少误刷新或误跳转。需要刷新时可用工具栏按钮，也可在「设置 → 界面 → 屏蔽网页快捷键」关闭此功能。

查看[完整中文更新日志](../../CHANGELOG.zh-CN.md)。

---

## English

December 23, 2026 · Build `1000010` · Previous version `v1.1.4`

### Plan a sortie and review its costs

Open the list menu on the game toolbar at port to find three new tools.

- **Route prediction** covers 37 regular maps. Choose a map stage and a direction at choice nodes, then tap a node to see branching rules, arrival probabilities, and recorded enemy fleets. The prediction models Fleet 1 sailing alone, even in a combined fleet.
- **Fleet export** lets you send multiple fleets and optional land bases from one area to noro6 or Jervis. You can also copy a link or DeckBuilder v4 JSON.
- **Resource logs** show each sortie’s net balance, including repairs and fleet or land-base resupply after returning to port. Filter by map or date, or chart any of eight resources. Older sorties need both departure and return snapshots to show a balance.

### Battles, equipment, and quests

- Battle previews now show recovered HP when damage control activates. Results and new replays reflect the recovery. Later battles and advance warnings account for items already used on the sortie.
- Expand an equipment model to see counts by improvement level and which ships or bases use each item.
- Adjust local counters in quest details. Arsenal quests check whether enough unlocked, unequipped items are available for recognized requirements.
- A cyan glow marks claimable quests without changing the button size or text brightness. On tri-fold screens, the toolbar now sits below the game on the left.

### After upgrading

The app now blocks F5, Ctrl+R, and mouse back and forward buttons by default. Use the toolbar to refresh, or disable shortcut blocking under Settings → Interface.

See the [full English changelog](../../CHANGELOG.md).
