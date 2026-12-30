<p>
<picture>
  <source media="(max-width: 560px)" srcset="docs/media/github/front-mobile.jpg">
  <img src="docs/media/github/front.jpg" alt="纸帆 PaperSail，为公众号作者设计的开源图文编辑器。那只旧录音笔里，有一条可以闭着眼睛走完的回家路。选自《下班以后》第四期。">
</picture>
</p>

[初次使用](docs/start.md) · [样稿与版式](examples/README.md) · [连接 AI](docs/ai.md) · [English](README_EN.md)

**纸帆 3.0** 是一款为微信公众号作者设计的桌面编辑器。稿件保存在本机，写作和排版无需登录。

[下载纸帆](https://github.com/YouHa-UHA/PaperSail/releases)　·　[核对安装包](docs/install.md)　·　[检查更新](docs/updates.md)

- **Windows 11 x64**　下载以 `Setup-x64.exe` 结尾的文件。3.0.0 安装程序未签名，系统可能提示「未知发布者」。
- **Apple 芯片 Mac**　需要 macOS 13 或更高版本。下载以 `Mac-arm64.zip` 结尾的文件。3.0.0 未经 Apple 公证，首次打开可能被拦截。

## 关于纸帆

一本杂志读久了，有时只看题头，就知道翻到了哪一栏。

做纸帆时，我们也在意这种熟悉感。

打开纸帆，在稿件库里选「浏览创作示例」。其中有一期人物手记，写的是渡口售票员程晚。我们就从这一期说起。

## 在原文中试排

点一下「一条看不见的路」旁的小画笔。给标题添一道侧线，或让它居中，两旁各留一截短线。上下几段文字都在眼前，标题和正文之间该留多少空白，也容易判断。

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/showcase/bookends-detail.jpg">
  <source media="(max-width: 560px)" srcset="docs/media/github/trial-mobile.gif">
  <img src="docs/media/github/trial.gif" alt="在《下班以后》原文中试排三种小标题，选中居中短线，再把它用到第二节。">
</picture>

只想改这一处，到这里就可以了。选「用于同级标题」，再看第二节「一段空白的七秒」。单独调整过的标题默认保留原样。

[查看完整工作台](docs/media/showcase/workbench.jpg)　·　[查看静态分步图](docs/start.md)

## 横版与方形封面

船在画面右侧。做方形封面时，把取景框往右移一些，帆船就能完整地留在画面里。横版的构图不受影响。

![同一幅渡口插画做成两张封面。左图宽高比为 2.35 比 1，右图为正方形。](docs/media/github/pair.jpg)

封面借用了这一期的题头「当船离开码头」。横版排成一行，方形在「当船」后换行。文章仍用原题。

[查看封面设计器](docs/media/showcase/covers.png)　·　[横版原图](docs/media/showcase/ferry-wide.jpg)　·　[方形原图](docs/media/showcase/ferry-square.jpg)

## 下一期《下班以后》

在稿件库找到第四期，选「用这篇的设计」，勾选「保留栏目题头」。

![左边是第四期，右边的新稿沿用砖红色题头，只保留栏目名称。](docs/media/github/series.jpg)

新稿的页首，还是「下班以后」。期号、正文、照片和封面都留在第四期。

如果只想借用其中一段，比如每期末尾的作者简介，可以在「插入」里选「存为组件」。下次从「我的组件」里找到它，换上照片和文字。

## 请 AI 试排一段引文

可以独自写完一篇稿，也可以[连接常用的 AI 工具](docs/ai.md)。选中一段引文，试着发出这样的请求。

> 保留引文原句，字号比正文小一号，段前、段后各留一行。请先给我看试排效果。

回到纸帆，看看它在上下文里的样子，再决定是否采用。

**连接权限**　选区指明这次要改的地方。授权后，外部工具可以访问整个本机稿件库，也可能将内容发送给模型服务。请只连接你信任的工具。

## 送往微信公众号

选择「带本稿去微信」，在内置浏览器登录。核对公众号和目标图文，确认后纸帆会上传配图并尝试填入内容。

请在微信里保存草稿，从草稿箱重新打开，用手机检查图片、封面和互动效果。最后由你在微信里发布。[兼容性与限制](docs/limits.md)

## 安装与开发

- **Windows 11 x64**　[构建与安装](docs/windows.md) · [升级与故障回退](windows/installer/README.md)
- **macOS · Apple 芯片**　[构建与测试](docs/build.md) · 本机构建使用临时签名，未经 Apple 公证。
- **本地资料**　换电脑前请导出可编辑副本。副本可能包含裁切范围外的原图。[数据与安全说明](SECURITY.md)

用浏览器打开源码中的 `docs/index.html`，可以离线试排小标题、读完六篇样稿，下载对应版式。编辑器的界面语言为简体中文。

[工程结构](docs/architecture.md) · [共同维护](docs/maintaining.md) · [贡献指南](CONTRIBUTING.md) · [验证清单](docs/testing.md) · [版本变化](CHANGELOG.md)

## 许可与素材

自有代码与技术文档采用 [Apache-2.0](LICENSE)，六份纯版式采用 CC0 1.0，样稿文字与插画采用 CC BY 4.0。品牌标识、首页卷首图和演示截图的使用范围见下方说明。使用纸帆不改变你自己作品的权利归属。

[素材范围及署名示例](ASSETS.md) · [项目声明](NOTICE) · [第三方声明](THIRD_PARTY_NOTICES.md)
