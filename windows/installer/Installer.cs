using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyProduct("PaperSail Public")]
[assembly: AssemblyTitle("纸帆 3")]
[assembly: AssemblyVersion("@VERSION@.0")]
[assembly: AssemblyFileVersion("@VERSION@.0")]

internal static class Setup {
    const string Id = "PaperSailPublic", Title = "纸帆 3", Manifest = Id + ".sha256";
    const string VersionName = "@VERSION@", Expected = "@MANIFEST@";
    const string Exe = "PaperSail.exe", RemoveExe = "Uninstall.exe";
    static readonly string Self = Assembly.GetExecutingAssembly().Location;
    static readonly StringComparer Paths = StringComparer.OrdinalIgnoreCase;
    static string parent, app, link, key, pending, profile, testId;
    static int updatePid = 0;
#if !UNINSTALL
    static string updateTicket;
#endif
    static bool quiet;
    static Form progress;

    static void Need(bool condition, string error) {
        if (!condition) throw new InvalidOperationException(error);
    }

    // A test never shares a registry key, shortcut, installation or profile with a real user.
    static void Configure(string[] args) {
        foreach (string arg in args) {
            if (arg == "/quiet") quiet = true;
            else if (arg.StartsWith("/test:", StringComparison.Ordinal) && testId == null) {
                Guid id;
                Need(Guid.TryParseExact(arg.Substring(6), "N", out id), "测试标识无效。");
                testId = id.ToString("N");
#if !UNINSTALL
            } else if (arg.StartsWith("/update:", StringComparison.Ordinal) && updatePid == 0) {
                string[] parts = arg.Split(':');
                Guid ticket;
                Need(parts.Length == 3 && Int32.TryParse(parts[1], out updatePid) &&
                    updatePid > 0 && parts[1] == updatePid.ToString(), "更新进程标识无效。");
                Need(Guid.TryParseExact(parts[2], "N", out ticket) && parts[2] == ticket.ToString("N"),
                    "更新确认标识无效。");
                updateTicket = parts[2];
#endif
            } else throw new ArgumentException("安装参数无效。");
        }
        Need(!quiet || testId != null, "静默模式仅供隔离测试使用。");
        if (updatePid != 0)
            Need(testId == null ? args.Length == 1 : quiet && args.Length == 3, "更新参数无效。");
        if (testId == null) {
            parent = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs");
            link = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), Title + ".lnk");
            key = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + Id;
            profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "PaperSail Public");
        } else {
            string qa = Path.Combine(Path.GetTempPath(), "PaperSailQA-" + testId);
            Need(Directory.Exists(qa), "缺少独立测试目录。");
            Plain(qa);
            parent = Path.Combine(qa, "程序 文件");
            link = Path.Combine(qa, Title + ".lnk");
            key = @"Software\PaperSailPublic\QA\" + testId;
            profile = Path.Combine(qa, "测试稿库");
        }
        app = Path.Combine(parent, Id);
        pending = Path.Combine(parent, "." + Id + ".pending");
        Directory.CreateDirectory(parent);
        Environment.CurrentDirectory = parent;
        Plain(parent);
    }

    static void Plain(string path) {
        Need((File.GetAttributes(path) & FileAttributes.ReparsePoint) == 0, "不处理链接目录或链接文件。");
    }

    static string Child(string root, string name) {
        Need(!String.IsNullOrEmpty(name) && name.IndexOfAny(new[]{'\\',':','\r','\n'}) < 0, "安装包路径无效。");
        foreach (var part in name.Split('/'))
            Need(part.Length > 0 && part.TrimEnd(' ', '.') == part, "安装包路径无效。");
        string path = Path.GetFullPath(Path.Combine(root, name));
        Need(path.StartsWith(root + "\\", StringComparison.OrdinalIgnoreCase), "文件超出安装目录。");
        return path;
    }

    static string Digest(Stream source) {
        using (var sha = SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(source)).Replace("-", "").ToLowerInvariant();
    }

    static string Hash(string file) {
        Plain(file);
        using (var s = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete))
            return Digest(s);
    }

    static IEnumerable<string> Walk(string dir, HashSet<string> folders = null) {
        Plain(dir);
        foreach (var name in Directory.EnumerateFileSystemEntries(dir)) {
            Plain(name);
            if (Directory.Exists(name)) {
                Need(folders == null || folders.Contains(name), Hold);
                foreach (var item in Walk(name, folders)) yield return item;
            } else yield return name;
        }
    }

    static string Verify(string root, string expected, string moved = null) {
        Plain(root);
        string manifest = Path.Combine(root, Manifest);
        Need(Hash(manifest) == expected, "程序清单与安装记录不符，已保留原目录。");
        string[] lines = File.ReadAllLines(manifest, Encoding.UTF8);
        Need(lines.Length > 2 && lines[0].StartsWith(Id + " "), "应用标识不匹配。");
        var files = new Dictionary<string, string>(Paths);
        for (int i = 1; i < lines.Length; ++i)
            files.Add(Child(root, lines[i].Substring(66)), lines[i].Substring(0, 64));
        Need(files.ContainsKey(Path.Combine(root, Exe)) && files.ContainsKey(Path.Combine(root, RemoveExe)), "缺少必要的程序文件。");
        var folders = new HashSet<string>(Paths);
        foreach (string file in files.Keys)
            for (string dir = Path.GetDirectoryName(file); !Paths.Equals(dir, root); dir = Path.GetDirectoryName(dir))
                folders.Add(dir);
        if (moved != null) {
            string original = Path.Combine(root, RemoveExe);
            Need(!File.Exists(original) && Hash(moved) == files[original], Hold);
            files.Remove(original);
        }
        foreach (string file in Walk(root, folders)) {
            if (Paths.Equals(file, manifest)) continue;
            if (!quiet) Application.DoEvents();
            Need(files.ContainsKey(file), "安装目录中另有文件，请先备份并移走 " + Path.GetFileName(file));
            Need(Hash(file) == files[file], "程序文件校验失败，请保留现有目录并核对安装来源。");
            files.Remove(file);
        }
        Need(files.Count == 0, "程序目录不完整，已保留现有文件。");
        return lines[0].Substring(Id.Length + 1);
    }

    static bool Running() {
        foreach (var proc in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(Exe))) {
            using (proc) {
                string path;
                try { path = proc.MainModule.FileName; }
                catch (InvalidOperationException) { continue; }
                catch (System.ComponentModel.Win32Exception) { continue; }
                if (Paths.Equals(path, Path.Combine(app, Exe))) return true;
            }
        }
        return false;
    }

    static void EnsureClosed() {
        Need(!Running(), "请先保存所有编辑内容，彻底退出纸帆 3，关闭占用纸帆的 AI 客户端或命令行会话，再重新运行。");
    }

    const string Hold = "无法确认安装记录、登记或程序目录的归属，已保留现场。请先备份程序目录、安装记录并导出卸载登记，联系维护者核对。不要删除稿件库。";

    static bool ValidDigest(string value) {
        return value != null && value.Length == 64 && value.Trim("0123456789abcdef".ToCharArray()).Length == 0;
    }

    static Dictionary<string, object> Fields(string version, string digest) {
        return new Dictionary<string, object> {
            {"InstallLocation", app}, {"ReleaseDigest", digest}, {"DisplayVersion", version},
            {"DisplayName", Title}, {"DisplayIcon", Path.Combine(app, Exe)}, {"Publisher", "PaperSail"},
            {"UninstallString", "\"" + Path.Combine(app, RemoveExe) + "\"" +
                (testId == null ? "" : " /test:" + testId)},
            {"NoModify", 1}, {"NoRepair", 1}
        };
    }

    // Never delete an unknown value, even if the path and digest happen to match.
    static void CheckFields(RegistryKey entry, Dictionary<string, object> fields,
                            string transaction = null, Dictionary<string, object> other = null) {
        Need(entry.SubKeyCount == 0, Hold);
        foreach (string name in entry.GetValueNames()) {
            object value = entry.GetValue(name, null, RegistryValueOptions.DoNotExpandEnvironmentNames);
            if (name == "SetupTransaction" && transaction != null) {
                Need(entry.GetValueKind(name) == RegistryValueKind.String && transaction.Equals(value), Hold);
                continue;
            }
            Need(fields.ContainsKey(name) && (Object.Equals(fields[name], value) ||
                (other != null && Object.Equals(other[name], value))), Hold);
            Need(entry.GetValueKind(name) == (value is int ? RegistryValueKind.DWord : RegistryValueKind.String), Hold);
        }
    }

    static string Registered(string verifiedVersion = null) {
        using (var entry = Registry.CurrentUser.OpenSubKey(key)) {
            if (entry == null) return null;
            string digest = entry.GetValue("ReleaseDigest") as string;
            string version = entry.GetValue("DisplayVersion") as string;
            var fields = Fields(version, digest);
            Need(ValidDigest(digest) && version != null && entry.ValueCount == fields.Count &&
                (verifiedVersion == null || verifiedVersion == version), Hold);
            CheckFields(entry, fields);
            return digest;
        }
    }

    // All versions come from images already verified against this journal.
    static void CheckPendingEntry(string id, string prior, string oldVersion, string next,
                                  string newVersion, bool legacy, bool removing) {
        using (var entry = Registry.CurrentUser.OpenSubKey(key)) {
            if (entry == null) {
                Need(prior == "-" || removing, Hold);
                return;
            }
            if (prior == "-") {
                var fields = Fields(newVersion, next);
                CheckFields(entry, fields, id);
                bool complete = entry.ValueCount == fields.Count && entry.GetValue("SetupTransaction") == null;
                // Older installers wrote the location first, then the digest. Only
                // accept that prefix with an intact journal and matching image.
                bool prefix = legacy && entry.GetValue("InstallLocation") != null &&
                    (entry.ValueCount == 1 || entry.GetValue("ReleaseDigest") != null);
                Need(complete || prefix || id.Equals(entry.GetValue("SetupTransaction")), Hold);
            } else {
                var fields = Fields(oldVersion, prior);
                CheckFields(entry, fields, removing ? id : null, newVersion == null ? null : Fields(newVersion, next));
                Need((entry.ValueCount == fields.Count && entry.GetValue("SetupTransaction") == null) ||
                    (removing && id.Equals(entry.GetValue("SetupTransaction"))), Hold);
            }
        }
    }

    // Use Unicode Shell Link APIs even on non-Chinese Windows installations.
    // Preserve the native IShellLinkW vtable order through SetPath.
    [ComImport, Guid("000214F9-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellLinkW {
        void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int count, IntPtr data, uint flags);
        void GetIDList(out IntPtr item);
        void SetIDList(IntPtr item);
        void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder text, int count);
        void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string text);
        void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int count);
        void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string path);
        void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder args, int count);
        void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string args);
        void GetHotkey(out short key);
        void SetHotkey(short key);
        void GetShowCmd(out int cmd);
        void SetShowCmd(int cmd);
        void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int count, out int index);
        void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string path, int index);
        void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string path, uint reserved);
        void Resolve(IntPtr window, uint flags);
        void SetPath([MarshalAs(UnmanagedType.LPWStr)] string path);
    }

    static void Shortcut(bool save) {
        bool exists = File.Exists(link);
        if (!save && !exists) return;
        if (exists) Plain(link);
        var clsid = new Guid("00021401-0000-0000-C000-000000000046");
        object shell = Activator.CreateInstance(Type.GetTypeFromCLSID(clsid, true));
        try {
            var shortcut = (IShellLinkW)shell;
            var file = (IPersistFile)shell;
            string target = Path.Combine(app, Exe);
            if (exists) {
                file.Load(link, 0);
                var path = new StringBuilder(32768);
                shortcut.GetPath(path, path.Capacity, IntPtr.Zero, 4); // SLGP_RAWPATH
                Need(Paths.Equals(target, path.ToString()), "开始菜单已有其他同名快捷方式。");
            }
            if (save) {
                shortcut.SetPath(target);
                shortcut.SetWorkingDirectory(app);
                shortcut.SetArguments("");
                file.Save(link, true);
            }
        } finally { Marshal.FinalReleaseComObject(shell); }
    }

    static void Register(string version, string digest, string transaction = null) {
        using (var entry = Registry.CurrentUser.CreateSubKey(key)) {
            // A first install can be interrupted before even the digest is written.
            if (transaction != null) {
                Need(entry.SubKeyCount == 0 && (entry.ValueCount == 0 ||
                    transaction.Equals(entry.GetValue("SetupTransaction"))), Hold);
                entry.SetValue("SetupTransaction", transaction);
                entry.Flush();
            }
            entry.SetValue("InstallLocation", app);
            foreach (var field in Fields(version, digest))
                if (field.Key != "InstallLocation") entry.SetValue(field.Key, field.Value);
            entry.Flush();
            if (transaction != null) {
                entry.DeleteValue("SetupTransaction");
                entry.Flush();
            }
        }
        Shortcut(true);
    }

    static void Unregister() {
        if (File.Exists(link)) { Shortcut(false); File.Delete(link); }
        Registry.CurrentUser.DeleteSubKey(key, false);
    }

    // Remove only manifest entries. A file added after verification must
    // survive even when it prevents removal of its enclosing directory.
    static void Cleanup(string dir, string digest, string moved = null) {
        try {
            if (digest == null) {
                Directory.Delete(dir, false);
                return;
            }
            string manifest = Path.Combine(dir, Manifest);
            Need(Hash(manifest) == digest, Hold);
            string[] lines = File.ReadAllLines(manifest, Encoding.UTF8);
            var folders = new HashSet<string>(Paths);
            for (int i = 1; i < lines.Length; ++i) {
                string file = Child(dir, lines[i].Substring(66));
                if (moved != null && Paths.Equals(file, Path.Combine(dir, RemoveExe))) continue;
                for (string parentDir = Path.GetDirectoryName(file); !Paths.Equals(parentDir, dir);
                     parentDir = Path.GetDirectoryName(parentDir)) {
                    Plain(parentDir);
                    folders.Add(parentDir);
                }
                Need(Hash(file) == lines[i].Substring(0, 64), Hold);
                File.Delete(file);
            }
            var nested = new List<string>(folders);
            nested.Sort((a,b) => b.Length.CompareTo(a.Length));
            foreach (string folder in nested) Directory.Delete(folder, false);
            File.Delete(manifest);
            Directory.Delete(dir, false);
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    static string Slot(string action, string id) {
        return Path.Combine(parent, "." + Id + "-" + action + "-" + id);
    }

    // A browser process can release its image before the OS releases its directory
    // handles. Retry only a failed same-volume rename, never registration or removal.
    static void Relocate(string source, string dest, string digest, string runningImage = null) {
        int[] delays = { 120, 240, 480, 960, 1600 };
        for (int attempt = 0; ; ++attempt) {
            if (attempt > 0) {
                Thread.Sleep(delays[attempt - 1]);
                Plain(parent);
                EnsureClosed();
                Verify(source, digest);
            }
            if (runningImage != null) File.Move(Self, runningImage);
            try {
                Directory.Move(source, dest);
                return;
            } catch (Exception error) {
                if (runningImage != null) File.Move(runningImage, Self);
                // Windows reports ERROR_ACCESS_DENIED as well as sharing/lock
                // violations for an open directory. Never change ACLs or replace a target.
                uint hr = unchecked((uint)error.HResult);
                if (!(error is IOException || error is UnauthorizedAccessException) ||
                    !(hr == 0x80070005 || hr == 0x80070020 || hr == 0x80070021) ||
                    attempt >= delays.Length || !Directory.Exists(source) ||
                    Directory.Exists(dest) || File.Exists(dest)) throw;
            }
        }
    }

    // Publish a complete record on the same volume. Before the rename the
    // installed image, shortcut and registry are untouched. Never guess which
    // abandoned temp file or stage belongs to a different installation.
    static void Journal(string id, string prior, string next, string operation) {
        string temp = Slot("journal", id);
        using (var f = new FileStream(temp, FileMode.CreateNew, FileAccess.Write)) {
            byte[] data = Encoding.ASCII.GetBytes(id + "\n" + prior + "\n" + next + "\n" + operation + "\n");
            f.Write(data, 0, data.Length);
            f.Flush(true);
        }
        File.Move(temp, pending);
    }

    static void RecoverRemoval(string id, string digest) {
        string retired = Slot("retired", id), moved = Slot("uninstall", id);
        Need(!File.Exists(retired) && !File.Exists(app) && !Directory.Exists(moved) &&
            Directory.Exists(retired) != Directory.Exists(app), Hold);
        string image = Directory.Exists(retired) ? retired : app;
        bool separate = File.Exists(moved);
        string version = Verify(image, digest, separate ? moved : null);
        CheckPendingEntry(id, digest, version, "-", null, false, true);
        if (separate) File.Move(moved, Path.Combine(image, RemoveExe));
        if (!Paths.Equals(image, app)) Relocate(image, app, digest);
        bool rebuilding;
        using (var entry = Registry.CurrentUser.OpenSubKey(key))
            rebuilding = entry == null || id.Equals(entry.GetValue("SetupTransaction"));
        Register(Verify(app, digest), digest, rebuilding ? id : null);
        File.Delete(pending);
    }

    // Restoration may itself be interrupted after either move. Re-identify both
    // images and check the entire registration before modifying either one.
    static void Recover(bool uninstalling = false) {
        if (!File.Exists(pending)) return;
        Plain(pending);
        EnsureClosed();
        string[] record = File.ReadAllLines(pending);
        Guid id;
        bool legacy = record.Length == 3;
        Need((legacy || record.Length == 4) && Guid.TryParseExact(record[0], "N", out id), Hold);
        string prior = record[1], next = record[2];
        if (!legacy && record[3] == "remove-v1") {
            Need(ValidDigest(prior) && next == "-", Hold);
            RecoverRemoval(record[0], prior);
            return;
        }
        Need(legacy || record[3] == "install-v2", Hold);
        Need(!uninstalling, "上次安装未完成。请先重新运行安装器恢复，再卸载。");
        Need((prior == "-" || ValidDigest(prior)) && ValidDigest(next), Hold);
        string backup = Slot("prior", record[0]), staged = Slot("stage", record[0]);
        bool saved = Directory.Exists(backup), current = Directory.Exists(app), waiting = Directory.Exists(staged);
        Need(!File.Exists(app) && !File.Exists(staged) && !File.Exists(backup), Hold);
        string oldVersion = null, newVersion = null;
        if (prior == "-") {
            Need(!saved && current != waiting, Hold);
        } else {
            Need(saved || current, Hold);
            oldVersion = Verify(saved ? backup : app, prior);
        }
        bool active = current && (saved || prior == "-");
        Need(!active || !waiting, Hold);
        if (active || waiting) newVersion = Verify(active ? app : staged, next);
        CheckPendingEntry(record[0], prior, oldVersion, next, newVersion, legacy, false);
        if (active) Relocate(app, staged, next);
        if (saved) Relocate(backup, app, prior);
        if (prior == "-") Unregister();
        else Register(Verify(app, prior), prior);
        File.Delete(pending);
        if (Directory.Exists(staged)) {
            Verify(staged, next);
            Cleanup(staged, next);
        }
    }

#if !UNINSTALL
    // Check the actual parent, not just a PID supplied on the command line.
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct ProcessEntry {
        public uint size, usage, pid;
        public UIntPtr heap;
        public uint module, threads, parentPid;
        public int priority;
        public uint flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string image;
    }
    [DllImport("kernel32.dll")]
    static extern Microsoft.Win32.SafeHandles.SafeFileHandle CreateToolhelp32Snapshot(uint flags, uint pid);
    [DllImport("kernel32.dll", ExactSpelling = true)]
    static extern bool Process32FirstW(Microsoft.Win32.SafeHandles.SafeFileHandle snapshot, ref ProcessEntry entry);
    [DllImport("kernel32.dll", ExactSpelling = true)]
    static extern bool Process32NextW(Microsoft.Win32.SafeHandles.SafeFileHandle snapshot, ref ProcessEntry entry);

    static bool FromEditor(int self) {
        const uint processList = 2; // TH32CS_SNAPPROCESS
        using (var snapshot = CreateToolhelp32Snapshot(processList, 0)) {
            var entry = new ProcessEntry { size = (uint)Marshal.SizeOf(typeof(ProcessEntry)) };
            if (!snapshot.IsInvalid && Process32FirstW(snapshot, ref entry)) {
                do {
                    if (entry.pid == self) return entry.parentPid == updatePid;
                } while (Process32NextW(snapshot, ref entry));
            }
        }
        return false;
    }

    static bool Missing(string path) {
        try { File.GetAttributes(path); return false; }
        catch (FileNotFoundException) { return true; }
    }

    // Only the installed client may transfer an already confirmed update.
    // Keep it open until we are ready. No journal, extraction or replacement
    // happens unless the parent consumes this exact receipt and exits.
    static void Handoff() {
        Status("正在等待纸帆保存并退出…");
        string receipt = Path.Combine(profile, "update-ready-" + updateTicket);
        string temp = receipt + ".tmp";
        string exe = Path.Combine(app, Exe);
        using (var current = Process.GetCurrentProcess())
        using (var editor = Process.GetProcessById(updatePid)) {
            Need(FromEditor(current.Id) && editor.SessionId == current.SessionId &&
                editor.StartTime <= current.StartTime && Paths.Equals(editor.MainModule.FileName, exe),
                "请从已安装的纸帆中发起更新。");
            Plain(app);
            Plain(exe);
            Plain(profile);
            Need(Missing(pending), Hold);
            string digest = Registered();
            string manifest = Path.Combine(app, Manifest);
            Need(digest != null && Hash(manifest) == digest, Hold);
            string header;
            using (var reader = File.OpenText(manifest)) header = reader.ReadLine();
            Need(header != null && header.StartsWith(Id + " ", StringComparison.Ordinal), Hold);
            string installed = header.Substring(Id.Length + 1);
            Need(Registered(installed) == digest, Hold);
            Need(new Version(VersionName) > new Version(installed), "应用内更新需要更高版本。");
            string value = current.Id.ToString();
            bool published = false, created = false;
            try {
                using (var file = new FileStream(temp, FileMode.CreateNew, FileAccess.Write)) {
                    created = true;
                    byte[] bytes = Encoding.ASCII.GetBytes(value);
                    file.Write(bytes, 0, bytes.Length);
                }
                File.Move(temp, receipt);
                published = true;
                Stopwatch clock = Stopwatch.StartNew();
                while (!editor.WaitForExit(100)) {
                    Need(clock.Elapsed.TotalSeconds < 30, "纸帆仍在运行，更新已取消。请保存稿件后重试。");
                    if (!quiet) Application.DoEvents();
                }
                Need(Missing(receipt), "未收到纸帆的退出确认，已取消更新。");
                // Electron helpers can outlive their main process briefly.
                while (clock.Elapsed.TotalSeconds < 30 && Running()) {
                    Thread.Sleep(100);
                    if (!quiet) Application.DoEvents();
                }
                EnsureClosed();
                Need(Missing(pending) && Registered(installed) == digest, Hold);
            } finally {
                if (published && File.Exists(receipt)) {
                    Plain(receipt);
                    if (File.ReadAllText(receipt) == value) File.Delete(receipt);
                } else if (created && !published) File.Delete(temp);
            }
        }
    }

    static void Unpack(string dir, string id) {
        using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("Payload")) {
            Need(stream != null && Digest(stream) == "@ARCHIVE@", "安装包损坏，请重新获取原始文件。");
            stream.Position = 0;
            using (var archive = new ZipArchive(stream, ZipArchiveMode.Read)) {
                // A partial image has no trusted manifest for cleanup. Check every
                // path before writing, including the longer slot used at uninstall.
                try {
                    foreach (string root in new[] { dir, Slot("retired", id) }) {
                        foreach (var item in archive.Entries) {
                            string target = Child(root, item.FullName);
                            if (target.Length >= 260 || Path.GetDirectoryName(target).Length >= 248)
                                throw new PathTooLongException();
                        }
                    }
                } catch (PathTooLongException error) {
                    throw new IOException("安装路径过长。请联系维护者核对 Windows 用户目录长度，无需删除稿件。", error);
                }
                foreach (var item in archive.Entries) {
                    if (!quiet) Application.DoEvents();
                    string file = Child(dir, item.FullName);
                    Directory.CreateDirectory(Path.GetDirectoryName(file));
                    using (var src = item.Open())
                    using (var dst = new FileStream(file, FileMode.CreateNew, FileAccess.Write))
                        src.CopyTo(dst);
                }
            }
        }
    }

    static void Boot() {
        string nonce = Guid.NewGuid().ToString("N");
        string receipt = Path.Combine(profile, "ready-" + nonce);
        var start = new ProcessStartInfo(Path.Combine(app, Exe), "--papersail-ready=" + nonce);
        start.UseShellExecute = false;
        start.WorkingDirectory = app;
        start.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
        if (testId == null) start.EnvironmentVariables.Remove("PAPERSAIL_TEST_PROFILE");
        else start.EnvironmentVariables["PAPERSAIL_TEST_PROFILE"] = profile;
        using (var child = Process.Start(start)) {
            Stopwatch timer = Stopwatch.StartNew();
            while (timer.Elapsed.TotalSeconds < 45) {
                if (child.WaitForExit(120)) break;
                if (File.Exists(receipt)) {
                    try {
                        Plain(receipt);
                        if (File.ReadAllText(receipt).Trim() == child.Id.ToString()) {
                            if (testId != null)
                                File.WriteAllText(Path.Combine(parent, "last-boot.pid"), child.Id.ToString());
                            File.Delete(receipt);
                            if (!child.HasExited) return;
                        }
                    } catch (IOException) { }
                }
                if (!quiet) Application.DoEvents();
            }
            Need(child.HasExited, "没有收到启动确认。请保存内容并退出纸帆 3，再次运行安装器可恢复先前状态。");
            throw new InvalidOperationException("新程序未能正常启动。");
        }
    }

    static void Install() {
        if (updatePid != 0) Handoff();
        Status("正在核对原有程序…");
        EnsureClosed();
        Shortcut(false);
        if (updatePid == 0) Recover();
        else Need(Missing(pending), Hold);
        string prior = Registered();
        if (updatePid != 0) Need(prior != null, Hold);
        Need((prior != null) == Directory.Exists(app), "安装路径或登记已被占用，请核对现有程序。");
        string version = null;
        if (prior != null) {
            version = Verify(app, prior);
            Need(Registered(version) == prior, Hold);
            int direction = new Version(VersionName).CompareTo(new Version(version));
            Need(direction >= 0 && (updatePid == 0 || direction > 0), "已安装更新的版本，不能直接降级。");
        }
        string id = Guid.NewGuid().ToString("N");
        string dir = Slot("stage", id), backup = Slot("prior", id);
        Status("正在校验和解包，请稍候…");
        Need(!Directory.Exists(dir) && !File.Exists(dir), Hold);
        Directory.CreateDirectory(dir);
        bool checkedStage = false;
        try {
            Unpack(dir, id);
            Need(Verify(dir, Expected) == VersionName, "安装版本不匹配。");
            checkedStage = true;
            // Extraction can take time. Reject changes made while it was running.
            Need(Registered(version) == prior, Hold);
            if (prior != null) Verify(app, prior);
            else Need(!Directory.Exists(app) && !File.Exists(app), Hold);
            EnsureClosed();
            Journal(id, prior ?? "-", Expected, "install-v2");
        } catch {
            Cleanup(dir, checkedStage ? Expected : null);
            throw;
        }
        try {
            if (prior != null) Relocate(app, backup, prior);
            Relocate(dir, app, Expected);
            Status("正在确认纸帆可以正常打开…");
            Boot();
            Need(Registered(version) == prior, Hold);
            Register(VersionName, Expected, prior == null ? id : null);
            File.Delete(pending);
        } catch (Exception error) {
            try { Recover(); }
            catch (Exception recovery) {
                throw new IOException("安装未完成。请关闭纸帆后重新运行安装器恢复。" +
                    Environment.NewLine + error.Message + Environment.NewLine + recovery.Message, error);
            }
            throw new IOException(error.Message + Environment.NewLine + "已恢复安装前状态，资料库仍在本机。");
        }
        if (prior != null) {
            Verify(backup, prior);
            Cleanup(backup, prior);
        }
    }
#else
    static void Uninstall() {
        Need(Paths.Equals(Self, Path.Combine(app, RemoveExe)), "请从已安装程序的位置卸载。");
        EnsureClosed();
        Shortcut(false);
        Recover(true);
        string digest = Registered();
        Need(digest != null, "找不到对应的安装记录。");
        string version = Verify(app, digest);
        Need(Registered(version) == digest, Hold);
        EnsureClosed();
        // Windows locks the running image. Retire it under a unique temporary name, never invoke a shell.
        string id = Guid.NewGuid().ToString("N");
        string retired = Slot("retired", id);
        string temp = Slot("uninstall", id);
        Journal(id, digest, "-", "remove-v1");
        try {
            Relocate(app, retired, digest, temp);
            Verify(retired, digest, temp);
            Need(Registered(version) == digest, Hold);
            Unregister();
            File.Delete(pending);
        } catch {
            Recover();
            throw;
        }
        Cleanup(retired, digest, temp);
        // The running image stays locked until process exit. Move it to the
        // user's same-volume temp only after recovery is no longer required.
        if (testId == null && Paths.Equals(Path.GetPathRoot(Path.GetTempPath()), Path.GetPathRoot(parent))) {
            try { File.Move(temp, Path.Combine(Path.GetTempPath(), Id + "-" + id + ".tmp")); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }
#endif

    static void Status(string label) {
        if (quiet) return;
        if (progress == null) {
            progress = new Form { FormBorderStyle = FormBorderStyle.FixedDialog, ControlBox = false,
                ShowIcon = false, StartPosition = FormStartPosition.CenterScreen, Width = 390, Height = 105 };
            progress.Controls.Add(new ProgressBar { Dock = DockStyle.Fill, Style = ProgressBarStyle.Marquee });
            progress.Padding = new Padding(24);
            progress.Show();
        }
        progress.Text = label;
        Application.DoEvents();
    }

    [STAThread]
    static int Main(string[] args) {
        quiet = Array.IndexOf(args, "/quiet") >= 0;
        try {
            Configure(args);
            Application.EnableVisualStyles();
            string user = WindowsIdentity.GetCurrent().User.Value;
            using (var gate = new Mutex(false, @"Local\PaperSailPublic-Setup-" + user + "-" + testId)) {
                try { Need(gate.WaitOne(0), "另一个安装或卸载任务正在运行。"); }
                catch (AbandonedMutexException) { }
                try {
#if UNINSTALL
                    string prompt = "要卸载纸帆 3 吗？本机稿件与设置将保留。";
#else
                    string prompt = "为当前用户安装纸帆 3（" + VersionName + "）？\n\n" + app +
                        "\n\n安装完成后会自动打开。请先保存稿件并退出已运行的纸帆 3。";
#endif
                    if (!quiet && updatePid == 0 && MessageBox.Show(prompt, Title, MessageBoxButtons.OKCancel,
                        MessageBoxIcon.Information) != DialogResult.OK) return 2;
#if UNINSTALL
                    Status("正在卸载纸帆 3…");
                    Uninstall();
                    if (!quiet) MessageBox.Show("已卸载纸帆 3，稿件和设置仍保留在本机。", Title);
#else
                    Install();
#endif
                    return 0;
                } finally { gate.ReleaseMutex(); }
            }
        } catch (Exception error) {
            if (!quiet) MessageBox.Show(error.Message, Title, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            else if (testId != null && parent != null)
                try { File.WriteAllText(Path.Combine(parent, "error.log"), error.Message); } catch (IOException) { }
            return 1;
        } finally { if (progress != null) progress.Dispose(); }
    }
}
