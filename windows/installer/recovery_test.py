"""Windows setup fault injection. Compile disposable instrumented fixtures only."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from uuid import uuid4
import winreg

import build
from test import PROBE, registration

CUT = 86
ID = 'PaperSailPublic'


def instruments(source):
    """Terminate without unwinding. Never add a test switch to a shipped installer."""
    def replace(before, after):
        nonlocal source
        if source.count(before) != 1:
            raise ValueError('Review interruption point: ' + before)
        source = source.replace(before, after)

    def after(line, name):
        replace(line, line + f' Cut("{name}");')

    replace('static bool quiet;', '''static bool quiet;
    static bool Requested(string name) {
        return testId != null && Environment.GetEnvironmentVariable("QA_STOP") == name;
    }
    static void Cut(string name) { if (Requested(name)) Environment.Exit(86); }''')
    replace('f.Write(data, 0, data.Length);', '''if (Requested("half")) {
                    f.Write(data, 0, data.Length / 2);
                    f.Flush(true);
                    Environment.Exit(86);
                }
                f.Write(data, 0, data.Length);''')
    after('entry.SetValue("InstallLocation", app);', 'location')
    after('Relocate(app, staged, next);', 'stage')
    after('Relocate(backup, app, prior);', 'restored')
    after('Relocate(dir, app, Expected);', 'switched')
    after('File.Move(Self, runningImage);', 'moved')
    after('Relocate(app, retired, digest, temp);', 'retired')
    after('Registry.CurrentUser.DeleteSubKey(key, false);', 'unregistered')
    after('File.Move(moved, Path.Combine(image, RemoveExe));', 'rejoined')
    return source


def inventory(folder):
    return {p.relative_to(folder): build.digest(p) for p in folder.rglob('*') if p.is_file()}


class Recovery(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory(prefix='setup-fixture-')
        cls.addClassCleanup(cls.temp.cleanup)
        cls.root = root = Path(cls.temp.name)
        source = (build.HERE / 'Installer.cs').read_text(encoding='utf-8')
        (root / 'Installer.cs').write_text(instruments(source), encoding='utf-8')
        shutil.copyfile(build.HERE / 'app.manifest', root / 'app.manifest')
        here, build.HERE = build.HERE, root
        try:
            for mode, version in [('ok', '1.0.0'), ('next', '2.0.0'), ('failed_boot', '3.0.0'), ('silent', '4.0.0')]:
                folder = root / mode
                folder.mkdir()
                program = PROBE
                if mode == 'silent':
                    program = program.replace('File.WriteAllText(Path.Combine(profile,"ready-" + nonce),',
                        '''File.WriteAllText(Path.Combine(profile,"ready-" + nonce), "-1");
            File.WriteAllText(Path.Combine(profile,"waiting.pid"),''')
                code = root / 'probe.cs'
                code.write_text(program, encoding='utf-8')
                build.compile_cs(folder, 'PaperSail.exe', [str(code)], build.ICON, '/define:' + ('FAIL' if mode == 'failed_boot' else mode.upper()))
                setattr(cls, mode, build._wrap(folder, root, version))
        finally:
            build.HERE = here

    def setUp(self):
        self.nonce = uuid4().hex
        self.qa = Path(tempfile.gettempdir()) / ('PaperSailQA-' + self.nonce)
        self.qa.mkdir()
        self.profile = self.qa / '测试稿库'
        self.profile.mkdir()
        self.protected = os.urandom(4096)
        (self.profile / 'original').write_bytes(self.protected)
        self.base = self.qa / '程序 文件'
        self.app = self.base / ID
        self.uninstaller = self.app / 'Uninstall.exe'
        self.pending = self.base / ('.' + ID + '.pending')
        self.link = self.qa / '纸帆 3.lnk'
        self.key = r'Software\PaperSailPublic\QA' + '\\' + self.nonce
        self.assertIsNone(registration(self.key))
        self.env = dict(os.environ, PAPERSAIL_TEST_PROFILE=str(self.profile), USERPROFILE=str(self.qa),
                        APPDATA=str(self.qa), LOCALAPPDATA=str(self.qa), HOME=str(self.qa))
        self.env.pop('ELECTRON_RUN_AS_NODE', None)

    def tearDown(self):
        try:
            winreg.DeleteKey(winreg.HKEY_CURRENT_USER, self.key)
        except FileNotFoundError:
            pass
        shutil.rmtree(self.qa)

    def invoke(self, exe, cut='', error=None, waiting=False):
        self.assertTrue(exe.is_file())
        log = self.base / 'error.log'
        pid = self.base / 'last-boot.pid'
        for p in [log, pid]:
            p.unlink(missing_ok=True)
        result = subprocess.run([exe, '/quiet', '/test:' + self.nonce], env=dict(self.env, QA_STOP=cut),
                                cwd=self.qa, timeout=90)
        msg = log.read_text(encoding='utf-8-sig') if log.exists() else ''
        if waiting:
            pid = self.profile / 'waiting.pid'
        if pid.exists():
            # Close only the isolated probe. With "waiting", success proves setup left it alive.
            subprocess.run([self.root / 'ok/PaperSail.exe', 'close', pid.read_text(encoding='utf-8-sig'),
                            self.app / 'PaperSail.exe'], env=self.env, cwd=self.qa, check=True, timeout=30)
        elif waiting:
            self.fail('the silent probe did not start')
        self.assertEqual(result.returncode, CUT if cut else 1 if error else 0, msg)
        if error:
            self.assertIn(error, msg)
        self.assertEqual((self.profile / 'original').read_bytes(), self.protected)

    def removed(self):
        self.invoke(self.uninstaller)
        self.assertFalse(self.app.exists() or self.link.exists() or self.pending.exists())
        self.assertIsNone(registration(self.key))

    def assert_restored(self, before):
        self.assertEqual((registration(self.key), inventory(self.app)), before)
        self.assertFalse(self.pending.exists())
        self.assertTrue(self.link.is_file())

    def test_payload_path_limits(self):
        # .NET Framework counts UTF-16 units. The uninstall slot is two
        # characters longer than staging, even with a different transaction ID.
        retired = self.base / ('.' + ID + '-retired-' + '0' * 32)
        prefix = len(str(retired).encode('utf-16-le')) // 2

        def package(folder_length, file_length):
            folder = 'z' * (folder_length - prefix - 1)
            self.assertTrue(folder)
            image = self.qa / f'image-{folder_length}-{file_length}'
            (image / folder).mkdir(parents=True)
            shutil.copyfile(self.root / 'ok' / 'PaperSail.exe', image / 'PaperSail.exe')
            # The oversized entry comes after the executable in the ZIP.
            (image / folder / ('x' * (file_length - folder_length - 1))).write_bytes(b'payload')
            return build._wrap(image, self.qa, '2.0.0')

        def reject(folder_length, file_length):
            self.invoke(package(folder_length, file_length), error='安装路径过长')
            self.assertFalse(list(self.base.glob('.' + ID + '-stage-*')))
            self.assertFalse(self.pending.exists())

        reject(247, 262)  # 260 in staging
        self.assertFalse(self.app.exists() or self.link.exists())
        self.assertIsNone(registration(self.key))
        self.invoke(self.ok)
        before = registration(self.key), inventory(self.app)
        reject(247, 260)
        self.assert_restored(before)
        reject(248, 250)
        self.assert_restored(before)
        self.invoke(package(247, 259))
        self.assertEqual(registration(self.key)['DisplayVersion'], '2.0.0')
        self.removed()

    def test_half_written(self):
        self.invoke(self.ok)
        before = registration(self.key), inventory(self.app)
        self.invoke(self.next, 'half')
        self.assertFalse(self.pending.exists(), 'truncated live journal blocks the next setup')
        self.invoke(self.next, 'half')
        self.assert_restored(before)
        self.invoke(self.next)
        self.assertEqual(registration(self.key)['DisplayVersion'], '2.0.0')
        self.removed()

    def test_partial_first_registration(self):
        self.invoke(self.ok, 'location')
        self.assertEqual(registration(self.key)['InstallLocation'], str(self.app))
        self.assertNotIn('ReleaseDigest', registration(self.key))
        self.invoke(self.ok, 'stage')
        self.invoke(self.ok, 'location')
        self.invoke(self.ok)
        self.removed()

    def test_legacy_location_only(self):
        self.invoke(self.ok, 'location')
        lines = self.pending.read_text(encoding='ascii').splitlines()
        self.pending.write_bytes(('\n'.join(lines[:3]) + '\n').encode('ascii'))
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, self.key, 0, winreg.KEY_WRITE) as entry:
            winreg.DeleteValue(entry, 'SetupTransaction')
        self.assertEqual(registration(self.key), {'InstallLocation': str(self.app)})
        self.invoke(self.next, 'stage')
        self.invoke(self.next)
        self.removed()

    def test_repeat_rollback(self):
        self.invoke(self.ok)
        before = registration(self.key), inventory(self.app)
        self.invoke(self.next, 'switched')
        self.invoke(self.next, 'stage')
        self.invoke(self.next, 'restored')
        self.invoke(self.failed_boot, error='已恢复安装前状态')
        self.assert_restored(before)
        self.removed()

    def test_uninstall_self_move(self):
        self.invoke(self.ok)
        before = registration(self.key), inventory(self.app)
        self.invoke(self.uninstaller, 'moved')
        self.assertFalse(self.uninstaller.exists())
        self.invoke(self.failed_boot, error='已恢复安装前状态')
        self.assert_restored(before)
        self.invoke(self.uninstaller, 'retired')
        self.invoke(self.failed_boot, error='已恢复安装前状态')
        self.assert_restored(before)
        self.removed()

    def test_lost_registration_after_uninstall(self):
        self.invoke(self.ok)
        before = registration(self.key), inventory(self.app)
        self.invoke(self.uninstaller, 'unregistered')
        self.assertIsNone(registration(self.key))
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, self.key) as entry:
            winreg.SetValueEx(entry, 'NoModify', 0, winreg.REG_DWORD, 1)
        snapshot = inventory(self.base)
        self.invoke(self.next, error='登记')
        self.assertEqual(registration(self.key), {'NoModify': 1})
        self.assertEqual({p: build.digest(self.base / p) for p in snapshot}, snapshot)
        winreg.DeleteKey(winreg.HKEY_CURRENT_USER, self.key)
        self.invoke(self.next, 'rejoined')
        self.invoke(self.next, 'location')
        self.invoke(self.failed_boot, error='已恢复安装前状态')
        self.assert_restored(before)
        self.removed()

    def test_unowned_paths_and_registration(self):
        self.invoke(self.ok)
        before = registration(self.key), inventory(self.app)
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, self.key, 0, winreg.KEY_WRITE) as entry:
            winreg.SetValueEx(entry, 'DisplayVersion', 0, winreg.REG_SZ, '88.0.1')
        self.invoke(self.next, error='登记')
        self.invoke(self.uninstaller, error='登记')
        self.assertEqual(registration(self.key)['DisplayVersion'], '88.0.1')
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, self.key, 0, winreg.KEY_WRITE) as entry:
            winreg.SetValueEx(entry, 'DisplayVersion', 0, winreg.REG_SZ, '1.0.0')
        folder = self.app / '未知空目录'
        folder.mkdir()
        self.invoke(self.uninstaller, error='保留')
        self.assertTrue(folder.is_dir())
        folder.rmdir()
        self.invoke(self.uninstaller, 'retired')
        self.app.write_bytes(b'keep me')
        self.invoke(self.next, error='保留')
        self.assertEqual(self.app.read_bytes(), b'keep me')
        self.app.unlink()
        moved = next(self.base.glob('.PaperSailPublic-uninstall-*'))
        original = moved.read_bytes()
        moved.write_bytes(b'other')
        self.invoke(self.next, error='保留')
        self.assertEqual(moved.read_bytes(), b'other')
        moved.write_bytes(original)
        self.invoke(self.failed_boot, error='已恢复安装前状态')
        self.assert_restored(before)
        self.removed()

    def test_foreign_registration(self):
        self.invoke(self.ok, 'location')
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, self.key, 0, winreg.KEY_WRITE) as entry:
            winreg.SetValueEx(entry, 'Unrelated', 0, winreg.REG_SZ, 'keep')
        before = registration(self.key), inventory(self.base)
        self.invoke(self.next, error='登记')
        self.assertEqual(registration(self.key), before[0])
        for name, digest in before[1].items():
            if name.name != 'last-boot.pid':
                self.assertEqual(build.digest(self.base / name), digest)
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, self.key, 0, winreg.KEY_WRITE) as entry:
            winreg.DeleteValue(entry, 'Unrelated')
        self.invoke(self.next)
        self.removed()

    def test_damaged_journal(self):
        self.invoke(self.ok)
        before = registration(self.key), inventory(self.app)
        self.pending.write_bytes(b'broken')
        self.invoke(self.next, error='记录')
        self.invoke(self.uninstaller, error='安装')
        self.assertEqual(self.pending.read_bytes(), b'broken')
        self.assertEqual((registration(self.key), inventory(self.app)), before)
        self.pending.unlink()
        self.removed()

    def test_no_valid_receipt_while_open(self):
        self.invoke(self.ok)
        before = registration(self.key), inventory(self.app)
        self.invoke(self.silent, error='没有收到启动确认', waiting=True)
        self.assertTrue(self.pending.is_file())
        self.assertEqual(inventory(next(self.base.glob('.PaperSailPublic-prior-*'))), before[1])
        self.invoke(self.failed_boot, error='已恢复安装前状态')
        self.assert_restored(before)
        self.removed()


if __name__ == '__main__':
    unittest.main(verbosity=2)
