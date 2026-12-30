#!/usr/bin/env python3
"""Package the local PaperSail desktop client for Apple Silicon using the macOS SDK tools."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import tempfile


DESKTOP = Path(__file__).resolve().parent
EDITOR = DESKTOP.parent / "extension"
ELECTRON_SHA256 = "6ccded869a1211225ae94258a0988429fe02aedbdafd979e09fb91c9445a01b3"
PACKAGE = json.loads((DESKTOP / "package.json").read_text(encoding="utf-8"))
BUNDLE_ID = "app.papersail.public"
APP_NAME = PACKAGE["productName"] + ".app"


def bundle_info(version):
    short = version.split("-")[0]
    # Electron looks up <CFBundleName> Helper.app. Keep this paired with the
    # internal executable and helper names, separate from the localized display name.
    return dict(CFBundleIdentifier=BUNDLE_ID, CFBundleDisplayName=PACKAGE["productName"],
                CFBundleName="PaperSail", CFBundleIconFile="PaperSail.icns",
                CFBundleShortVersionString=short, CFBundleVersion=short)


CLIENT_FILES = (
    "update-manifest.cjs", "update-public.cjs", "update-fetch.cjs", "updates.cjs", "update-desktop.cjs",
    "product.cjs", "public-profile.cjs", "connection-transaction.cjs", "wechat-session.cjs", "connections.cjs", "smol-toml.cjs", "smol-toml-LICENSE.txt", "access.cjs", "connection-center.cjs", "connection-center.js", "connection-center.css",
    "agent.cjs", "print.cjs", "papersail.cjs", "papersail", "main.cjs", "preload.cjs", "guest.cjs", "client.js", "client.css",
)


def run(*args):
    subprocess.run(args, check=True, stdout=subprocess.DEVNULL)


def unpack(runtime, staging):
    digest = hashlib.sha256()
    with runtime.open("rb") as data:
        for part in iter(lambda: data.read(1024 * 1024), b""):
            digest.update(part)
    if digest.hexdigest() != ELECTRON_SHA256:
        raise SystemExit("Expected the official Electron 45.7.0 darwin-arm64 archive. SHA256 mismatch.")
    run("ditto", "-x", "-k", runtime, staging)
    app = staging / APP_NAME
    (staging / "Electron.app").rename(app)
    return app


def app_icon(resources):
    # Use the approved multi-resolution artwork, including the 16 and 32 px variants.
    shutil.copyfile(DESKTOP.parent / "brand/PaperSail.icns", resources / "PaperSail.icns")


def copy_named(source, target, names):
    for name in names:
        origin = source / name
        if origin.resolve() != origin or not origin.is_file():
            raise ValueError("Missing or linked build input: " + name)
        dest = target / name
        dest.parent.mkdir(exist_ok=True, parents=True)
        shutil.copyfile(origin, dest)


def package_sources(resources):
    if not (EDITOR / "generated/papersail.js").is_file():
        raise SystemExit("Missing shared UI. Run npm run build first.")
    # Never pick up old photos left behind by a previous branch or extraction.
    manifest = json.loads((EDITOR.parent / "template-assets.json").read_text(encoding="utf-8"))
    for item in (EDITOR / "union").iterdir():
        if item.name == ".DS_Store":
            continue
        if not item.is_file() or item.is_symlink() or item.relative_to(EDITOR.parent).as_posix() not in manifest:
            raise ValueError("模板目录含未登记的文件，请清理工作副本后重试。")
    for name, digest in manifest.items():
        if hashlib.sha256((EDITOR.parent / name).read_bytes()).hexdigest() != digest:
            raise ValueError("请先核对模板资源 " + name)
    root = resources / "app"
    client = root / "desktop"
    client.mkdir(parents=True)
    copy_named(DESKTOP.parent, root, [
        "LICENSE", "NOTICE", "ASSETS.md", "THIRD_PARTY_NOTICES.md",
        "licenses/CC0-1.0.txt", "licenses/CC-BY-4.0.txt",
    ])
    shutil.copyfile(DESKTOP / "package.json", root / "package.json")
    for filename in CLIENT_FILES:
        shutil.copyfile(DESKTOP / filename, client / filename)

    (client / "papersail").chmod(0o755)
    copy_named(DESKTOP.parent / "skills/papersail-editor", client / "papersail-editor", ['SKILL.md', 'agents/openai.yaml', 'assets/01-masthead.html', 'assets/02-chapter.html', 'assets/03-event.html', 'assets/04-profile.html', 'assets/05-quote.html', 'assets/06-number.html', 'assets/07-interlude.html', 'assets/08-timeline.html', 'assets/09-registration.html', 'assets/10-credits.html', 'assets/11-open.json', 'assets/12-gallery.json', 'assets/13-carousel.json', 'assets/14-fade.json', 'assets/15-magazine.json', 'assets/16-static.json', 'assets/a.png', 'assets/b.png', 'assets/c.png', 'references/cli.md', 'references/design.md', 'references/gallery.html', 'references/parts.md', 'references/samples.md', 'references/selection.md'])
    # Electron's sandboxed preload cannot require arbitrary local scripts.
    guest = client / "guest.cjs"
    engine = (EDITOR / "lab-render.js").read_bytes() + b"\n;\n" + (EDITOR / "wechat.js").read_bytes()
    api = (EDITOR / "editor-api.js").read_bytes()
    guest.write_bytes(engine + b"\n;\n" + api + b"\n;\n" + guest.read_bytes())

    ui = root / "extension"
    copy_named(EDITOR, ui, ['agent-api.js', 'article.js', 'assets/128.png', 'assets/16.png', 'assets/32.png', 'assets/48.png', 'assets/icons.js', 'assets/lucide-license.txt', 'assets/prosemirror-license.txt', 'atelier.css', 'editorial.js', 'editorial.css', 'collection.js', 'components.css', 'components.js', 'context-writing.css', 'context-writing.js', 'cover-designer.css', 'cover-designer.js', 'cover-ui.js', 'cover.js', 'crop.css', 'crop.js', 'design-check.css', 'design-check.js', 'edition-design.js', 'edition-panel.js', 'editions.css', 'editions.js', 'editor-api.js', 'effects.js', 'files.js', 'generated/papersail.js', 'guide.css', 'guide.js', 'html-import.css', 'html-import.js', 'index.html', 'intake.css', 'intake.js', 'lab-render.js', 'lab-report.css', 'lab-report.js', 'lab.css', 'lab.js', 'layouts.js', 'lecture-covers.js', 'lecture.css', 'lecture.js', 'library.js', 'parts.css', 'parts.js', 'photo-layout.js', 'print.html', 'sample.js', 'selection.js', 'shelf.css', 'shelf.js', 'showcase.js', 'studio.css', 'studio.js', 'transform.css', 'transform.js', 'union-sample.js', 'union/isle-1-0-preview.jpg', 'union/isle-1-0.png', 'union/isle-1-1-preview.jpg', 'union/isle-1-1.png', 'union/isle-1-2-preview.jpg', 'union/isle-1-2.png', 'union/isle-1-3-preview.jpg', 'union/isle-1-3.png', 'union/isle-1-4-preview.jpg', 'union/isle-1-4.png', 'union/isle-1-5-preview.jpg', 'union/isle-1-5.png', 'union/isle-2-0-preview.jpg', 'union/isle-2-0.png', 'union/isle-2-1-preview.jpg', 'union/isle-2-1.png', 'union/isle-2-2-preview.jpg', 'union/isle-2-2.png', 'union/isle-2-3-preview.jpg', 'union/isle-2-3.png', 'union/isle-2-4-preview.jpg', 'union/isle-2-4.png', 'union/isle-3-0-preview.jpg', 'union/isle-3-0.png', 'union/isle-3-1-preview.jpg', 'union/isle-3-1.png', 'union/isle-3-2-preview.jpg', 'union/isle-3-2.png', 'union/isle-3-3-preview.jpg', 'union/isle-3-3.png', 'union/isle-3-4-preview.jpg', 'union/isle-3-4.png', 'union/isle-4-0-preview.jpg', 'union/isle-4-0.png', 'union/isle-4-1-preview.jpg', 'union/isle-4-1.png', 'union/isle-4-2-preview.jpg', 'union/isle-4-2.png', 'union/isle-4-3-preview.jpg', 'union/isle-4-3.png', 'union/isle-4-4-preview.jpg', 'union/isle-4-4.png', 'union/isle-5-0-preview.jpg', 'union/isle-5-0.png', 'union/isle-5-1-preview.jpg', 'union/isle-5-1.png', 'union/isle-5-2-preview.jpg', 'union/isle-5-2.png', 'union/isle-5-3-preview.jpg', 'union/isle-5-3.png', 'union/isle-5-4-preview.jpg', 'union/isle-5-4.png', 'union/isle-6-0-preview.jpg', 'union/isle-6-0.png', 'union/isle-6-1-preview.jpg', 'union/isle-6-1.png', 'union/isle-6-2-preview.jpg', 'union/isle-6-2.png', 'union/isle-6-3-preview.jpg', 'union/isle-6-3.png', 'union/isle-6-4-preview.jpg', 'union/isle-6-4.png', 'union/isle-7-0-preview.jpg', 'union/isle-7-0.png', 'union/isle-7-1-preview.jpg', 'union/isle-7-1.png', 'union/isle-7-2-preview.jpg', 'union/isle-7-2.png', 'union/isle-7-3-preview.jpg', 'union/isle-7-3.png', 'union/isle-7-4-preview.jpg', 'union/isle-7-4.png', 'union/isle-8-0-preview.jpg', 'union/isle-8-0.png', 'union/isle-8-1-preview.jpg', 'union/isle-8-1.png', 'union/isle-8-2-preview.jpg', 'union/isle-8-2.png', 'union/papersail-a.png', 'union/papersail-b.png', 'union/papersail-c.png', 'vue-LICENSE.txt', 'wechat.js', 'workbench.css', 'workbench.js', 'workspace.css', 'workspace.js', 'writing.css', 'writing.js'])
    index = ui / "index.html"
    html = index.read_text(encoding="utf-8")
    if html.count('src="bridge.js"') != 1 or html.count("</head>") != 1:
        raise ValueError("Check desktop script and stylesheet injection points in extension/index.html")
    html = html.replace('src="bridge.js"', 'src="../desktop/client.js"')
    html = html.replace("</head>", '  <link rel="stylesheet" href="../desktop/client.css">\n</head>')
    html = html.replace("</head>", '  <link rel="stylesheet" href="../desktop/connection-center.css">\n'
                        '  <script defer src="../desktop/connection-center.js"></script>\n</head>')
    index.write_text(html, encoding="utf-8")
    # Fail before signing or wrapping an installer if a version bump reused old assets.
    run("node", DESKTOP.parent / "tools/check-generated.cjs", root)
    return PACKAGE["version"]


def configure(app, version, original="Electron"):
    contents = app / "Contents"
    info = contents / "Info.plist"
    metadata = plistlib.loads(info.read_bytes())
    metadata.pop("ElectronAsarIntegrity", None)
    metadata.update(
        CFBundleExecutable="PaperSail",
        **bundle_info(version),
        LSApplicationCategoryType="public.app-category.productivity", PaperSailLocalBuild=True,
    )
    info.write_bytes(plistlib.dumps(metadata))
    (contents / "MacOS" / original).rename(contents / "MacOS/PaperSail")
    for helper in (contents / "Frameworks").glob(original + " Helper*.app"):
        name = helper.stem.replace(original, "PaperSail", 1)
        executable = helper / "Contents/MacOS" / helper.stem
        executable.rename(executable.with_name(name))
        info = helper / "Contents/Info.plist"
        metadata = plistlib.loads(info.read_bytes())
        suffix = name.removeprefix("PaperSail Helper").strip(" ()").lower()
        metadata.update(CFBundleName=name, CFBundleExecutable=name,
                        CFBundleIdentifier=BUNDLE_ID + ".helper" + ("." + suffix if suffix else ""))
        info.write_bytes(plistlib.dumps(metadata))
        helper.rename(helper.with_name(name + ".app"))


def sign(app):
    # Sign nested libraries and helper bundles before sealing the outer bundle.
    frameworks = app / "Contents/Frameworks"
    targets = []
    for path in frameworks.rglob("*"):
        if path.is_symlink():
            continue
        if path.suffix in (".framework", ".app") or (path.is_file() and os.access(path, os.X_OK)):
            targets.append(path)
    for target in sorted(targets, key=lambda p: len(p.parts), reverse=True) + [app]:
        run("codesign", "--force", "--sign", "-", "--timestamp=none", target)
    run("codesign", "--verify", "--deep", "--strict", "--verbose=2", app)


def install(app, destination):
    if destination.is_symlink():
        raise SystemExit(f"Refusing to replace a symbolic link: {destination}")
    if not destination.exists():
        app.rename(destination)
        return
    info = destination / "Contents/Info.plist"
    previous = plistlib.loads(info.read_bytes()) if info.is_file() else {}
    if previous.get("CFBundleIdentifier") != BUNDLE_ID or previous.get("PaperSailLocalBuild") is not True:
        raise SystemExit(f"Refusing to replace an unrelated application: {destination}")
    backup = app.parent / "previous.app"
    destination.rename(backup)
    try:
        app.rename(destination)
    except BaseException:
        backup.rename(destination)
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runtime", type=Path, required=True)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    destination = args.out.resolve() / APP_NAME
    with tempfile.TemporaryDirectory(dir=destination.parent, prefix=".papersail-build-") as tmp:
        staging = Path(tmp)
        app = unpack(args.runtime.resolve(), staging)
        resources = app / "Contents/Resources"
        (resources / "default_app.asar").unlink()
        (resources / "electron.icns").unlink()
        for filename in ("LICENSE", "LICENSES.chromium.html"):
            shutil.copyfile(staging / filename, resources / filename)
        app_icon(resources)
        version = package_sources(resources)
        configure(app, version)
        sign(app)
        install(app, destination)
    print(destination)


if __name__ == "__main__":
    main()
