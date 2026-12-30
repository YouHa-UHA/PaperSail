# 个人组件

仅在运行端列出 `save_component` 时使用。个人组件在本机「我的组件」中管理，和编辑器使用相同的保存与展开方式。

## 从稿件保存设计

先用 `get_selection` 或 `get_article` 获取稿件版本和区块 ID。使用 `save_component` 提交以下参数，示例标识替换为实际值。

```json
{
  "id":"article-id",
  "revision":"saved-revision",
  "requestId":"unique-request-id",
  "name":"介绍与组图",
  "blockIds":["block-id-1","block-id-2","block-id-3"]
}
```

- `blockIds` 必须是同一篇已保存稿件中的 1–12 个连续区块，顺序和原文一致。支持原生文字、单图、人物卡、正式组图及可编辑的排版组件。排版效果和版式跟随保存的设计。自由 HTML、缺图占位和实验组图不参与。
- 保存时间轴、编号章节、重点卡片、人物名片或图文特写时，请选全组合需要的文字和图片。可复用的组合在 `slots[].arrangement` 中带有类型和从 1 开始的临时组号。使用时只需填新字段，客户端会给每个组合生成独立标识。
- 名称为 1–30 字，重名不覆盖。保存后返回 `partId`、`name`、布局 `slots` 与各位置接受的字段 `inputs`。不复制原稿文字、署名、图片、图注和原 HTML。请在 `requestId` 中使用独立操作编号，不嵌入正文或个人信息。
- 重试同一保存请求时使用相同参数和 `requestId`。成功保存的设计可从已连接的 `list_components.personal` 查找。未连接的查询不显示个人内容。

## 在新稿使用

在 `create_article.blocks` 里提供 `type:"part"`，`items` 和 `inputs` 的数量及位置必须相同。例如三个位置依次为普通文字、引文组件和组图时，可提交以下区块。

```json
{
  "type":"part",
  "partId":"component-id",
  "items":[
    {"text":"本期文字"},
    {"values":{"text":"本期引文","source":"本期出处"}},
    {"text":"本期图注","pictures":["a","b"]}
  ]
}
```

- 原生文字用 `text`。单图或人物卡用 `asset`，组图用 `pictures`，后两类都可附带 `text`。填写本稿已有或本次提交的素材键。
- 排版组件用 `values`，字段见该位置的 `inputs[].values` 和 `list_components.layouts`。无需重复提交名称、预设、颜色或字段绑定。
- 插入已有稿时，将上述对象填入 `update_article` 的 `changes[].block`，指定 `op:"insert"` 和 `afterId`。个人组件不能直接替换单个旧块。若有字段、图片或位置错误，整个请求均不会写入。
- 填入后展开成有独立 ID 的可编辑正文块，继续局部修改请使用回读后的区块 ID。用户删除个人组件不会改变已生成的稿件。
