<p>
<picture>
  <source media="(max-width: 560px)" srcset="docs/media/github/front-mobile-en.jpg">
  <img src="docs/media/github/front-en.jpg" alt="PaperSail, an open-source editor for WeChat authors. “Somewhere on that old recorder is a route home I could walk with my eyes closed.” From After Work, issue 04.">
</picture>
</p>

[中文](README.md) · [Quick start](docs/start.md) · [Samples](examples/README.md) · [Build](docs/build.md)

**PaperSail 3.0** is a desktop editor for WeChat Official Accounts on Windows 11 x64 and Apple Silicon Macs. Drafts stay on your computer. You can write and design offline without an account. The interface and the linked guides are in Simplified Chinese.

[GitHub Releases](https://github.com/YouHa-UHA/PaperSail/releases) · [Installation and file checks](docs/install.md)

- **Windows 11 x64**　Choose the file ending in `Setup-x64.exe`. The 3.0.0 installer is unsigned. Windows may warn about an unknown publisher or block installation.
- **Apple Silicon, macOS 13 or later**　Choose the file ending in `Mac-arm64.zip`. The 3.0.0 build uses an ad hoc signature and has no Apple notarization. macOS may block the first launch.

Check the source and SHA-256 before opening. Keep your current app until you have opened the new version successfully. [Apple’s guidance](https://support.apple.com/en-us/102445)

PaperSail checks GitHub Releases once a day unless you turn this off in Settings. Downloads start only when you ask.

## About PaperSail

Read a magazine long enough and sometimes the heading alone tells you which column you’ve turned to.

We had that sense of recognition in mind when we made PaperSail. In the library, open *After Work*, a sample column. Its fourth issue follows Cheng Wan, a ticket clerk at the ferry terminal, on her way home.

## Try a heading in context

Click the brush next to the first section heading. Try a rule on the left, then a short line on either side. Keep the surrounding paragraphs in view while you judge the spacing.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/showcase/bookends-detail.jpg">
  <source media="(max-width: 560px)" srcset="docs/media/github/trial-mobile.gif">
  <img src="docs/media/github/trial.gif" alt="The brush previews three treatments for the first heading, then applies one to the second heading.">
</picture>

Keep the change local or apply it to headings at the same level. Individual overrides are preserved by default. [See the full workspace](docs/media/showcase/workbench.jpg)

## Two crops, two line breaks

The boat sits near the right edge. Move the square crop to keep the whole sail in frame. The wide cover stays put.

![A wide 2.35:1 cover next to a square cover, both exported from PaperSail.](docs/media/github/pair.jpg)

The short cover title fits on one line in the wide crop and breaks across two in the square. The article keeps its original title. [See the cover designer](docs/media/showcase/covers.png)

## The next issue

Choose “Use this design” on issue four and keep the column masthead. The new draft opens with *After Work* at the top. The issue number, text, photographs and covers stay with the previous draft.

![Issue four and a fresh draft with the same masthead.](docs/media/github/series.jpg)

You can also save a smaller piece, such as an author bio, as a reusable component.

## Optional AI tools

[Connect an assistant](docs/ai.md) through MCP or the local CLI. Select a quotation and ask for a preview before applying the change.

> Keep the quote verbatim. Set it one size smaller than the body text and leave a line above and below it.

A selection describes the task. A connected tool can access the entire local library and may send content to its model provider. Only connect tools you trust.

## Finish in WeChat

Check the account and the target article in the built-in browser. Confirming the transfer can upload images to WeChat and fill in the editor. Save the draft in WeChat, reopen it and check the phone preview before publishing it yourself. Changes to the web editor can affect formatting and interactive images. [Compatibility notes](docs/limits.md)

## Installation and development

- [Windows 11 x64 build and installation](docs/windows.md) · [Upgrade and recovery](windows/installer/README.md)
- [Apple Silicon build and tests](docs/build.md) · Local builds are ad hoc signed and have no Apple notarization.
- Back up editable copies before migrating. They may contain the full original image outside the crop. [Data and access](SECURITY.md)

Open `docs/index.html` in a browser to read the six Chinese sample articles offline and download their style files. The samples use fictional people and events.

[Architecture](docs/architecture.md) · [Contributing](CONTRIBUTING.md) · [Platform maintenance](docs/maintaining.md) · [Tests](docs/testing.md) · [Changes](CHANGELOG.md)

## Licensing

Original code and technical documentation use [Apache-2.0](LICENSE). The six style presets use CC0 1.0. Sample text and artwork use CC BY 4.0. Branding, homepage artwork and demo captures have separate terms. Using PaperSail does not change ownership of your work.

[Asset terms and credits](ASSETS.md) · [Project notice](NOTICE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
