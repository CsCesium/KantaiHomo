# KanColleObserver v1.1.4

2026-12-18 · 构建号 `1000009` · 上一版 `v1.1.3`

## 修复游戏黑屏和母港数据不更新

DMM 调整游戏入口后，部分设备会停在黑屏，或能进入母港却看不到最新的舰队、资源和装备信息。**建议遇到这些问题的用户升级至 1.1.4。** 本版兼容新旧入口，可自动打开正确的游戏页面并恢复数据同步。

升级后重新打开应用，从启动页进入游戏即可，无需清除缓存或登录数据。如果仍停在旧页面，可在刷新菜单选择「页面刷新(F5)」。

## 其他更新

- 游戏入口遇到临时连接错误时，应用会提示原因，依次等待 2、5、10 秒后**自动重试**。可随时停止重试或手动重新加载。
- 战斗结算和出击日志可同时显示**掉落舰娘与道具**。道具名后的数字表示当前持有数，库存尚未同步时不显示数字。
- 修正**制空、索敌与运输量**计算，涉及制空状态边界、基地航空队防空加成、游击部队与联合舰队索敌，以及退避和 A 胜时的运输量。
- 更新**排行榜战果分数**解析，兼容旧版数据格式。

查看[完整中文更新日志](../../CHANGELOG.zh-CN.md)。

---

## English

December 18, 2026 · Build `1000009` · Previous version `v1.1.3`

### Black screen and stale port data

After DMM changed its game entry page, some devices showed a black screen
or stopped updating fleet, resource, and equipment panels in port.
**We recommend upgrading to 1.1.4 if you experienced either issue.**
The app now recognizes both entry domains and connects to the game page automatically.

Reopen the app and enter the game from the launcher. You can keep your cache
and sign-in data. If the previous page is still open, choose the full page
refresh option (`页面刷新(F5)`) in the refresh menu.

### Other changes

- **Connection recovery** — Temporary game entry failures trigger up to three
  retries after 2, 5, and 10 seconds. You can stop retries or reload manually.
- **Drops and inventory** — Battle results and sortie logs show ship and item
  drops together. The number in parentheses is your current inventory count.
  It appears once inventory data has synced.
- **Fleet calculations** — Corrected air-state thresholds, land-base air defense
  bonuses, line of sight for striking forces and combined fleets, and transport
  points after evacuations and A-rank victories.
- **Rankings** — Updated score decoding while retaining support for older responses.

See the [full English changelog](../../CHANGELOG.md).
