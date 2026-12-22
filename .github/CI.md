# HarmonyOS 持续集成与发布

[工作流](workflows/release_hap.yml) 位于应用仓库根目录下的 `.github/workflows/`。合入 `main` 后，可在 GitHub 的 **Actions → HarmonyOS CI/CD → Run workflow** 选择分支试跑。运行结束后在 **Artifacts → unsigned-hap** 下载未签名 HAP 和 `SHA256SUMS.txt`，保留 14 天。

| 触发方式 | 检查与构建 | 发布到 GitHub Releases |
| --- | --- | --- |
| Pull Request、推送到 `main` 或 `beta` | 自动运行 | 否 |
| 手动运行，包括手动选择标签 | 自动运行 | 否 |
| 推送新的 `vX.Y.Z` 标签 | 先检查标签、提交和发布说明 | 所有检查通过后自动发布 |

`Regression tests` 在 Ubuntu 上用 Node.js 22 执行 `npm ci --ignore-scripts` 和 `npm test`，自动收集 `scripts/test-*.cjs`。通过后，`Hypium and release HAP` 在 Windows 上运行 ArkTS 本地单元测试并检查报告，然后构建 API 23 的 Release 包。真机测试需要单独在设备上执行。

只有发布作业具有 `contents: write` 权限。它从本次运行下载已测试的产物，复核 SHA-256 和远端标签指向，再用内置 `GITHUB_TOKEN` 创建 Release。无需上传证书或个人令牌。建议在仓库规则中限制 `v*` 标签的创建和修改权限，并将前两个作业设为合并必需检查。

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
