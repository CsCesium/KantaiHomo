<p align="center">
  <img src="entry/src/main/resources/phone-xxxldpi/media/icon.png" width="96" height="96" alt="KanColleObserver">
</p>

<h1 align="center">KanColleObserver</h1>

<p align="center">
  在 HarmonyOS 上玩《舰队 Collection》，随时查看舰队状态、规划航线、回顾出击。
</p>

<p align="center">
  <a href="docs/releasenote/RELEASE_NOTES-1.1.5.md"><img src="https://img.shields.io/badge/version-v1.1.5-087e8b" alt="v1.1.5"></a>
  <img src="https://img.shields.io/badge/HarmonyOS-6.1%20%7C%20API%2023-2463eb" alt="HarmonyOS 6.1 / API 23">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-458443" alt="MIT"></a>
</p>

<p align="center">
  <a href="README.md">English</a> · <b>简体中文</b>
  · <a href="https://github.com/CsCesium/KantaiHomo/releases">下载</a>
  · <a href="CHANGELOG.zh-CN.md">更新日志</a>
  · <a href="#从源码构建">从源码构建</a>
  · <a href="https://github.com/CsCesium/KantaiHomo/issues">反馈问题</a>
</p>

**KanColleObserver（KCO）** 是一款非官方的《舰队 Collection》辅助浏览器。应用使用 ArkWeb 加载 DMM 游戏，在原生面板展示舰队、战斗和任务信息，并将出击记录保存在本机。支持手机、平板和二合一设备。

> **[v1.1.5 版本说明](docs/releasenote/RELEASE_NOTES-1.1.5.md)** · 工具栏新增航线预测、资源日志和编成导出。战斗预览现已正确显示损管生效后的耐久。

## 快速开始

1. 从 [GitHub Releases](https://github.com/CsCesium/KantaiHomo/releases) 获取 HAP，或[从源码构建](#从源码构建)。v1.1.5 的发布包适用于 HarmonyOS 6.1（API 23）及以上设备。未签名 HAP 需先用自己的签名配置签名。
2. 打开应用，登录 DMM 并进入[游戏](https://play.games.dmm.com/game/kancolle)。到达母港后，舰队和资源数据会同步到面板。
3. 打开工具栏中「出击日志」所在的菜单，选择「航线预测」，再选择海域、点选节点。出击返港后，打开「资源日志 → 出击明细」查看本次收支。

## 主要功能

| 场景 | 功能 |
| --- | --- |
| 出击准备 | 查看制空、索敌、运输量、对空 CI 和基地航空队。按第一舰队单独出击推演 37 张常规海域地图，查看分歧概率和敌舰编成。 |
| 编成导出 | 多选舰队并附带陆航，直接打开 [noro6](https://noro6.github.io/kc-web/) 或 [Jervis](https://jervis.vercel.app/)，也可复制链接或 DeckBuilder v4 JSON。 |
| 战斗与结算 | 支持通常和联合舰队、昼夜战、基地空袭与损管结算。查看战斗预览、大破提醒、主力与护卫 MVP、飞机损耗和掉落。 |
| 出击复盘 | 按时间和海域筛选战斗与资源记录。每次出击的收支包含返港后的修理、舰队补给和陆航补给，可查看八种资源的趋势图。 |
| 母港管理 | 装备按型号汇总，展开可查看改修星级和装备者。检查远征条件、任务编成与工厂任务可用装备，手动校准任务进度。 |
| 提醒与计时 | 跟踪远征归还、入渠完成、演习刷新、月度战果和 EO 勋章。支持明石维修与野埼给粮计时。 |
| 设备适配 | 支持横竖屏、缩放、浮窗、触摸悬停和双指滚动。三折叠和大屏横放时可将游戏与看板并排显示、左右互换。 |

<details>
<summary><strong>常用设置与数据说明</strong></summary>

- **对空 CI**　舰队面板和单舰详情共用[舰娘限制名单](entry/src/main/resources/rawfile/data/aaci_ships.json)和[参数表](entry/src/main/resources/rawfile/data/aaci_parameters.json)。参数表涵盖 49 种 CI 的固定击坠数、倍率、基础发动率、优先级和说明。设置中可分别查看版本、回退或恢复，完全退出应用后重新启动生效。离线时使用已验证的缓存或随包资料。
- **特殊攻击**　两个舰队面板共用[特殊攻击编成表](entry/src/main/resources/rawfile/data/special_attacks.json)，覆盖 10 种攻击的旗舰和僚舰搭配。设置中可查看版本、回退或恢复，完全退出后重启生效。离线时使用已验证的缓存或随包资料。
- **索敌分歧**　节点索敌计算、航线推演和带路说明共用 [12 个常规海域节点的系数与门槛](entry/src/main/resources/rawfile/data/los_branches.json)。可在设置中独立查看版本、回退或恢复，完全退出后重启生效。离线时使用已验证的缓存或随包资料。
- **运输量 TP**　两个舰队面板共用[舰种、装备与特定舰娘的分值表](entry/src/main/resources/rawfile/data/transport_points.json)。优先使用游戏返回的装备分类，分类缺失或为 0 时按装备 ID 计算。可在设置中单独回退或恢复，完全退出后重启生效。
- **战斗场景**　双击舰名查看攻击估算。[夜战与对潜判定表](entry/src/main/resources/rawfile/data/damage_scenarios.json) 可单独更新、回退和恢复，完全重启后生效。若本地资料均不可用，面板仍显示昼战、雷击和对空 CI。
- **航线配置**　[带路装备与节点显示](entry/src/main/resources/rawfile/data/route_config.json) 可单独更新、回退和恢复，完全重启后生效。带路与运输量分别判定。若本地配置不可用，仍可查阅地图和敌舰，点刷新重试。
- **先制反潜**　两个舰队面板共用[先制反潜名单](entry/src/main/resources/rawfile/data/opening_asw.json)。设置中可查看当前名单来源、版本和待生效版本。更新、回退或恢复后，完全退出应用再打开即可切换。离线时可用本地缓存或随包名单。
- **装备显示分组**　在设置中查看分组版本和来源。更新、回退或恢复后，重新打开装备情报或改修情报即可切换。离线时使用已验证缓存或[随包表](entry/src/main/resources/rawfile/data/equipment_groups.json)。新分组暂缺本地图标时显示文字。装备属性判断由独立的装备分类规则处理。
- **页面操作**　默认屏蔽 F5、Ctrl+R 和鼠标前进、后退侧键。可用工具栏刷新，或在「设置 → 界面 → 屏蔽网页快捷键」关闭。部分网页设置需重新进入游戏生效。
- **登录与缓存**　支持 DMM 登录自动填充、会话保持、自定义主页和 User Agent。游戏入口临时连接失败时会在 2、5、10 秒后依次重试，可手动停止。支持图片缓存，也可开启音频缓存。
- **任务与记录**　任务计数按账号保存在本机，`≈` 表示估算值。🆗 表示已满足对应的本地编成或装备检查，完成状态以游戏为准。出击收支需要出发和返港时的库存快照。
- **日历提醒**　在设置中授权日历读写并登记。日程在退出应用后保留，通知与振动由系统设置控制。演习只登记北京时间当天剩余时点，次日需打开应用续登。月度提醒滚动登记未来 11 个周期。
- **泊地计时**　明石维修为 20 分钟，野埼给粮可选 15、30、45 分钟。计时按观察到的编成估算，回到母港后以实际恢复结果为准。
- **[自定义立绘](entry/src/main/ets/features/shipMods/README.md)**　可按舰娘形态、资源类型和损伤状态导入 PNG、JPG 或 WebP。启用后刷新游戏，清理普通缓存会保留自定义图片。

</details>

## 从源码构建

使用 DevEco Studio 打开仓库根目录，安装支持 API 23 的 HarmonyOS SDK。将 [build-profile.example.json5](build-profile.example.json5) 复制为本机 `build-profile.json5`。示例默认生成未签名包，目标和兼容 SDK 均为 `6.1.0(23)`。需要安装到设备时，在 IDE 中配置签名。签名文件与口令仅保存在本机。

将 DevEco Studio 的 `ohpm` 和 `hvigorw` 加入 PATH，在仓库根目录运行以下命令。

```powershell
ohpm install --all
$env:BUILD_MODE = 'release'
hvigorw --mode module -p product=default -p module=entry@default -p buildMode=release assembleHap
```

生成的 HAP 位于 `entry/build/default/outputs/default/`，包名为 `io.github.cesium.kchomo`。调试构建时将 `BUILD_MODE` 和 `buildMode` 都改为 `debug`。

[GitHub Actions](.github/workflows/release_hap.yml) 自动测试并构建未签名 HAP。手动运行只生成构建产物。发布新版本前请查看[标签规则与发布步骤](.github/CI.md)。

<details>
<summary><strong>对比默认精简包和本地完整包</strong></summary>

按上面的步骤配置 SDK 和本地签名，安装项目依赖。在 Windows 上使用 Node.js 22 和 PowerShell 7.2 或更新版本运行以下命令。

```powershell
pwsh -File scripts/ci/build-avatar-lite.ps1
```

常规构建和默认测试不需要私有图库。应用仓库已移除头像源文件。仅本地完整对照包需要私有资源仓库，脚本默认读取同级的 `KantaiHomo-Resources`，也可用 `-ResourceRepo` 指定路径。脚本校验图片摘要，按索引中的数字 ID 在隔离目录组装完整包，不恢复重复别名，不向应用源码写入图片。两份包与包含 SHA-256、大小和差值的 `comparison.json` 保存到 `.ci/artifacts/avatar-test-*/`。完整对照包仅供私有测试。

**两份包与常规应用使用相同包名。** 当前公开 Beta 不分发头像或索引，默认侧栏显示舰名。将来有可用的已签名索引时，侧栏按需下载头像。关闭自动更新后仍可使用已验证的缓存。清理头像缓存后，需在允许下载、索引有效且图片可访问时才能重新加载。

实机对比时，运行 `pwsh -File scripts/ci/build-avatar-lite.ps1 -DeviceTests` 生成两套已签名的 Debug 主包和对应的 `ohosTest` 模块。按 `comparison.json` 中的配对和摘要核对文件，确认签名与设备上已有的调试包一致后，才能保留数据覆盖安装。精简版测试用透明 PNG 模拟响应，在独立临时目录中验证共享请求、解码、离线恢复和清理。公开站点无需提供图片。

如有独立资料仓库的本地副本，可运行 `node scripts/ci/review-avatar-sources.mjs <资料仓库路径>`。输出目录 `.ci/artifacts/avatar-review-*/` 内含头像摘要、对应 ID 和应用 Git 历史中首次引入相同文件的提交。清单仅供内部溯源，原作者、许可证明及公开分发权限需要另行确认。

</details>

<details>
<summary><strong>测试与代码导航</strong></summary>

使用 Node.js 22 在仓库根目录运行全部[回归测试](scripts/)。安装依赖后，也可以用 `node scripts/test-route-prediction.cjs` 单独运行一个文件。

```powershell
npm ci --ignore-scripts
npm test
```

- [页面与面板](entry/src/main/ets/app/pages/) · [ArkWeb 宿主](entry/src/main/ets/infra/web/) · [本地存储](entry/src/main/ets/infra/storage/)
- [战斗预测](docs/battleprediction.md) · [数据管线](docs/memory-state-pipeline.md) · [航线规则](entry/src/main/ets/features/routePrediction/)
- [任务追踪](entry/src/main/ets/features/quests/README.md) · [提醒系统](entry/src/main/ets/features/alerts/README.md) · [历版说明](docs/releasenote/)

</details>

## 数据来源与致谢

- **任务**　425 个任务定义来自 [poi](https://github.com/poooi/poi) 的 `assets/data/fcd/questgoal.json`（快照 `2026/09/15/02`），计数与进度校准也参考了 poi。随包附有 [MIT 许可与版权声明](entry/src/main/resources/rawfile/data/quest_goals.LICENSE.txt)。国籍映射参考 [ElectronicObserver 的舰型定义](https://github.com/ElectronicObserverEN/ElectronicObserver/blob/master/ElectronicObserver.Core/Types/ShipClass.cs)，编成条件由用户提供。
- **航线**　[地图与敌舰编成数据](scripts/update-route-data.mjs)来自 [KCNav / TsunDB](https://tsunkit.net/)。航线概率按持续进击估算，实际分歧以游戏为准。
- **装备改修**　随包数据来自 [akashi-list.me](https://akashi-list.me/)，更新脚本也支持 [ElectronicObserverEN/Data](https://github.com/ElectronicObserverEN/Data) 的改修表。
- **图标**　战斗面板的飞机图标使用 Microsoft Windows 8.0 Airplane 图稿，来自 EmojiAll，详见[来源声明](entry/src/main/resources/rawfile/icons/airplane_windows8.NOTICE.txt)。

## 许可

项目代码采用 [MIT 许可](LICENSE)。第三方数据、名称和图稿归原权利人所有。本项目与 DMM、C2、KADOKAWA 无关联。
