# KanColleObserver v1.3.0

2026-12-28 · 构建号 `1000013` · 上一版 `v1.2.0` · [English](#english)

## 航线制空模拟与虚拟换装

同步母港后，在「航线预测」中选一条路线，打开「制空模拟」。可以逐个战斗节点查看制空状态的概率和舰载机损耗估计，再用虚拟换装对比两种方案。换装草稿按账号保存在本机，不会改变游戏中的装备。

- 返回航线预测时，地图会跟随最新的海域进度。手动锁定的阶段会保留。
- 随包提供常规海域制空参数，离线也能计算。收到配套更新时，航线和制空参数会一起校验、切换和回退。部分敌舰搭载量为估算值。
- 修正排行榜战果显示，切换账号或跨月后不再沿用旧的排行记录。升级后重新打开游戏排行榜即可刷新数据。

## 安装与升级

需要 HarmonyOS 6.1（API 23）或更高版本。下载 HAP 后可用 `SHA256SUMS.txt` 核对文件。发布包未签名，请先签名再安装。覆盖升级时请使用与原安装包相同的签名。

## English

December 28, 2026 · Build `1000013` · Previous version `v1.2.0`

After syncing your home port, choose a route in **航线预测** and open **制空模拟**. Compare your current equipment with a virtual loadout and review air state probabilities and estimated aircraft losses at each battle. Drafts stay on your device, separate for each account. They leave your in-game fleet unchanged.

- Returning to the route view picks up the latest map progress and preserves manually pinned stages.
- Bundled air combat data works offline. When a route update includes new air combat data, the app verifies, activates and rolls back both files together. Some enemy aircraft counts are estimates.
- Ranking scores now reflect the current account and month. Reopen the in-game rankings after upgrading to refresh the data.

Requires HarmonyOS 6.1 (API 23) or later. You can verify the HAP against `SHA256SUMS.txt`. Sign the unsigned HAP before installation. For an in-place upgrade, use the same signing identity as the installed app.
