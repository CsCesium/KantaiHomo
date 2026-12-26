# HarmonyOS 持续集成与发布

[工作流](workflows/release_hap.yml) 位于应用仓库根目录下的 `.github/workflows/`。合入 `main` 后，可在 GitHub 的 **Actions → HarmonyOS CI/CD → Run workflow** 选择分支试跑。运行结束后在 **Artifacts → unsigned-hap** 下载未签名 HAP 和 `SHA256SUMS.txt`，保留 14 天。

| 触发方式 | 检查与构建 | 发布到 GitHub Releases |
| --- | --- | --- |
| Pull Request、推送到 `main` 或 `beta` | 自动运行 | 否 |
| 手动运行，包括手动选择标签 | 自动运行 | 否 |
| 推送新的 `vX.Y.Z` 标签 | 先检查标签、提交和发布说明 | 所有检查通过后自动发布 |

`Regression tests` 在 Ubuntu 上用 Node.js 22 执行 `npm ci --ignore-scripts` 和 `npm test`，自动收集 `scripts/test-*.cjs`。通过后，`Hypium and release HAP` 在 Windows 上运行 ArkTS 本地单元测试并检查报告，然后构建 API 23 的 Release 包。真机测试需要单独在设备上执行。

只有发布作业具有 `contents: write` 权限。它从本次运行下载已测试的产物，复核 SHA-256 和远端标签指向，再用内置 `GITHUB_TOKEN` 创建 Release。无需上传证书或个人令牌。建议在仓库规则中限制 `v*` 标签的创建和修改权限，并将前两个作业设为合并必需检查。

## 游戏资料发版前验收

默认 Debug、Release 和配套测试模块均排除舰娘头像。原图仅保存在私有资料仓库，普通构建和测试无需访问。应用构建时保持 `entry/build-profile.json5` 内的 `BUNDLED_AVATARS: false` 和目录名过滤规则 `avatar` 一致。当前资源编译器按名称匹配，新增同名目录时也会受到影响。CI 打包和本地验收共用[精简包检查](../scripts/ci/check-lite-resources.ps1)，检查应用源码和最终 HAP 中没有随包头像，并逐个比对其余应用原始文件的 SHA-256。常规 CI 还会核对生成的编译标记。

在应用仓库根目录运行以下命令。需要 PowerShell 7、Node.js 22、应用测试依赖、可信的私有资源仓库本地副本，以及按当前工作区构建的 Release HAP。可用 `-Hap` 指定其他 HAP 路径。脚本会执行指定资源仓库内的预演和验证代码，副本应来自自己的私有仓库。

```powershell
$env:KH_RESOURCE_REPO = (Resolve-Path -LiteralPath ../KantaiHomo-Resources).Path
npm.cmd test
if ($LASTEXITCODE) { throw 'Application tests failed' }
npm.cmd --prefix $env:KH_RESOURCE_REPO test
if ($LASTEXITCODE) { throw 'Resource tests failed' }
./scripts/ci/check-reference-release.ps1 -RequireParity
```

- `KH_RESOURCE_REPO` 启用跨仓库测试，用临时密钥模拟 Beta 清单。普通应用 CI 无需访问私有资料仓库。
- [验收脚本](../scripts/ci/check-reference-release.ps1) 检查 HAP 中的应用标识、版本、随包数据和节点图标。[预演检查](../scripts/ci/check-reference-preview.mjs) 核对 Beta 公钥与共享校验器，在私有仓库的 `out/preview-*/` 中生成临时签名包并验证签名、对象与源数据。头像只参与私有预演，脚本不连接设备、不签发正式 Beta、不上传产物。
- 首次迁移验收用 `-RequireParity`，要求 14 组资料与应用随包数据一致。任务按三张表与许可合并，装备分类按应用读取的七组规则比对。后续只更新远端资料时可去掉这个参数，检查输出中的差异名单是否符合计划。即使去掉参数，HAP 与本地应用源码不一致仍会报错。
- 需要验证已公开版本时，可在当前 PowerShell 会话设置 `$env:KH_VERIFY_LIVE_BETA = '1'` 后运行 `node --test --test-name-pattern='live Pages manifest' scripts/test-reference-data.cjs`。测试只读访问公开站点，用客户端公钥验证改修资料。完成后用 `Remove-Item Env:KH_VERIFY_LIVE_BETA` 清除该测试开关。

### Beta r2 装备分类试点

常规回归用临时密钥模拟 r1 升级到 r2。验收已签名的试点时，以下命令从真实的 r1 签名和当前随包改修表还原隔离缓存，使用应用内置公钥。签发机在发布前选择 `local`，它会从上面的 `KH_RESOURCE_REPO` 加载回环服务并只读访问 `.beta/site`。部署后选择 `live`，只读请求公开 Pages。

```powershell
$env:KH_EQUIPMENT_PILOT = 'live'
try {
  node --test --test-name-pattern='signed equipment pilot' scripts/test-reference-data.cjs
  if ($LASTEXITCODE) { throw 'Equipment pilot failed' }
} finally {
  Remove-Item Env:KH_EQUIPMENT_PILOT
}
```

试点仅适用于公开清单为 r2、改修沿用 r1、装备分类与随包七类一致的阶段。验收要求只下载清单和装备分类，重启后使用 Beta 分类，其他未发布组仍使用本地资料。断网回退和恢复不得发起请求。损坏临时装备缓存后只补下该对象，改修继续可用。此测试在 Node 中运行客户端 TypeScript，实机验收另行执行。

### 升级与回退验收

1. 识别安装包时同时记录 `versionName` 与 `versionCode`。已发布的 `v1.1.5` 对应 1000010，资料更新能力从 1000011 开始。已发布的旧包需要先升级应用。不要重用已有 Release 标签。
2. 用默认精简调试包检查首次离线启动、已有缓存启动和自动更新关闭。缺少某一组数据时，设置中应只将该组标为不可用，其他资料仍可查看。没有头像索引时，设置页头像来源显示为“舰名”，侧栏也应正常显示舰名。
3. 在隔离的测试环境中核对更新、回退与恢复。仅续签相同内容时，资料来源应显示新序号，用户无需重启。改修、装备显示分组和航线图在重新打开相应页面时读取新数据。其余 11 组在完全退出并重启后切换。
4. 实机覆盖安装前核对包名与签名，保留数据并记录原设置。实机、公开分发与本地验收分开执行。预演包及其中的头像不得作为公开站点的输入。

### 精简调试包实机验收

使用同一版本和签名的精简调试包与 `entry_test` 测试模块。覆盖安装及 `aa test` 会中断当前应用会话。先核对设备、包名、调试签名指纹和版本，确认允许中断后再保留数据升级。以下命令假定两份包已安装、HDC 在 PATH 中且仅连接一台已解锁的测试设备。命令不会安装或卸载应用。

```powershell
$targets = @(hdc list targets | Where-Object { $_ -and $_ -notmatch '^\[' })
if ($targets.Count -ne 1) { throw 'Expected one connected test device' }
$argsTest = @('-t', $targets[0].Trim(), 'shell', 'aa', 'test', '-b', 'io.github.cesium.kchomo',
              '-m', 'entry_test', '-s', 'unittest', 'OpenHarmonyTestRunner', '-s', 'timeout', '90000')
New-Item -ItemType Directory -Force .ci | Out-Null
hdc @argsTest -w 180000 *> .ci/e2-device-local.log
if ($LASTEXITCODE) { throw 'HDC test failed' }
./scripts/ci/check-reference-device.ps1 -Report .ci/e2-device-local.log
```

默认套件只读当前选中的资料，检查 14 组数据、头像缺失时的舰名回退，并用透明 PNG 验证缓存与解码。兼容旧清单、签名错误、损坏缓存、回退和恢复用例在独立临时目录里运行，无需断开系统网络。另行在启动页打开设置，检查改修来源、其余各组状态和自动更新。测试开关时记录并恢复原值。用本地完整对照包验收时，为两条报告检查命令加上 `-Full`，避免两个版本的报告混用。

需要验收公开 Beta 时，在同一 PowerShell 会话单独运行下面的命令。它会联网下载改修资料，验证冷启动读缓存、间隔内跳过检查、回退、恢复及损坏后自动重下。下载和写入仅用于测试临时目录，结束后清理。公开清单过期或网络异常时，这一项会失败。

```powershell
hdc @argsTest -s e2Live 1 -w 180000 *> .ci/e2-device-live.log
if ($LASTEXITCODE) { throw 'HDC live test failed' }
./scripts/ci/check-reference-device.ps1 -Report .ci/e2-device-live.log -Live
```

`aa test` 可能在用例报错时仍返回 0。[实机报告检查](../scripts/ci/check-reference-device.ps1)同时核对汇总、通过记录、结束标记和必要用例。缺少联网用例的报告不能通过 `-Live` 检查。实机验收独立于普通 CI，不需要向 GitHub 提供测试设备或调试签名。

## 发布新版本

1. 更新 [AppScope/app.json5](../AppScope/app.json5) 的 `versionName` 和递增的 `versionCode`，编写 `docs/releasenote/RELEASE_NOTES-X.Y.Z.md`。发布说明必须含有正文，会直接用作 Release 文本。
2. 将改动合入 `main`，确认两个检查均通过。在本地检出要发布的 `main` 提交，确认工作区干净且版本号与发布说明匹配。
3. 在 PowerShell 中执行下列命令。最后一条命令会推送标签并触发公开发布。远端名由 `main` 的跟踪配置读取。

```powershell
$remote = git config branch.main.remote
$version = (git show HEAD:AppScope/app.json5 | Out-String | ConvertFrom-Json).app.versionName
if (!$remote -or !$version) { throw '请检查 main 的跟踪配置和版本号' }
git tag -a "v$version" -m "KanColleObserver v$version"
if ($LASTEXITCODE -eq 0) { git push $remote "refs/tags/v$version" }
```

发布附件为 `KanColleObserver-vX.Y.Z-release-unsigned.hap` 和 `SHA256SUMS.txt`。在下载目录运行 `sha256sum -c SHA256SUMS.txt`，或在 PowerShell 中用 `Get-FileHash *.hap -Algorithm SHA256` 比对摘要。安装到设备前需要自行签名。

## 排查失败

- **版本检查**　标签须与清单完全匹配，且提交已经合入 `main`。工作流不会替换已有 Release。网络中断时先查看 Releases 是否留下草稿，核对后再重试失败的作业。已发布的版本需要修复时，递增版本并创建新标签。
- **原生测试**　在 Windows 上安装 DevEco 工具、准备好 `build-profile.json5` 后，在仓库根目录依次运行 `ohpm install --all`、`hvigorw test -p module=entry -p coverage=false --no-daemon` 和 `./scripts/ci/check-hypium.ps1`。Hvigor 返回成功时，断言仍可能失败。报告缺失、空跑、失败或忽略测试都会阻止打包。测试用的 [URL 模拟实现](../entry/src/mock/url.mock.ets) 只实现了拦截器读取的 HTTP 地址字段。
- **工具链**　Windows 作业使用 JDK 21 和 [HarmonyOS 命令行工具 6.1.1.280 的第三方镜像](https://github.com/ErBWs/ohos-sdk/releases/tag/6.1.1.280)。首次下载两个分卷约 2.6 GB。每次解压前均校验固定摘要。升级时在 [安装脚本](../scripts/ci/setup-harmony.sh) 中一起更新版本与核实过的摘要，缓存键会随脚本变化。
