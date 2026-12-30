"""Exercise the actual setup in its per-run isolated namespace. Never target a real install."""
from argparse import ArgumentParser
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
from uuid import uuid4
import winreg

from build import _wrap, compile_cs, digest, HERE, ICON

# The two local test versions contain this small launch probe, not synthetic releases of the app.
PROBE = r'''
using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;
static class Probe {
    [STAThread]
    static int Main(string[] args) {
        string profile = Environment.GetEnvironmentVariable("PAPERSAIL_TEST_PROFILE");
        if (profile == null || !profile.Contains("PaperSailQA-")) return 2;
        if (args.Length == 3 && args[0] == "close") {
            using (var p = Process.GetProcessById(int.Parse(args[1]))) {
                if (!String.Equals(p.MainModule.FileName, args[2], StringComparison.OrdinalIgnoreCase)) return 3;
                if (!p.CloseMainWindow() || !p.WaitForExit(20000)) return 4;
            }
            return 0;
        }
        // This fixture is installed at the verified old executable's location.
        // The Python observer obtains an installer handle before we exit.
        if (args.Length == 5 && args[0] == "handoff") {
            string ticket = args[3], mode = args[4];
            string file = Path.Combine(profile, "update-ready-" + ticket);
            var setup = new ProcessStartInfo(args[1], "/quiet /test:" + args[2] +
                " /update:" + Process.GetCurrentProcess().Id + ":" + ticket);
            setup.UseShellExecute = false;
            var timer = Stopwatch.StartNew();
            using (var child = Process.Start(setup)) {
                while (!child.WaitForExit(50)) {
                    if (timer.Elapsed.TotalSeconds > 50) return 7;
                    if (!File.Exists(file) || mode == "timeout") continue;
                    if (File.ReadAllText(file) != child.Id.ToString()) return 8;
                    if (mode == "reject") return 9;
                    if (!File.Exists(file + ".observed"))
                        File.WriteAllText(file + ".observed", child.Id.ToString());
                    if (!File.Exists(file + ".go")) continue;
                    if (mode == "consume") File.Delete(file);
                    return 0;
                }
                return child.ExitCode;
            }
        }
#if FAIL
        return 17;
#else
        var f = new Form { ShowInTaskbar = true, Text = "PaperSail QA" };
        f.Shown += delegate {
            var nonce = args[0].Substring("--papersail-ready=".Length);
            File.WriteAllText(Path.Combine(profile,"ready-" + nonce),Process.GetCurrentProcess().Id.ToString());
        };
        Application.Run(f);
        return 0;
#endif
    }
}
'''


def verify(condition, step):
    if not condition:
        raise AssertionError(step)


def registration(key):
    try:
        handle = winreg.OpenKey(winreg.HKEY_CURRENT_USER, key)
    except FileNotFoundError:
        return None
    with handle:
        return dict(winreg.EnumValue(handle, i)[:2] for i in range(winreg.QueryInfoKey(handle)[1]))


def run(qa, nonce, setup):
    base = qa / '程序 文件'
    app = base / 'PaperSailPublic'
    binary = app / 'PaperSail.exe'
    uninstall = app / 'Uninstall.exe'
    profile = qa / '测试稿库'
    link = qa / '纸帆 3.lnk'
    pending = base / '.PaperSailPublic.pending'
    record = r'Software\PaperSailPublic\QA' + '\\' + nonce
    expected = '3.0.0' if setup is None else json_read_version(setup)
    profile.mkdir()
    local = qa / 'Local'
    roaming = qa / 'Roaming'
    local.mkdir()
    roaming.mkdir()
    env = dict(os.environ, PAPERSAIL_TEST_PROFILE=str(profile), HOME=str(qa), USERPROFILE=str(qa),
               APPDATA=str(roaming), LOCALAPPDATA=str(local))
    env.pop('ELECTRON_RUN_AS_NODE', None)
    env.pop('PAPERSAIL_SOCKET', None)
    env.pop('PAPERSAIL_HOME', None)
    (qa / 'Probe.cs').write_text(PROBE, encoding='utf-8')
    for label in ['ok', 'fail']:
        subdir = qa / label
        subdir.mkdir()
        compile_cs(subdir, 'PaperSail.exe', [str(qa / 'Probe.cs')], ICON, '/define:' + label.upper())
    low = _wrap(qa / 'ok', qa, '0.0.1')
    bad = _wrap(qa / 'fail', qa, '60000.0.0')
    verify(not app.exists() and not link.exists() and not registration(record), 'isolated namespace')
    if setup is None:
        setup = _wrap(qa / 'ok', qa, expected)
    checksum = digest(setup)
    marker = profile / 'preserve.bin'
    marker.write_bytes(os.urandom(8192))
    original = digest(marker)

    def execute(path, error=None):
        log = base / 'error.log'
        log.unlink(missing_ok=True)
        result = subprocess.run([path, '/quiet', '/test:' + nonce], env=env, cwd=qa,
                                timeout=105, check=False)
        message = log.read_text(encoding='utf-8-sig') if log.exists() else ''
        verify(result.returncode == (1 if error else 0), f'{path.name}: {result.returncode} {message}')
        if error:
            verify(error in message, message)
        verify(digest(marker) == original, 'profile changed')

    def stop():
        pid = (base / 'last-boot.pid').read_text(encoding='utf-8-sig')
        subprocess.run([qa / 'ok/PaperSail.exe', 'close', pid, binary], env=env, cwd=qa,
                       timeout=30, check=True)
        time.sleep(.6)

    def installed(version):
        reg = registration(record)
        verify(reg and reg['InstallLocation'] == str(app), 'registry isolation')
        verify(reg['DisplayVersion'] == version and f'"{uninstall}" /test:{nonce}' == reg['UninstallString'],
               'version and removal')
        verify(reg['ReleaseDigest'] == digest(app / 'PaperSailPublic.sha256'), 'manifest')
        verify(binary.is_file() and link.is_file() and not pending.exists(), 'app and shortcut')
        return reg

    def probe(mode):
        subprocess.run(['node', str(HERE / 'storage.cjs'), str(qa), mode], env=env,
                       cwd=HERE.parents[1], check=True, timeout=95)

    def remove():
        execute(uninstall)
        verify(not app.exists() and not link.exists() and registration(record) is None, 'uninstall')
        verify(marker.is_file() and not pending.exists(), 'profile retained')

    def handoff(package, mode='consume', error=None, sender=None):
        import _winapi
        ticket = uuid4().hex
        receipt = profile / ('update-ready-' + ticket)
        observed = receipt.with_suffix('.observed')
        log = base / 'error.log'
        log.unlink(missing_ok=True)
        before = registration(record)
        with subprocess.Popen([sender or binary, 'handoff', package, nonce, ticket, mode],
                              env=env, cwd=qa) as old:
            if mode in ('reject', 'timeout'):
                code = old.wait(timeout=60)
            else:
                deadline = time.monotonic() + 50
                while not observed.exists() and old.poll() is None and time.monotonic() < deadline:
                    time.sleep(.05)
                verify(observed.exists() and old.poll() is None, 'missing handoff signal')
                pid = int(receipt.read_text(encoding='ascii'))
                verify(registration(record) == before and not pending.exists(), 'premature replacement')
                handle = _winapi.OpenProcess(0x100000 | 0x1000, False, pid)  # synchronize + query limited
                try:
                    receipt.with_suffix('.go').touch()
                    verify(old.wait(timeout=10) == 0, 'client failed to hand off')
                    verify(_winapi.WaitForSingleObject(handle, 105000) == 0, 'installer did not finish')
                    code = _winapi.GetExitCodeProcess(handle)
                finally:
                    _winapi.CloseHandle(handle)
        message = log.read_text(encoding='utf-8-sig') if log.exists() else ''
        verify(code == (1 if error else 0), f'update {mode}: {code} {message}')
        if error:
            verify(error in message, message)
            verify(registration(record) == before, 'update failure altered registration')
        verify(not receipt.exists() and not receipt.with_suffix('.tmp').exists(), 'receipt leaked')
        verify(digest(marker) == original, 'update changed profile')

    # Use only the tiny test package for corruption, never change the approved installer.
    damaged = qa / 'tampered.exe'
    data = bytearray(low.read_bytes())
    data[data.index(b'PK\x03\x04') + 55] ^= 1
    damaged.write_bytes(data)
    execute(damaged, '安装包损坏')
    verify(not app.exists() and not registration(record), 'failed to block bad archive')
    print('PASS corrupted fixture rejected before installation', flush=True)

    execute(setup)
    installed(expected)
    execute(setup, '彻底退出')
    stop()
    print('PASS fresh install, receipt, current-user registration, shortcut, and busy refusal', flush=True)
    if setup.parent != qa:
        probe('seed')
    remove()
    print('PASS uninstall removes registration and shortcut, keeps isolated profile', flush=True)

    execute(low)
    lower = installed('0.0.1')
    stop()
    extra = app / '需要保留的资料.txt'
    extra.write_text('read only', encoding='utf-8')
    execute(low, '另有文件')
    verify(extra.read_text(encoding='utf-8') == 'read only', 'unknown file removed')
    extra.unlink()
    # Model a power cut exactly after the original folder was moved out.
    interrupted = uuid4().hex
    pending.write_text(interrupted + '\n' + lower['ReleaseDigest'] + '\n' + '0' * 64 + '\n',
                       encoding='ascii', newline='\n')
    app.rename(base / ('.PaperSailPublic-prior-' + interrupted))
    print('PASS unexpected file retained. Injected interruption before app replacement.', flush=True)
    execute(setup)
    reg = installed(expected)
    stop()
    old = {p.relative_to(app): digest(p) for p in app.rglob('*') if p.is_file()}
    if setup.parent != qa:
        probe('check')
    print('PASS interrupted install recovered, local lower version -> selected installer, data retained', flush=True)
    execute(low, '不能直接降级')
    execute(bad, '已恢复安装前状态')
    verify(installed(expected) == reg, 'registration changed on rollback')
    verify({p.relative_to(app): digest(p) for p in app.rglob('*') if p.is_file()} == old,
           'file mismatch on rollback')
    if setup.parent != qa:
        probe('check')
    print('PASS downgrade blocked, failed boot rolled back, complete program image restored', flush=True)
    remove()
    execute(setup)
    installed(expected)
    stop()
    if setup.parent != qa:
        probe('check')
    remove()
    verify(digest(setup) == checksum, 'installer changed')
    print('PASS reinstall, retained data and final clean uninstall. Setup SHA-256', checksum, flush=True)

    execute(low)
    # A real editor PID supplied by a different parent is not a valid handoff.
    claimed = (base / 'last-boot.pid').read_text(encoding='utf-8-sig')
    ticket = uuid4().hex
    request = f'/update:{claimed}:{ticket}'
    for target, args in [(setup, [request]), (setup, [request, request]),
                         (setup, ['/update:0:' + ticket]), (setup, ['/update:' + claimed + ':bad']),
                         (uninstall, [request])]:
        result = subprocess.run([target, '/quiet', '/test:' + nonce, *args], env=env, cwd=qa,
                                timeout=12, check=False)
        verify(result.returncode == 1, 'unexpected update argument accepted')
        verify(not (profile / ('update-ready-' + ticket)).exists(), 'spurious receipt')
        installed('0.0.1')
    stop()
    original_image = {p.relative_to(app): digest(p) for p in app.rglob('*') if p.is_file()}
    # A matching PID argument is not sufficient to stand in for the installed editor.
    handoff(setup, 'reject', '从已安装的纸帆', sender=qa / 'ok/PaperSail.exe')
    handoff(low, 'reject', '需要更高版本')
    handoff(setup, 'unconsumed', '未收到纸帆的退出确认')
    handoff(setup, 'timeout', '仍在运行')
    handoff(bad, 'consume', '已恢复安装前状态')
    installed('0.0.1')
    verify({p.relative_to(app): digest(p) for p in app.rglob('*') if p.is_file()} == original_image,
           'updated application image mismatch after rollback')
    handoff(setup)
    installed(expected)
    stop()
    if setup.parent != qa:
        probe('check')
    remove()
    verify(digest(setup) == checksum, 'installer changed by update')
    print('PASS update sender, version, receipt, bounded wait, rollback and installed upgrade', flush=True)


def json_read_version(setup):
    version = json.loads((HERE.parents[1] / 'desktop/package.json').read_text(encoding='utf-8'))['version']
    verify(setup.name == f'PaperSail-{version}-Setup-x64.exe', 'version')
    return version


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--setup', type=Path)
    group.add_argument('--fixture-only', action='store_true', help='test installer mechanics without the editor')
    options = parser.parse_args()
    ident = uuid4().hex
    qa = Path(tempfile.gettempdir()) / ('PaperSailQA-' + ident)
    qa.mkdir()
    print(('FIXTURE ONLY' if options.fixture_only else 'PACKAGED APP'), 'isolated run', ident, flush=True)
    run(qa, ident, options.setup.resolve(strict=True) if options.setup else None)
    shutil.rmtree(qa)
