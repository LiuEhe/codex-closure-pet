using System;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using Microsoft.Win32;

// Copy outside the installation before launching. Holding a read-only handle
// prevents replacing the installer between the last hash check and ShellExecute.
internal static class Update {
    private const string Key = @"\Software\e0ff68d1-aecc-523e-8eca-0a1566d39d7d";

    private static bool Installed(string hive, string directory) {
        return String.Equals(Registry.GetValue(hive + Key, "InstallLocation", null) as string,
                             directory, StringComparison.OrdinalIgnoreCase);
    }

    private static int Main(string[] args) {
        string application = null;
        bool exited = false;
        try {
            if (args.Length != 3 || !Path.IsPathRooted(args[1])) return 1;
            using (Process pet = Process.GetProcessById(Int32.Parse(args[0]))) {
                application = pet.MainModule.FileName;
                string directory = Path.GetDirectoryName(application);
                string mode;
                if (Installed("HKEY_CURRENT_USER", directory)) mode = "/currentuser";
                else if (Installed("HKEY_LOCAL_MACHINE", directory)) mode = "/allusers";
                else return 2;
                using (FileStream file = File.Open(args[1], FileMode.Open, FileAccess.Read, FileShare.Read))
                using (SHA256 hash = SHA256.Create()) {
                    string actual = BitConverter.ToString(hash.ComputeHash(file)).Replace("-", "");
                    if (!String.Equals(actual, args[2], StringComparison.OrdinalIgnoreCase)) return 3;
                    Console.WriteLine("ready");
                    Console.Out.Flush();
                    if (!pet.WaitForExit(60000)) return 4;
                    exited = true;
                    var start = new ProcessStartInfo(args[1], "/S --updated --force-run " + mode);
                    start.UseShellExecute = true;
                    if (mode == "/allusers") start.Verb = "runas";
                    using (Process installer = Process.Start(start)) {
                        file.Close();
                        installer.WaitForExit();
                        if (installer.ExitCode != 0) throw new InvalidOperationException();
                    }
                }
            }
            return 0;
        } catch {
            if (exited && File.Exists(application)) {
                try { Process.Start(application); } catch { }
            }
            return 5;
        }
    }
}
