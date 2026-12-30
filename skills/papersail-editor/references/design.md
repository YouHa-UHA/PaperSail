# 纸帆 1.2 · 区块与效果

随应用提供的离线示例库 `gallery.html` 在构建时生成，提供下表的代码与演示。每个文件相互独立。运行中的客户端可能与技能包版本不同，以 `get_capabilities` 返回值为准。

## 区块参数

| type | 输入 | 渲染 |
| --- | --- | --- |
| `p`、`h2`、`h3`、`quote` | `text`、可选 `center`、`right`、`custom` | 原生文本区块 |
| `image`、`profile` | `asset`、可选 `text` | 单图、图文卡片 |
| `layout` | `preset`、`values`、可选 `color` | 可在正文中重新打开表单的排版组件 |
| `html` | `html` | 一段受支持的 HTML |
| `interactive` | `effect`、`pictures`、可选 `text` | 组图与可选标题 |

`create_article.blocks` 接收多个区块。把 HTML 文件的内容放入 `{"type":"html","html":"…"}`。JSON 文件已是单个区块对象，可直接放入数组。对已有稿件追加时用 `update_article.changes` 中的 `{"op":"insert","afterId":"前一区块ID","block":{…}}`。插入开头用 `afterId:null`。

## 全局样式

`style` 作用于原生区块。HTML 的内联样式单独保留。只提交改动字段。

| 字段 | 参数 |
| --- | --- |
| `theme` | `classic` 学术蓝、`essay` 人文志、`event` 青松集。切换时采用对应默认色，同次传入 `color` 可覆盖 |
| `face` | `sans` 系统字体、`song` 宋体。省略时保留原有设置，未设置时跟随主题 |
| `color` | `#RRGGBB` |
| `size` | 13–22 px，整数 |
| `line` | 1.3–2.5 倍，步长 0.05 |
| `gap` | 0–40 px，步长 2 |
| `inset` | 0–32 px，步长 2 |
| `indent` | 布尔值，true 开启普通段落首行两字缩进 |

## 局部样式

- `center` 和 `right` 是布尔值，分别表示居中和右对齐，不能同时为真。两者都传 `false` 可清除对齐覆盖。
- `custom` 可包含 `size`、`line`、`gap`、`indent`，取值范围与全文相同。仅在 `p` 生效，转换到其他文字类型时保留设置。省略的项沿用现值，`null` 清除整组局部设置。
- 新建区块示例 `{"type":"p","text":"段落","custom":{"gap":12,"indent":false}}`。已有区块局部修改示例 `{"blockId":"段落ID","custom":{"line":1.8}}`。修改文本会清除该区块的原行内标记，`rich` 为只读字段。

- 局部试排通过 `propose_layouts` 的 `variants[].changes[].decoration` 提交。文字可把装饰色和文本色分别设为 `accent` 和 `color`。参数与能力查询见[选区接口](selection.md)。该字段不用于直接改稿。

## 排版组件

用 `list_components.layouts` 查询当前应用实际开放的字段。每种组件的 `preset` 对应一个 ID，`values` 对应字段名称到文本的映射。每项最多 5000 字。颜色可在本组件中独立设置为 `#RRGGBB`。

| ID | 字段 |
| --- | --- |
| masthead | series、issue、title、subtitle |
| chapter | number、label、title |
| event | title、month、day、time、place |
| profile | badge、name、role、bio |
| quote | text、source |
| number | label、percent、note。percent 为 0 至 100 数字字符串，最多两位小数 |
| divider | text，可空 |
| timeline | title、rows |
| notice | label、title、text |
| credits | label、issue、rows |

rows 支持 1 至 50 行，每行用「｜」分开左右列。相同 preset 的原位替换保留省略的字段。创建示例 `{"type":"layout","preset":"chapter","values":{"number":"01","title":"章节标题"}}`。回读时按 type、preset、values 和 color 编辑，输出中的 html 为渲染结果。使用 html 替换会转为普通 HTML，没有字段表单。新排版组件未作微信真机验证。

## HTML 片段

用内联 CSS。常用属性包括字体、颜色、行高、字距、边距、边框、纯色背景、表格宽度和对齐方式。微信保存时可能丢失标签间的空白文本。固定间隙可用 `<span style="padding-left:1em">文本</span>`，HTML 首行缩进可用 `text-indent:2em`。本地清理器会移除外部样式表、自定义 SVG、脚本、定位、负边距和远程图片依赖。可用属性及导入提示参见能力查询和 `warnings`。以下示例为本机预览，微信保留情况需另行实测。

| 文件 | 可调参数 |
| --- | --- |
| [01 题头](../assets/01-masthead.html) | 背景色、字号、内边距、装饰圆直径 |
| [02 章节标题](../assets/02-chapter.html) | 编号列宽、字号、顶边框 |
| [03 日期与地点](../assets/03-event.html) | 日期列百分比、竖线颜色、单元格间距 |
| [04 图文卡片](../assets/04-profile.html) | 题签宽度、圆角与行高。题签也可替换为引用本地素材键的 img |
| [05 引用](../assets/05-quote.html) | 引号字号、段落行高、末行对齐 |
| [06 比例条](../assets/06-number.html) | 两个单元格的宽度总计 100%，数字文本独立于宽度 |
| [07 分隔](../assets/07-interlude.html) | 符号、间隙、上下边距 |
| [08 时间轴](../assets/08-timeline.html) | tr 行数、时间列宽、单元格内边距 |
| [09 信息区](../assets/09-registration.html) | 纯色背景、水平分隔线、文字颜色 |
| [10 双列尾部](../assets/10-credits.html) | 列宽、左右对齐、行距与标签间隔 |

## 组图

下列效果在既有微信手机样稿中通过。具体稿件的保存和播放效果仍取决于微信端。每个区块至少引用两张图，`pictures` 数组决定数量与顺序，`text` 设置组图标题。示例键 `a`、`b`、`c` 可替换为实际素材键。随包附带三个 720 × 420 px 测试图，路径在 `assets` 目录内。CLI 参数文件与测试图同目录时，示例映射为 `"assets":{"a":{"path":"a.png"},"b":{"path":"b.png"},"c":{"path":"c.png"}}`。MCP 改用本机绝对路径。

| 文件 | 行为与限制 |
| --- | --- |
| [11 点击展开](../assets/11-open.json) | 首图可点击一次，其余图片向下展开。重新载入恢复初态 |
| [12 左右滑动](../assets/12-gallery.json) | 横向滚动，单图宽度为容器的 90%，支持触摸和触控板 |
| [13 自动轮播](../assets/13-carousel.json) | 横移循环，周期为图片数乘以 4 秒，当前未开放速度参数 |
| [14 淡入淡出](../assets/14-fade.json) | 透明度交替，周期为图片数乘以 4 秒。不同比例图片按最大高度居中 |
| [15 双栏画册](../assets/15-magazine.json) | 首图通栏，后续两张并排，落单末图通栏 |
| [16 纵向原图](../assets/16-static.json) | 全部图片按原比例纵向排列，图间距 10 px |

效果由纸帆生成，导入预览页的 HTML 不能复现原生组图。已禁用效果和可替代项见 `get_capabilities.compatibility`。预览宽度 320–500 px，外层每侧有 16 px 空白。`layout.overflow` 标记横向溢出，可检查固定宽度、表格内边距与禁止换行设置。
