# 光标、选区与局部试排

仅在运行端的 `get_capabilities` 同时列出 `get_selection` 和 `propose_layouts` 时使用。连接范围仍为本地稿件库。试排不读取微信页面，不更改原稿、不切换文章、不代替编辑应用方案。

## 读取目标

1. 使用者在纸帆编辑器中选定内容，或把光标放入目标区块。等本机保存完成。
2. 调用 `get_selection`，参数为 `{}`。返回 `id`、`revision`、按原文排列的 `blockIds` 和对应的 `blocks`。有文字选区时还可返回 `selectedText`。没有选区时以当前区块为准。处于稿件库、微信后台或尚未保存时不能读取。
3. **排版作用于完整区块。** 选中半句话只能定位所处段落。若使用者希望只改字词，不可把方案当作字符级改动。

## 交给编辑试排

把刚才的 `id`、`revision`、`blockIds` 原样交给 `propose_layouts`，另给唯一 `requestId`。一次最多 100 个区块、1–3 份有独立名称的方案。每份方案从原稿开始，只列要改的区块。一个方案内同一区块只可出现一次。

例如选中一个普通段落和一个已有组图时，可用下列参数结构。所有 ID、版本、素材键都用实际回读值替换。

```json
{
  "id":"article-id",
  "revision":"saved-revision",
  "requestId":"unique-request-id",
  "blockIds":["paragraph-id","album-id"],
  "variants":[
    {"name":"段落间距","changes":[
      {"blockId":"paragraph-id","custom":{"gap":20,"line":1.95}}
    ]},
    {"name":"引言与组图","changes":[
      {"blockId":"paragraph-id","type":"quote","center":true},
      {"blockId":"album-id","effect":"gallery","pictures":["b","a","c"]}
    ]}
  ]
}
```

- 原生文字块支持 `type` 在 `p`、`h2`、`h3`、`quote` 间切换，`center`、`right` 互斥。段落 `p` 可传 `custom`，范围以 `list_components.style` 为准。文字和已有行内标记保留。
- 文字和单图可传 `decoration` 对象。只提交修改项，传 `null` 清除该区块的 `decoration`，独立的 `custom` 仍保留。按 `list_components.style.trialDecoration` 返回的能力选择字段。
- 文字可用字号 `size` 12–40、字距 `tracking` 0–8、字体 `face`（sans、song）、文字颜色 `color` 和 `rule`（plain、bar、side、framed、tint）。单图可用 `width` 30–100 的百分数和 `radius` 0–48。二者都可用段后间距 `gap` 0–60。距离与字号单位为 px。
- 纸帆 3 的文字试排支持装饰色 `accent`、字重 `weight`（400、500、600、700、800）、段前间距 `before` 0–60 和居中短线 `rule:"bookends"`。颜色使用 `#RRGGBB`。例如 `{"blockId":"heading-id","decoration":{"rule":"side","accent":"#A4533B","color":"#182727","weight":700,"before":16,"gap":8}}`。这些参数只改变排版。
- 连续选中多个独立的图片区块时，方案可使用 `{"name":"调换图片","imageOrder":["img2","img1"],"changes":[]}`。按区块 ID 给出完整顺序，不使用素材键。照片与各自的图注、裁切、原图同步移动。
- 可编辑的 `layout` 组件可改 `color`，格式为 `#RRGGBB`。原字段和组件类型保留。
- 正式 `interactive` 组图可改 `effect` 和 `pictures`。效果必须在 `list_components.effects` 内。照片只能在原组中重新排列，包括原有的重复项。
- 任一方案无效则整次拒绝。不能在试排中插入、删除或覆写文字、HTML、图片文件和封面。
- 若返回 `saved:false`，表示方案仅在工作台待选。未应用前原文与版本号均不变。请等待用户处理，不要再调用 `update_article` 把方案直接写回。

## 连续单图试排

选区全为单图时，先检查 `get_selection` 返回的 `imageSelection`。若缺少此项，旧版本不能通过 `imageEffect` 合组。

- `canReorder:true` 允许按 `imageOrder` 重排。用选中单图的全部区块 ID 各一次，即使原稿多次使用同一张照片也要保留每个位置。省略 `imageEffect` 时仍是独立单图。
- `canGroup:true` 允许另传 `imageEffect` 和 `changes:[]`，将全部选中图片试排成一个可编辑组图。效果取自 `list_components.effects[].id`。省略 `imageOrder` 则沿用原顺序。
- 能力为 `false` 时查看 `reason`。图注、裁切和独立设置可能无法一并合入组图，此时保留单图及其数据。不可通过清空设置、删块或重建来绕过限制。

下例为六张照片的三份备选，可按需求改变照片数量、顺序、效果和方案数。顶层 `blockIds` 始终使用读取到的原始顺序。

```json
{
  "id":"article-id",
  "revision":"saved-revision",
  "requestId":"unique-request-id",
  "blockIds":["a","b","c","d","e","f"],
  "variants":[
    {"name":"双栏","changes":[],"imageEffect":"magazine"},
    {"name":"横滑","changes":[],"imageEffect":"gallery","imageOrder":["c","a","b","d","f","e"]},
    {"name":"保留单图","changes":[],"imageOrder":["f","a","b","c","d","e"]}
  ]
}
```

编辑可在原文中切换候选，点按或按住「看原稿」对照，再应用或取消。合组后原素材仍在，可点组图继续调整，也可撤销。再次修改前用 `get_article` 读最新区块和版本，再按现有 `interactive` 组图处理。

## 本地渲染与变更处理

取返回的 `proposalId` 和 `variants[].variant`，编号从 1 开始。调用 `preview_article` 取得所选部分的 PNG。此方式只支持正文，不可与封面视图、样刊或时间栏排序参数混用。

```json
{"id":"article-id","revision":"saved-revision","proposalId":"proposal-id","variant":1,"width":390,"offset":0}
```

局部预览与全文预览都在客户端离线渲染。CLI 可用 `--out` 保存，MCP 在结果中返回图片。只保留最新一组待选方案。方案关闭、改稿、切换稿件或客户端重启后应重读选区。旧版本不能覆盖手改。重试同一次操作时原样复用 `requestId`。短期内收到 `replayed:true` 不会再次弹出方案，`available:false` 表示该组已不可用。
