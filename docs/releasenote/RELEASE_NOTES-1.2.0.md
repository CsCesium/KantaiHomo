# KanColleObserver v1.2.0

2026-12-27 · 构建号 `1000012` · 上一版 `v1.1.5` · [English](#english)

## 单独更新游戏资料

在「设置 → 游戏资料更新」里查看 14 组资料的版本和来源。正式版启动时默认检查 Stable 渠道，下载后验证签名和文件摘要。可关闭自动更新、手动检查，或按组回退和恢复。离线时使用本地缓存或随包资料。

- 资料包括任务、远征、装备改修与分类、航线和战斗判定等。按页面提示重新打开相关面板或重启应用，让更新生效。
- 「资源日志」新增「持有道具」，可查看当前账号的道具库存。
- 设置按分区折叠。开启资料自动更新后，侧栏只下载当前需要的舰娘头像，已缓存的图片可离线使用。没有可用头像时显示舰名。

从 v1.1.4 升级还会获得航线预测、编成导出和资源日志，详见 [v1.1.5 更新说明](https://github.com/CsCesium/KantaiHomo/blob/v1.1.5/docs/releasenote/RELEASE_NOTES-1.1.5.md)。

## 安装与升级

需要 HarmonyOS 6.1（API 23）或更高版本。下载未签名 HAP 后，请先签名再安装。覆盖升级时请使用与原安装包相同的签名。正式版与调试版的资料缓存分开保存，首次切换到正式版时会重新检查资料。

## English

December 27, 2026 · Build `1000012` · Previous version `v1.1.5`

Open **Settings → 游戏资料更新** to see versions and sources for 14 datasets. Release builds check the Stable channel at startup by default and verify signatures and file hashes. You can disable automatic checks, check manually, or roll back and restore individual datasets. Verified local copies and bundled data work offline.

- Updates cover quests, expeditions, equipment improvements and classification, routes, and combat rules. Reopen the relevant panel or restart the app when prompted.
- Open **资源日志 → 持有道具** to view your current account’s item inventory.
- Settings sections now collapse. With automatic updates enabled, the sidebar downloads portraits on demand and reuses cached images offline. Ship names appear when portraits are unavailable.

Upgrading from v1.1.4 also adds route prediction, fleet export and resource logs. See the [v1.1.5 notes](https://github.com/CsCesium/KantaiHomo/blob/v1.1.5/docs/releasenote/RELEASE_NOTES-1.1.5.md#english).

Requires HarmonyOS 6.1 (API 23) or later. Sign the unsigned HAP before installing. Use the same signing identity as your current installation for an in-place upgrade. Release and debug builds keep separate data caches. The first launch of a release build checks for its own data.
