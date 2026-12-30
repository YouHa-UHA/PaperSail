"""Build a self-contained per-user Windows installer from the public desktop image."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

HERE = Path(__file__).resolve().parent
ICON = HERE.parents[1] / 'brand' / 'PaperSail.ico'
CSC = Path(os.environ.get('WINDIR', r'C:\Windows')) / 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
MANIFEST = 'PaperSailPublic.sha256'
UNINSTALL = 'Uninstall.exe'


def compile_cs(folder, output, files, icon, *flags):
    args = [CSC, '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/debug-',
            '/codepage:65001', '/win32manifest:' + str(HERE / 'app.manifest'),
            '/win32icon:' + str(icon), '/out:' + output,
            '/reference:System.IO.Compression.dll', '/reference:System.Windows.Forms.dll']
    subprocess.run([*args, *flags, *files], cwd=folder, check=True)


def digest(p):
    with p.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def add(z, name, content):
    item = ZipInfo(name)
    item.create_system = 0
    item.compress_type = ZIP_DEFLATED
    h = hashlib.sha256()
    with z.open(item, 'w') as out:
        if isinstance(content, bytes):
            out.write(content)
            h.update(content)
        else:
            with content.open('rb') as source:
                for chunk in iter(lambda: source.read(1024 * 1024), b''):
                    out.write(chunk)
                    h.update(chunk)
    return h.hexdigest()


def build(app_dir, output_dir, version, icon=None):
    root = Path(app_dir) / 'resources/app'
    info = json.loads((root / 'package.json').read_text(encoding='utf-8'))
    if (info.get('channel'), info.get('connector'), info.get('version')) != ('public', 'papersail_public', version):
        raise ValueError('The installer accepts only a matching public desktop build')
    for required in ['LICENSE', 'NOTICE', 'ASSETS.md', 'THIRD_PARTY_NOTICES.md',
                     'licenses/CC0-1.0.txt', 'licenses/CC-BY-4.0.txt']:
        if not (root / required).stat().st_size:
            raise ValueError('Missing component: ' + required)
    return _wrap(app_dir, output_dir, version, icon)


def _wrap(app_dir, output_dir, version, icon=None):
    app = Path(app_dir).resolve(strict=True)
    dest = Path(output_dir).resolve()
    icon = Path(icon or ICON).resolve(strict=True)
    if not re.fullmatch(r'(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){2}', version, re.ASCII):
        raise ValueError('Expected release version x.y.z')
    if app == dest or app in dest.parents:
        raise ValueError('Keep the installer outside the application image')
    if not (app / 'PaperSail.exe').is_file():
        raise FileNotFoundError(app / 'PaperSail.exe')
    items = {}
    for path in sorted(app.rglob('*')):
        if path.is_symlink() or path.is_junction():
            raise ValueError('Links may not be packaged: ' + path.name)
        if path.is_file():
            items[path.relative_to(app).as_posix()] = path
    names = [p.casefold() for p in [*items, UNINSTALL, MANIFEST]]
    if len(names) != len(set(names)):
        raise ValueError('Duplicate or reserved installer filename')
    dest.mkdir(parents=True, exist_ok=True)
    target = dest / ('PaperSail-' + version + '-Setup-x64.exe')
    with tempfile.TemporaryDirectory(prefix='ps-setup-', dir=dest) as td:
        folder = Path(td)
        source = (HERE / 'Installer.cs').read_text(encoding='utf-8').replace('@VERSION@', version)
        uninstaller = folder / UNINSTALL
        code = folder / 'Compiled.cs'
        code.write_text(source, encoding='utf-8', newline='\n')
        compile_cs(folder, uninstaller.name, [code.name], icon, '/define:UNINSTALL')
        items[UNINSTALL] = uninstaller
        archive = folder / 'app.zip'
        with ZipFile(archive, 'w', compression=ZIP_DEFLATED, allowZip64=False) as z:
            lines = ['PaperSailPublic ' + version]
            for name, content in sorted(items.items()):
                lines.append(add(z, name, content) + '  ' + name)
            manifest = add(z, MANIFEST, ('\n'.join(lines) + '\n').encode('utf-8'))
        code.write_text(source.replace('@ARCHIVE@', digest(archive)).replace('@MANIFEST@', manifest),
                        encoding='utf-8', newline='\n')
        compile_cs(folder, 'Setup.exe', [code.name], icon, '/resource:app.zip,Payload')
        os.replace(folder / 'Setup.exe', target)
    return target


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('app_dir', type=Path)
    parser.add_argument('output_dir', type=Path)
    parser.add_argument('version')
    parser.add_argument('--icon', type=Path)
    setup = build(**vars(parser.parse_args()))
    print(digest(setup), setup.name)
