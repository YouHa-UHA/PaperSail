# 下载和安装纸帆

在[纸帆官网](https://youha-uha.github.io/PaperSail/#get)或[项目首页](../README.md)选择这台电脑对应的平台，点击即可下载安装包。要核对文件摘要或查看版本说明，请到 [GitHub 发布记录](https://github.com/YouHa-UHA/PaperSail/releases)。

| 电脑 | 3.0.0 对应的文件 | 安装前请留意 |
| --- | --- | --- |
| Windows 11 x64 | `PaperSail-3.0.0-Setup-x64.exe` | 按当前用户安装。3.0.0 未附 Windows 代码签名，系统可能显示「未知发布者」或阻止安装。 |
| Apple 芯片 Mac，macOS 13 或更高版本 | `PaperSail-3.0.0-Mac-arm64.zip` | 采用本机临时签名，未经 Apple 公证，首次打开可能被系统拦截。 |

Mac 可在苹果菜单的「关于本机」查看芯片。Intel Mac 请勿选用这个 ZIP。文件名中的版本号会随发布变化。`Source code` 是源码，`papersail-update.json` 供纸帆检查更新使用。若发布页还没有对应安装包，请等候发布。

## 核对文件

确认来源是 `github.com/YouHa-UHA/PaperSail`，版本及文件名与发布说明一致。若下载中断、系统报告损坏或有害、校验值不一致，请停止安装并保留原有版本。

可选的完整性检查如下。在文件所在目录打开终端，将示例文件名替换成你下载的版本，再把得到的 SHA-256 与该版发布说明中的完整值逐位比对。文件一致只说明内容相符，系统仍会检查软件的发布者和安全性。

**Windows PowerShell**

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath ".\PaperSail-3.0.0-Setup-x64.exe"
```

**Mac 终端**

```sh
shasum -a 256 "PaperSail-3.0.0-Mac-arm64.zip"
```

## Windows 11 x64

双击安装程序，按提示完成安装。下次可以在开始菜单里搜索「纸帆」。安装无需另装浏览器扩展。

若系统显示「未知发布者」或信誉提示，先查阅本版发布说明中列出的签名情况。无法确认来源，或设备管理策略阻止安装时，请停止并联系维护者或设备管理员。[了解 Microsoft SmartScreen](https://learn.microsoft.com/zh-cn/windows/apps/package-and-deploy/smartscreen-reputation)

## Apple 芯片 Mac

1. 在访达中双击 ZIP，解压得到「纸帆 3」。如已有旧版，先导出重要稿件，保存并退出旧版。
2. 在解压处打开「纸帆 3」。若能进入稿件库，退出应用，再将它拖入「应用程序」。升级时，确认新版可用后再替换旧版。
3. 若提示 Apple 无法验证开发者或无法检查应用，请先核对文件来源与校验值。仅当你确信来源可信、文件完整并接受风险时，才考虑按照 [Apple 的操作说明](https://support.apple.com/zh-cn/102445)，在「系统设置 → 隐私与安全性」核对应用名称后选择「仍要打开」。这会为该应用添加安全例外。请勿关闭系统安全保护。

如果找不到此选项、提示文件损坏或包含恶意软件，请停止安装，保留原版。需要协助时可提供系统版本、芯片型号、纸帆版本和提示原文，请勿附上私人稿件、登录信息或验证码。

## 打开之后

可以从[写第一篇推文](start.md)开始。纸帆把稿件保存在本机。写作、排版和导出可离线完成。需要填入图文时，再在内置浏览器登录微信。后续版本可在稿件库的「设置」中[检查更新](updates.md)。
