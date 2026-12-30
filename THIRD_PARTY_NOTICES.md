# 纸帆 3.0.0 第三方声明 · PaperSail third-party notices

本页列出随工作台和桌面应用提供的第三方软件与图标。各项版权、许可条件及免责声明以对应的原文为准。文中的相对链接在源码根目录、Windows 应用的 `resources/app/` 和 Mac 应用的 `Contents/Resources/app/` 下使用同一套路径。

This index covers third-party software and icons distributed with PaperSail. The linked files contain the original copyright notices, terms and disclaimers. Paths are relative to the source root, `resources/app/` on Windows or `Contents/Resources/app/` on macOS.

## 随工作台提供 · Editor and desktop components

| 项目与版本 · Component | 用途与位置 · Use and location | 许可原文 · Full terms |
| --- | --- | --- |
| Vue 3.5.47 | 搜索与对话框 / Search and dialogs · `extension/generated/papersail.js` | [MIT](extension/vue-LICENSE.txt) |
| ProseMirror 及其依赖 / ProseMirror and dependencies | 正文编辑 / Rich text editing · `extension/writing.js` | [MIT，8 份声明 / 8 notices](extension/assets/prosemirror-license.txt) |
| Lucide，含部分源自 Feather 的图标 / Lucide, including icons derived from Feather | 界面图标 / UI icons · `extension/assets/icons.js` | [Lucide ISC · Feather MIT](extension/assets/lucide-license.txt) |
| smol-toml 1.9.1 | 桌面连接配置解析 / Desktop configuration parser · `desktop/smol-toml.cjs` | [BSD-3-Clause](desktop/smol-toml-LICENSE.txt) |

Vue 的四个运行时模块均为 3.5.47，使用同一份 MIT 声明。The four bundled Vue runtime modules share the same MIT notice.

- `@vue/runtime-dom` · `@vue/runtime-core` · `@vue/reactivity` · `@vue/shared`

正文编辑器包含以下八个包。`editor/THIRD_PARTY_NOTICES.txt` 的内容也保留在生成的脚本末尾。The editor bundle also carries the notices for these eight packages at the end of the generated script.

| 包 · Package | 版本 · Version | 包 · Package | 版本 · Version |
| --- | --- | --- | --- |
| prosemirror-view | 1.44.3 | prosemirror-model | 1.25.13 |
| prosemirror-state | 1.4.4 | prosemirror-transform | 1.12.8 |
| prosemirror-commands | 1.7.2 | prosemirror-keymap | 1.2.3 |
| orderedmap | 2.1.1 | w3c-keyname | 2.2.8 |

Lucide 使用本地选取的 SVG 路径，未记录上游版本号。许可文件保留了 Lucide Icons and Contributors 和 Cole Bemis 的声明。smol-toml 取自 npm 包的 `dist/index.cjs`，文件头也保留了 Squirrel Chat 等贡献者的版权与许可条款。

The selected Lucide SVG paths have no recorded upstream version. The icon notice credits Lucide Icons and Contributors and Cole Bemis. The vendored smol-toml file retains the Squirrel Chat notice in its header.

## Windows 应用运行时 · Windows runtime

Windows x64 使用 Electron 45.7.0。安装目录中保留原始 `LICENSE` 和 `LICENSES.chromium.html`，项目自身的许可及声明位于 `resources/app/`。

The Windows x64 distribution ships Electron 45.7.0 with its original LICENSE and LICENSES.chromium.html beside PaperSail.exe.

## Mac 应用运行时 · macOS runtime

macOS arm64 安装包使用 Electron 45.7.0。源码包不含运行时。打包时，`desktop/build.py` 校验官方压缩包，并将下列两个原文件放入应用的 `Contents/Resources/` 目录。可在 Finder 中右键选择「显示包内容」查看。

The macOS arm64 app bundles Electron 45.7.0. The source distribution excludes the runtime. In Finder, choose **Show Package Contents** and open `Contents/Resources/` for the two files copied from the verified Electron archive.

| 文件 · File | 内容 · Coverage |
| --- | --- |
| `LICENSE` | Electron 的 MIT 许可 / Electron MIT license · Electron contributors, GitHub Inc. |
| `LICENSES.chromium.html` | Chromium 及运行时所含组件各自的声明 / Individual notices for Chromium and bundled components, including Node.js, V8, FFmpeg, Mantle, ReactiveObjC and Squirrel |

应用内这份 `Contents/Resources/LICENSE` 属于 Electron。纸帆项目自身的授权状态见源码根目录的 `LICENSE`。

The runtime file `Contents/Resources/LICENSE` applies to Electron. The project's own licensing status is recorded separately in the source root's `LICENSE`.

## 构建与测试 · Build and test tools

下列工具用于本地构建或测试。桌面打包脚本只复制所需文件，未将两个 `node_modules` 目录一起分发。直接和间接依赖的锁定版本、来源、完整性校验与声明的许可见源码中的 `package-lock.json` 和 `editor/package-lock.json`。

These tools run during development. The macOS package excludes both installed dependency trees. The two source lockfiles identify the direct and transitive packages, versions, integrity checks and declared licenses.

| 工具 · Tool | 版本 · Version | 声明的许可 · Declared license |
| --- | --- | --- |
| Vite | 8.4.2 | MIT |
| esbuild | 0.25.12 | MIT |
| TypeScript | 5.9.3 | Apache-2.0 |
| @types/node | 24.10.1 | MIT |
| Playwright | 1.62.1 | Apache-2.0 |
| @modelcontextprotocol/sdk | 1.32.2 | MIT |

锁文件还列有构建工具的间接依赖，例如 Lightning CSS 1.33.0 及其平台包（MPL-2.0）。它们未打入编辑器或 Mac 应用。The lockfiles also include transitive development dependencies such as Lightning CSS 1.33.0 and its platform packages (MPL-2.0). These packages are absent from the editor bundles and macOS app.

## 图像与样稿 · Artwork and examples

Lucide 和 Feather 的许可适用于相应的界面图标。纸帆自有版式、样稿、插画、截图和品牌图标的具体范围见[素材授权](ASSETS.md)。

Lucide and Feather licenses apply to their respective UI icons. For PaperSail styles, sample text, illustrations, screenshots and branding, see [asset terms](ASSETS.md).

部分 JPEG 和截图的内嵌 ICC 色彩配置标有 “Google Inc. 2016”。这条署名指向色彩配置。Some JPEGs and screenshots embed ICC profiles marked “Google Inc. 2016”. This credit refers to the color profiles.

`template-assets.json` 记录素材文件的校验值，仅用于核对内容是否变化。The template manifest records file integrity only. It provides no license or proof of provenance.
