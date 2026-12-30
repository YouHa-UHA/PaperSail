# 从一篇样稿试起

在稿件库的更多菜单里选「浏览创作示例」。这些文字、人物与活动为演示设计。可以直接动手，改动后会保存个人副本。

![六篇示例的入口](../docs/media/gallery.png)

| 样稿 | 建议试一下 | 单独下载版式 |
| --- | --- | --- |
| 海岸观察课 | 修改一条图注，试一组左右滑动的照片 | [海岸](styles/coast.style.json) |
| 下班以后 | 让两个小标题采用相同的设计 | [人物](styles/last-ferry.style.json) |
| 潮汐与城市 | 换一场讲座的时间，核对摘要和两张封面 | [讲座](styles/lecture.style.json) |
| 这一年，我们在岛上 | 查看数字卡片和时间线在手机上的效果 | [年刊](styles/annual.style.json) |
| 岛屿手记 | 将两张照片对调，再为其中一张改取景 | [画册](styles/island.style.json) |
| 一封邀请函 | 替换活动信息，再检查封面短题 | [邀请](styles/invitation.style.json) |

下载 JSON 文件后，在稿件库更多菜单里选择「导入版式试排」。可以先看示例，再换成自己的文字。文件只含设计参数，图文卡片、栏目内容和原图都留在原稿里。完整样稿随客户端提供。

开发者在构建后运行 `node tools/examples.cjs` 可检查六篇的稿件包和版式。若需要重新导出，运行 `node tools/examples.cjs "/tmp/papersail-examples"`，这也会更新本目录下的版式参数。

只使用这六份版式参数，无需在自己的作品中署名。保留示例文字、插画或配套封面时，请参照[素材授权与署名示例](../ASSETS.md)。
