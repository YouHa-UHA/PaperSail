"""Assemble an offline Windows x64 client with the same application files as macOS."""
import argparse
import hashlib
import importlib.util
from pathlib import Path
import shutil
import subprocess
import sys
from zipfile import ZipFile
from pe import brand

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
ICON = ROOT / 'brand/PaperSail.ico'
# https://github.com/electron/electron/releases/download/v45.7.0/SHASUMS256.txt
ELECTRON_SHA256 = '911cf1d9f6f0af55971f53a3e316b5c22706eaba6c54095f976446932c3cfd82'


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def assemble(runtime, app):
    if digest(runtime) != ELECTRON_SHA256:
        raise SystemExit('Expected the official electron-v45.7.0-win32-x64.zip')
    if app.exists():
        raise SystemExit('Use a new directory for --out')
    spec = importlib.util.spec_from_file_location('desktop_build', ROOT / 'desktop/build.py')
    common = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(common)
    app.mkdir(parents=True)
    with ZipFile(runtime) as archive:
        for entry in archive.infolist():
            if entry.filename != 'resources/default_app.asar':
                archive.extract(entry, app)
    exe = app / 'PaperSail.exe'
    (app / 'electron.exe').rename(exe)
    version = common.package_sources(app / 'resources')
    ui = app / 'resources/app'
    desktop = ui / 'desktop'
    (desktop / 'papersail').unlink()  # Mac shell launcher
    common.copy_named(ROOT / 'desktop', desktop, ['windows.cjs', 'windows.css', 'update-windows.cjs'])
    common.copy_named(ROOT, ui, ['editor/THIRD_PARTY_NOTICES.txt'])
    html = ui / 'extension/index.html'
    source = html.read_text(encoding='utf-8')
    if source.count('../desktop/client.js') != 1 or source.count('</head>') != 1:
        raise ValueError('Invalid desktop workspace')
    html.write_text(source.replace('</head>', '  <link rel="stylesheet" href="../desktop/windows.css">\n</head>'),
                    encoding='utf-8', newline='\n')
    brand(exe, ICON, version)
    subprocess.run([sys.executable, HERE / 'ai/build.py', app, '--icon', ICON], check=True)
    for filename in ['LICENSE', 'LICENSES.chromium.html', 'resources/app/LICENSE', 'resources/app/NOTICE',
                     'resources/app/ASSETS.md', 'resources/app/THIRD_PARTY_NOTICES.md',
                     'resources/app/licenses/CC-BY-4.0.txt', 'resources/app/licenses/CC0-1.0.txt']:
        if not (app / filename).stat().st_size:
            raise ValueError(filename)
    print('Assembled PaperSail', version, 'win32-x64')
    return version


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--runtime', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--setup', type=Path, help='Also create the current-user installer here')
    args = parser.parse_args()
    ver = assemble(args.runtime.resolve(strict=True), args.out.resolve())
    if args.setup:
        subprocess.run([sys.executable, HERE / 'installer/build.py', args.out, args.setup, ver, '--icon', ICON],
                       check=True)
