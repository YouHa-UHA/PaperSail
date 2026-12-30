"""Build PaperSail's public Windows CLI and local IPC helper."""
import argparse
import json
import os
import re
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory

SOURCE = Path(__file__).resolve().parent


def build(app_dir, icon=None):
    app = Path(app_dir).resolve()
    desktop = app / 'resources' / 'app' / 'desktop'
    launcher = app / 'bin' / 'papersail.exe'
    launcher.parent.mkdir(parents=True, exist_ok=True)
    desktop.mkdir(parents=True, exist_ok=True)
    compiler = Path(os.environ['SystemRoot']) / 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    args = [str(compiler), '/nologo', '/codepage:65001', '/target:exe', '/optimize+',
            '/platform:x64', '/reference:System.Security.dll', '/out:' + str(launcher)]
    if icon:
        args.append('/win32icon:' + str(Path(icon).resolve()))
    package = SOURCE.parents[1] / 'desktop' / 'package.json'
    version = json.loads(package.read_text(encoding='utf-8'))['version']
    if not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', version):
        raise ValueError('Expected a dotted numeric desktop version')
    with TemporaryDirectory(prefix='ps-cli-') as folder:
        source = Path(folder) / 'Launcher.cs'
        text = (SOURCE / 'Launcher.cs').read_text(encoding='utf-8')
        source.write_text(text.replace('@VERSION@', version), encoding='utf-8')
        subprocess.run([*args, str(source)], check=True)
    shutil.copyfile(SOURCE / 'platform.cjs', desktop / 'windows-ai.cjs')
    return launcher


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('app_dir')
    parser.add_argument('--icon')
    options = parser.parse_args()
    print(build(options.app_dir, options.icon))
