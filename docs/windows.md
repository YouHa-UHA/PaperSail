# Windows x64 客户端

面向 Windows 11 x64。使用与 Mac 同一版编辑器、样稿、原图、可编辑副本、版式和工具定义。安装不需要管理员、Node.js、Python 或浏览器扩展。程序默认使用单独的公开版资料库。请从可编辑副本导入稿件，勿用其他产品的数据目录替换它。

## 从干净检出构建

在仓库根目录打开 PowerShell。构建需要 .nvmrc 指定的 Node.js、npm 10.9.4、Python 3.12、系统 .NET Framework 4.8 的 64 位编译器和本机 Chrome。使用全新输出目录，保留原始运行时 ZIP。每步返回 0 后再继续。

```powershell
npm.cmd ci --ignore-scripts --no-audit
npm.cmd --prefix editor ci --ignore-scripts --no-audit
npm.cmd run check:release
npm.cmd test
npm.cmd run test:browser
$zip = Join-Path $env:TEMP 'electron-v45.7.0-win32-x64.zip'
curl.exe --fail --location --retry 3 --proto '=https' --proto-redir '=https' https://github.com/electron/electron/releases/download/v45.7.0/electron-v45.7.0-win32-x64.zip -o $zip
python -X utf8 windows/build.py --runtime $zip --out dist/PaperSail --setup dist/setup
Get-FileHash -Algorithm SHA256 dist/setup/PaperSail-3.0.0-Setup-x64.exe
```

`windows/build.py` 在解压前要求运行时 SHA-256 为 `911cf1d9f6f0af55971f53a3e316b5c22706eaba6c54095f976446932c3cfd82`。只打包 `desktop/build.py` 允许的产品资源和 Windows 适配文件。在 `dist/PaperSail` 检查应用、CLI、Electron 许可和 `resources/app` 下的项目许可、素材授权与第三方声明。此流程仅构建本地未签名的安装包，无发布步骤。每次交付应记录实际安装包的摘要。

## Windows 验证

```powershell
npm.cmd run test:windows
python -X utf8 windows/installer/test.py --setup dist/setup/PaperSail-3.0.0-Setup-x64.exe
```

- 可在 `npm.cmd run test:windows -- "应用所在目录"` 指定另一份构建。测试脚本分别建立临时库和模拟配置，运行稿件库、写作、插入、长稿、窗口和 AI 测试。设置 `PAPERSAIL_QA_DIR` 可保存界面截图。用户日常使用时请勿配置测试环境变量。
- `tests/windows-startup.cjs` 已纳入 `test:windows`，也可单独运行 `node tests/windows-startup.cjs dist/PaperSail`。它在临时副本中模拟库打开、读取和渲染故障，检查原地重试、拦截导航、取消退出和真正关闭。关闭决定尚未确定时暂缓回执。取消后仅接受仍有效的本窗口主帧成功信号，实际关闭后丢弃。内置浏览器请求在测试中由本机拦截。
- `tests/windows-shell.cjs` 通过系统缩放参数验证三档布局，注入输入法组合事件，测试单实例。仅在测试进程拦截内置浏览器请求并提供本地图文，验证访问范围、过期目标、显式覆盖、标签切换及保留未保存的另一页。客户端启动不自动登录。真实输入法选词、跨显示器、第三方 AI 宿主、真实微信保存重开与手机验收需在授权设备上分别确认。
- `tests/agent-mac.cjs` 沿用原文件名，两个平台共用。Windows 通过安装目录内的 `bin/papersail.exe` 启动 CLI 和 MCP SDK 测试。连接名 `papersail_public`，启用后手动配置。使用同用户的本机命名管道和 DPAPI，不监听 TCP。权限范围见[数据与安全](../SECURITY.md)。
- 跨端基准需另备已审核的双端验证材料。执行 `node tests/windows-roundtrip.cjs dist/PaperSail/PaperSail.exe "验证材料根目录" "全新输出目录"`。比对工具摘要已锁定。保留原始六稿六版式和比对报告，另将改稿、新稿及截图交另一端复核。不得把私有验收资料加入仓库或安装包。

## 适配与维护

- `desktop/windows.cjs` 和 `desktop/windows.css` 管理独立 30 像素标题行、原生窗口按钮和客户区。应用工具栏占 66 像素。前台编辑器与微信页面分别使用沙箱和隔离的加载脚本，主进程按窗口、主框架与文档地址核对来源。
- `windows/ai` 管理启动器和管道传输，`desktop/` 继续维护通用权限、协议与渲染。应用标识 `app.papersail.public`，安装标识 `PaperSailPublic`。资料目录为 `%APPDATA%\\PaperSail Public`，卸载保留。程序和资料库分开。
- 本阶段采用同产品完整安装包更新，启动回执失败时可恢复上一次程序。失败回退只恢复程序，不能替代稿件备份。详见[安装、升级及中断处理](../windows/installer/README.md)。[检查更新](updates.md)使用 GitHub Releases。标准安装版支持确认后安装并重启，其他位置运行的副本可打开安装包所在文件夹。
- 共享行为先补双端测试。版本保持根目录、锁文件及桌面元数据一致。两个平台分别验证同一提交和发行摘要，涉及真实账号或分发的工作单独记录。
