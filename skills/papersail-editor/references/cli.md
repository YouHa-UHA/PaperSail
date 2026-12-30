# 纸帆 CLI

Windows 和 Mac 均内置启动器。Windows 客户端需先启动纸帆 3，在「AI 连接」启用相应入口。使用内置说明，保留已有技能与设置。连接名为 `papersail_public`。断开或重新启用后，请重新打开宿主会话。

Windows 请在 PowerShell 中使用「AI 连接」给出的完整路径。以下示例使用默认安装目录，其他示例可将命令开头的 `"$PAPERSAIL"` 换为 `& $PAPERSAIL`。含中文或空格的路径需加引号。需要传入包含引号的 JSON 时建议使用 UTF-8 参数文件，避免旧版 PowerShell 改写引号。

```powershell
$PAPERSAIL = Join-Path $env:LOCALAPPDATA 'Programs\PaperSailPublic\bin\papersail.exe'
& $PAPERSAIL tools
& $PAPERSAIL create_article --help
& $PAPERSAIL get_capabilities --json '{}'
```

Windows 的 MCP 图片路径需包含盘符，例如 `D:\素材\主讲人.png`。JSON 中反斜杠需写为 `\\`。网络共享、设备名、符号链接和备用数据流不能用作素材或预览输出。预览 PNG 写入已有的普通文件时会覆盖同名文件。

## Mac 终端

使用稿件工具前，在「AI 连接 → 命令行」启用此入口。断开某个应用后不要自动切换到其他入口。将下例路径替换为本机安装位置。3.0 对外版应用名为 `纸帆 3.app`，请以「AI 连接」里显示的实际命令为准。若安装在系统应用程序目录，路径以 `/Applications/纸帆 3.app` 开头。

```sh
PAPERSAIL="/Applications/纸帆 3.app/Contents/Resources/app/desktop/papersail"
"$PAPERSAIL" tools
"$PAPERSAIL" create_article --help
"$PAPERSAIL" get_capabilities --json '{}'
```

`tools` 和工具名后的 `--help` 查看连接器的参数定义。实际工具调用可能启动本机纸帆。`get_capabilities` 反映运行端的能力。

## 传入文件

`"$PAPERSAIL" create_article --file ./article.json` 会写入新稿。以下为参数格式示例，素材路径相对参数文件解析。每次新写入需不同的 `requestId`。

```json
{
  "requestId": "replace-with-unique-id",
  "title": "标题",
  "digest": "摘要",
  "style": {"size":16,"line":1.85,"indent":true},
  "blocks": [
    {"type":"html","html":"<section style=\"padding:16px;background-color:#ecf3ef\">区块</section>"},
    {"type":"p","text":"正文"},
    {"type":"interactive","effect":"gallery","pictures":["a","b"]}
  ],
  "assets":{"a":{"path":"./a.png"},"b":{"path":"./b.png"}}
}
```

`--json` 和标准输入路径相对当前目录解析。MCP 使用绝对路径，不依赖调用进程的工作目录。CLI 成功结果封装在 `data` 中。

## 读取与预览

```sh
"$PAPERSAIL" get_article --json '{"id":"稿件ID"}'
"$PAPERSAIL" validate_article --json '{"id":"稿件ID"}'
"$PAPERSAIL" preview_article --json '{"id":"稿件ID","view":"body","width":390,"offset":0}' --out ./preview-390-0.png
```

`--out` 仅用于 PNG 预览，已有同名文件会被覆盖。下一段从返回的 `data.nextOffset` 开始，末段为 `null`。其他写入参数见 [SKILL.md](../SKILL.md)。

## 读取选区和试排

```sh
"$PAPERSAIL" get_selection --json '{}'
"$PAPERSAIL" propose_layouts --file ./variants.json
"$PAPERSAIL" preview_article --json '{"id":"稿件ID","revision":"版本","proposalId":"方案组ID","variant":1}' --out ./selection-1.png
```

参数文件见[选区接口](selection.md)。只将候选版式交给当前编辑器，确认应用由用户操作。

## MCP 启动参数

在纸帆「AI 连接」选择对应应用，自动连接或展开手动设置。不同连接使用独立启动参数，请使用该应用对应的配置。重启连接器或重开应用再新建会话。仅查询工具清单不会完成验证，需要从对应连接调用 `get_capabilities`。

### 讲座样刊

参数见[样刊接口](samples.md)。试排输出本地 PNG。

```sh
"$PAPERSAIL" list_templates --json '{"sampleId":"card"}'
"$PAPERSAIL" preview_sample --json '{"sampleId":"card","width":390}' --out ./sample.png
```
