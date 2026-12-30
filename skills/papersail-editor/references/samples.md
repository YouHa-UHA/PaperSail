# 单人讲座样刊

先查 `get_capabilities`。本机列出 `preview_sample`、`save_sample` 时可试排和另存。所有 ID 都属于当前纸帆稿件库。

## 查询

- `list_templates({})` 返回讲座字段、可用样刊、默认 ID、章节和模块选项。传 `{"sampleId":"card"}` 还会得到 `selected.design` 和 `selected.slotFields`。设计中没有原稿正文、图片和署名文字。
- 手动另存和工具另存的样刊共用同一个列表。`samples[].autoFields`（如有）按组件顺序列出自动填入的来源。以 `list_templates({sampleId})` 的 `selected.design` 和 `selected.slotFields` 为准。用户另存后按新 ID 查询。修改可用原 ID 加局部设计参数试排和另存，随后用返回的新 ID 在稿件库继续调整。原样刊和默认选择保留。
- `list_components({})` 返回组件 ID、字段、字体与间距范围。样刊只复用 `sampleDesign.presets` 内的排版组件。每个位置可设 `section`、`preset`、`at`、`color`。最多 20 个，按数组顺序从 0 编号。`at` 默认为 -1（章末），0 表示章首，正数表示前面的普通块数。省略 `slots` 沿用原位置，传数组整组替换，空数组清空。
- 可从 `sampleId` 开始，也可用讲座稿的 `id`、最新 `revision` 提取设计。两种来源互斥。都省略时从 `brief` 开始。普通文章、不能拆分的 HTML、缺失日程或主讲人卡片的稿件无法提取。改版式可部分传入 `design.appearance` 和 `design.style`。切换 `layout` 会重置章节和模块外观，显式传参优先。指定 `order` 需要完整排列五章。

## 从资料自动填入

先查 `list_templates` 的 `sampleDesign.bindings`。指定 `slots[].bind` 后，位置按该资料所属章节确定。未绑定的组件仍沿用原位置，接受本期文字。可用组合见运行端。以下为一组设计参数。

```json
{"design":{"layout":"card","slots":[{"preset":"quote","section":"intro","bind":"intro"},{"preset":"timeline","section":"outline","bind":"agenda"},{"preset":"notice","section":"registration","bind":"registration"},{"preset":"credits","section":"signature","bind":"organizer"}]}}
```

- `intro` 使用活动介绍。`agenda` 提取介绍中独占一行的时间和事项，如 `09:00｜签到`。支持 `09:00–09:30｜事项`。其余行保留在介绍中。`outline` 单独读取手填或 AI 的两列分享内容。
- `schedule` 使用内置日期卡和地点。`speaker` 使用主讲人姓名、原照及简介。二者保留原生编辑和封面更新。单独绑定 `bio` 可将简介放入文字组件。
- `registration` 使用参与说明或报名链接，报名二维码始终沿用独立图片。`organizer` 取主办部门。每种来源只能绑定一次，`speaker` 与 `bio` 互斥。
- 回读时带 `bind` 的位置由资料填入，勿再传对应的 `slotValues`。没有资料就略过。流程或分享内容超过 50 行、超出组件长度或格式不支持时，原资料保留在正文中。只用已提供的资料。

## 试排与另存

用 `preview_sample` 查看虚构资料的本地 PNG，返回的 `design` 可原样提交。只试排不写库。

```json
{"design":{"layout":"card","order":["schedule","intro","speaker","outline","registration"],"appearance":{"divider":"dots","portrait":"left"},"style":{"color":"#16665E","size":16},"slots":[{"preset":"quote","section":"intro"}]},"width":390}
```

试排真实资料时，另传 `fields`、`assets` 和可选的 `slotValues`，格式同下方起稿参数。可用 `view` 切换 body、wide、square。只传已有 `sampleId` 直接预览会显示其固定署名。提取设计或调整样式不会继承署名。若要用原稿内容看另一种排法，调用 `preview_article` 并传 `id`、`revision`、`sampleId`。

使用者要求保留样刊时，用 `save_sample` 传 `requestId`、`name` 以及设计或来源。只按明确要求另传 `signature`。本期文字、图片、预览参数均不传入。始终另存，不覆盖同名样刊，不切换默认项。新操作换唯一请求号，重试保持原参数。如果重试返回 `available:false`，说明先前创建的样刊已移除。来源版本冲突时重新读取和确认。

```json
{"requestId":"sample-001","name":"示例版式","design":{"layout":"card","slots":[{"preset":"quote","section":"intro"}]}}
```

## 用本期资料起稿

用返回的 `sampleId` 查询 `list_templates`。按 `selected.slotFields` 的编号和字段名填写 `slotValues`，与 `fields` 分开。未填的文字组件自动略过，留白分隔除外。图像键指向本地原图。替换示例占位后调用 `create_article`。

```json
{"requestId":"issue-001","template":"lecture","sampleId":"返回的样刊ID","assets":{"person":{"path":"/绝对路径/照片.jpg"}},"fields":{"topic":"原题","speaker":"姓名","date":"日期","time":"时间","photo":"person"},"slotValues":{"0":{"text":"本期文字","source":"出处"}}}
```

用 `get_article` 回读，`validate_article` 检查技术兼容性，`preview_article` 看本地正文与双封面。
