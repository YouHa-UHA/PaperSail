// Windows launcher and per-user, local-only pipe broker for PaperSail Public.
// All JSON validation and authorization stay in the shared desktop agent.
using System;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Win32.SafeHandles;

[assembly: AssemblyTitle("PaperSail Public CLI")]
[assembly: AssemblyProduct("PaperSail Public")]
[assembly: AssemblyVersion("@VERSION@.0")]

internal static class Launcher {
    const int Limit = 60 * 1024 * 1024;
    static readonly SecurityIdentifier User = WindowsIdentity.GetCurrent().User;
    static readonly Encoding Utf = new UTF8Encoding(false);
    static readonly Stream Output = Console.OpenStandardOutput();
    static readonly Stream Input = Console.OpenStandardInput();
    static readonly ConcurrentDictionary<int, TaskCompletionSource<string>> Waiting = new ConcurrentDictionary<int, TaskCompletionSource<string>>();
    static readonly Semaphore Capacity = new Semaphore(12, 12);

    // Quote according to the Windows CommandLineToArgvW rules. No cmd.exe, PATH
    // lookup, command substitution or shell expansion is involved.
    static string Quote(string arg) {
        StringBuilder b = new StringBuilder("\"");
        int count = 0;
        foreach (char c in arg) {
            if (c == '\\') { ++count; continue; }
            b.Append('\\', c == '"' ? count * 2 + 1 : count);
            b.Append(c); count = 0;
        }
        return b.Append('\\', 2 * count).Append('"').ToString();
    }
    static int Run(string[] args) {
        string root = Directory.GetParent(Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location)).FullName;
        string entry = Path.Combine(root, @"resources\app\desktop\papersail.cjs");
        var start = new ProcessStartInfo(Path.Combine(root, "PaperSail.exe"));
        start.UseShellExecute = false;
        start.CreateNoWindow = true;
        start.EnvironmentVariables.Remove("NODE_OPTIONS");
        start.EnvironmentVariables.Remove("NODE_PATH");
        start.EnvironmentVariables["ELECTRON_RUN_AS_NODE"] = "1";
        start.Arguments = Quote(entry);
        foreach (var arg in args) start.Arguments += " " + Quote(arg);
        // A GUI-subsystem Electron binary may not inherit console handles.
        // Forward bytes without transcoding UTF-8, buffering complete articles
        // or blocking exit on a host that keeps its stdin handle open.
        start.RedirectStandardInput = true;
        start.RedirectStandardOutput = true;
        start.RedirectStandardError = true;
        using (Process child = Process.Start(start)) {
            Stream input = child.StandardInput.BaseStream;
            ThreadPool.QueueUserWorkItem(delegate {
                try {
                    if (Console.IsInputRedirected || (args.Length > 0 && args[0] == "mcp")) {
                        var bytes = new byte[65536];
                        int size;
                        while ((size = Input.Read(bytes, 0, bytes.Length)) != 0) {
                            input.Write(bytes, 0, size);
                            input.Flush();
                        }
                    }
                } catch (IOException) {} catch (ObjectDisposedException) {}
                finally { input.Close(); }
            });
            Task errors = child.StandardError.BaseStream.CopyToAsync(Console.OpenStandardError());
            child.StandardOutput.BaseStream.CopyTo(Output);
            child.WaitForExit();
            errors.Wait();
            return child.ExitCode;
        }
    }
    static void Protect(bool wrap) {
        byte[] entropy = Utf.GetBytes("PaperSail Public grants v1");
        byte[] raw = Convert.FromBase64String(Console.ReadLine());
        if (raw.Length > 8192) throw new IOException();
        try {
            byte[] data = wrap ? ProtectedData.Protect(raw, entropy, DataProtectionScope.CurrentUser)
                               : ProtectedData.Unprotect(raw, entropy, DataProtectionScope.CurrentUser);
            Console.WriteLine(Convert.ToBase64String(data));
            Array.Clear(data, 0, data.Length);
        } finally { Array.Clear(raw, 0, raw.Length); }
    }

    static void PrepareDirectory(string folder) {
        string test = Environment.GetEnvironmentVariable("PAPERSAIL_TEST_PROFILE");
        string profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "PaperSail Public");
        if (!String.IsNullOrEmpty(test)) {
            string parent = Path.GetFullPath(Path.GetTempPath()).TrimEnd('\\') + "\\";
            profile = Path.GetFullPath(test).TrimEnd('\\');
            if (!profile.StartsWith(parent, StringComparison.OrdinalIgnoreCase)) throw new IOException();
        }
        if (!String.Equals(Path.Combine(profile, "agent"), Path.GetFullPath(folder), StringComparison.OrdinalIgnoreCase))
            throw new IOException();
        if ((File.GetAttributes(profile) & FileAttributes.ReparsePoint) != 0) throw new IOException();
        var rule = new DirectorySecurity();
        rule.SetAccessRuleProtection(true, false);
        rule.AddAccessRule(new FileSystemAccessRule(User, FileSystemRights.FullControl,
            InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit,
            PropagationFlags.None, AccessControlType.Allow));
        if (!Directory.Exists(folder)) Directory.CreateDirectory(folder, rule);
        if ((File.GetAttributes(folder) & FileAttributes.ReparsePoint) != 0) throw new IOException();
        DirectorySecurity acl = Directory.GetAccessControl(folder);
        if (!acl.AreAccessRulesProtected) throw new IOException();
        var rules = acl.GetAccessRules(true, true, typeof(SecurityIdentifier));
        if (rules.Count != 1) throw new IOException();
        FileSystemAccessRule grant = (FileSystemAccessRule)rules[0];
        if (!grant.IdentityReference.Equals(User) || grant.AccessControlType != AccessControlType.Allow ||
            (grant.InheritanceFlags & InheritanceFlags.ObjectInherit) == 0) throw new IOException();
    }

    [StructLayout(LayoutKind.Sequential)]
    struct SecurityAttributes {
        internal int Length;
        internal IntPtr Descriptor;
        internal int Inherit;
    }
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern SafePipeHandle CreateNamedPipe(string name, uint access, uint mode, uint instances,
        uint outSize, uint inSize, uint timeout, ref SecurityAttributes attributes);

    static NamedPipeServerStream OpenPipe(string name, bool first) {
        var acl = new PipeSecurity();
        acl.SetAccessRuleProtection(true, false);
        acl.AddAccessRule(new PipeAccessRule(User, PipeAccessRights.FullControl, AccessControlType.Allow));
        byte[] descriptor = acl.GetSecurityDescriptorBinaryForm();
        GCHandle pinned = GCHandle.Alloc(descriptor, GCHandleType.Pinned);
        try {
            var sa = new SecurityAttributes();
            sa.Length = Marshal.SizeOf(sa);
            sa.Descriptor = pinned.AddrOfPinnedObject();
            // PIPE_ACCESS_DUPLEX | FILE_FLAG_FIRST_PIPE_INSTANCE, PIPE_REJECT_REMOTE_CLIENTS.
            var h = CreateNamedPipe(@"\\.\pipe\" + name, first ? 0x80003u : 3u,
                8u, 13u, 65536u, 65536u, 0u, ref sa);
            if (h.IsInvalid) throw new IOException();
            return new NamedPipeServerStream(PipeDirection.InOut, false, false, h);
        } finally { pinned.Free(); }
    }
    static void Emit(byte[] header, byte[] body) {
        lock (Output) {
            Output.Write(header, 0, header.Length);
            Output.Write(body, 0, body.Length);
            Output.Flush();
        }
    }
    static void Handle(NamedPipeServerStream pipe, int id, byte[] greeting) {
        using (pipe)
        using (var timer = new Timer(delegate { pipe.Dispose(); }, null, 90000, Timeout.Infinite)) {
            try {
                pipe.Write(greeting, 0, greeting.Length);
                var buffer = new byte[65536];
                var reply = new TaskCompletionSource<string>();
                using (var data = new MemoryStream()) {
                    while (true) {
                        int n = pipe.Read(buffer, 0, buffer.Length);
                        if (n == 0 || data.Length + n > Limit) return;
                        int end = Array.IndexOf(buffer, (byte)10, 0, n);
                        data.Write(buffer, 0, end < 0 ? n : end + 1);
                        if (end >= 0) break;
                    }
                    if (!Waiting.TryAdd(id, reply)) return;
                    Emit(Utf.GetBytes(id + " "), data.ToArray());
                }
                // Keep this pipe instance alive until the peer reads its response.
                if (!reply.Task.Wait(90000)) return;
                byte[] bytes = Utf.GetBytes(reply.Task.Result + "\n");
                pipe.Write(bytes, 0, bytes.Length);
                pipe.WaitForPipeDrain();
            } catch (IOException) {} catch (ObjectDisposedException) {}
            finally { TaskCompletionSource<string> unused; Waiting.TryRemove(id, out unused); Capacity.Release(); }
        }
    }
    static void Receive() {
        try {
            using (var reader = new StreamReader(Input, Utf, false, 65536)) {
                string row;
                while ((row = reader.ReadLine()) != null) {
                    int split = row.IndexOf(' '), id;
                    if (split < 1 || !Int32.TryParse(row.Substring(0,split),out id)) return;
                    TaskCompletionSource<string> target;
                    if (Waiting.TryRemove(id,out target)) target.TrySetResult(row.Substring(split+1));
                }
            }
        } finally { Environment.Exit(0); }
    }
    static void Serve(string dir) {
        PrepareDirectory(dir);
        string name = "papersail-public-" + Guid.NewGuid().ToString("N");
        string nonce = Guid.NewGuid().ToString("N");
        var greeting = Utf.GetBytes(nonce + "\n");
        var pipe = OpenPipe(name, true);
        new Thread(Receive) {IsBackground=true}.Start();
        Emit(Utf.GetBytes("ready " + name + " " + nonce + "\n"), new byte[0]);
        int next = 0;
        while (true) {
            Capacity.WaitOne();
            pipe.WaitForConnection();
            var current = pipe;
            pipe = OpenPipe(name, false);
            int id = ++next;
            ThreadPool.QueueUserWorkItem(delegate { Handle(current,id,greeting); });
        }
    }
    static int Main(string[] args) {
        try {
            if (args.Length == 2 && args[0] == "--broker") Serve(args[1]);
            else if (args.Length == 1 && (args[0] == "--wrap" || args[0] == "--unwrap")) Protect(args[0] == "--wrap");
            else return Run(args);
            return 0;
        } catch {
            Console.Error.WriteLine("{\"ok\":false,\"error\":\"PaperSail Public launcher unavailable\"}");
            return 1;
        }
    }
}
