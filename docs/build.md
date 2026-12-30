# 从源码构建纸帆

Windows x64 见 [Windows 桌面构建与验证](windows.md)。

## macOS arm64

使用 Apple Silicon Mac、Xcode 命令行工具、Python 3.9 或更高版本、与 `.nvmrc` 一致的 Node.js 和 npm 10.9.4。在项目根目录执行

```sh
npm ci --ignore-scripts
npm --prefix editor ci --ignore-scripts
npm test
```

这会从源码生成正文编辑器、共享界面、桌面模块与组件示例，并运行单元测试和本机命令行测试。只需重建时可运行 `npm run build`。另装 Google Chrome 后可执行 `npm run test:browser`，其中微信编辑环境由本地测试模拟。

下载官方 [Electron 45.7.0 macOS arm64 压缩包](https://github.com/electron/electron/releases/download/v45.7.0/electron-v45.7.0-darwin-arm64.zip)，保留原始 ZIP。打包脚本校验 SHA-256，执行本机临时签名，输出到独立目录。

```sh
python3 desktop/build.py --runtime "$HOME/Downloads/electron-v45.7.0-darwin-arm64.zip" --out dist
npm run test:mac
open "dist/纸帆 3.app"
```

## 本地使用

- 在稿件库新建推文，或用虚构的海岸样稿练习。稿件保存在 `~/Library/Application Support/PaperSail Public`。可以导出完整备份或可继续编辑的副本。
- 如需 AI，先确认应用和稿件访问范围，再在连接中心启用。启用后，按提示把手动设置指令交给对应的 AI 工具，配置独立连接 `papersail_public`。本机命令的参数见 `skills/papersail-editor/references/cli.md`。连接面向本机稿件库。
- 用户主动进入微信后台后才需登录。选对账号和目标图文再确认填入，这会向微信上传素材。由编辑在微信中手动保存、手机核对和决定是否发布。网页适配可能随微信界面变化。
- 源码包不含账号、运行时、签名证书或预置的 AI 配置。

## 工程与依赖

- `src` 为共享逻辑，`editor` 为 ProseMirror 源码，`extension` 为编辑工作台和微信适配，`desktop` 为 Electron 主进程与本地连接。
- Vue 见 `extension/vue-LICENSE.txt`，ProseMirror 及相关依赖见 `editor/THIRD_PARTY_NOTICES.txt` 和 `extension/assets/prosemirror-license.txt`，Lucide 见 `extension/assets/lucide-license.txt`，smol-toml 见 `desktop/smol-toml-LICENSE.txt`。
- 两份 npm 锁文件固定构建及测试依赖。打包时会复制官方运行时随附的 Electron 与 Chromium 许可文件。
- `npm run test:mac` 会在临时目录启动刚构建的应用，使用本机模拟连接检查编辑器、CLI 和 MCP，不需要真实账号。


## 继续创作

- 新建稿件后直接输入标题，回车进入正文。把光标放在小标题内，点行尾画笔选样。用「试排版式」查看对全文或同类标题的影响，也可只用旧稿的设计新建。
- 在左栏搜索插入组件。在组图中选单张调图，使用组旁的操作调整顺序或更换整组排法。导出可编辑副本时包含取景范围外的原图，请在转交前检查。
- 大小封面可以分别取景。对已有稿件，未应用的封面设计可继续编辑。空白稿和练习稿也可在本机恢复暂存的封面设计。示例里的讲座可以换期，普通文章可直接写。
- 初次启动会尝试复制同一用户「纸帆 2」对外版的本地库和偏好，旧库原样保留。请先退出旧对外版。团队版、微信登录和其他应用的授权不会随稿件复制。旧版连接需要另行在新版本启用。
- 移除客户端前请导出所需稿件，在「AI 连接」断开已启用的工具并在相应工具中移除手动设置，退出应用，在访达把「纸帆 3」移入废纸篓。本机资料会保留。仅在核对备份后，按需另行清理上述独立目录。

## 验证环境

测试用独立资料目录。浏览器和桌面套件依次覆盖编辑、图片和版式、导出再导入、保存重开与连接等功能。可选的旧版升级用例需要一份本机的 2.0 对外版应用，在临时资料库中生成旧稿并验证迁移。

```sh
node tests/public-mac.cjs "dist/纸帆 3.app" "/path/to/纸帆 2.app"
```

已缓存两套锁文件中全部依赖的环境可在两条 npm ci 命令末尾加 `--offline --no-audit`。离线构建仍需预先准备上文所列官方运行时。体验包仅作本机临时签名，未经 Apple 公证。微信后台保存、重开和真机表现须另行验证。

## 构建与发布检查

`npm run check:release` 检查项目内的链接、锁文件、版本、已登记的素材和公开目录边界。用源码压缩包解压后的独立目录复建，可以检出本地未跟踪文件导致的依赖。开发时启用的构建目录、缓存和测试资料不随源码分发。

```sh
npm run check:release
codesign --verify --deep --strict "dist/纸帆 3.app"
ditto -c -k --keepParent --norsrc "dist/纸帆 3.app" PaperSail-3.0.0-Mac-arm64.zip
shasum -a 256 PaperSail-3.0.0-Mac-arm64.zip
```

完整校验推荐使用 [测试清单](testing.md)。本机重新签名、构建时间与压缩元数据可能改变 ZIP 的哈希。比对功能资源时可以直接比较两次构建的 `Contents/Resources/app` 目录。不要用本地构建的校验值代替发布者提供的文件校验值。

正式安装包验收完成后，请按[签署与复核纸帆更新](update-signing.md)核对同一提交的两个安装包。
