using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using Microsoft.Win32;

// Keep the installer locked against replacement through ShellExecute.
internal static class Update {
    private const string Key = @"\Software\e0ff68d1-aecc-523e-8eca-0a1566d39d7d";

    private static bool Installed(string hive, string directory) {
        return String.Equals(Registry.GetValue(hive + Key, "InstallLocation", null) as string,
                             directory, StringComparison.OrdinalIgnoreCase);
    }

    [STAThread]
    private static int Main(string[] args) {
        try {
            if (args.Length != 3 || !Path.IsPathRooted(args[1])) return 1;
            using (Process pet = Process.GetProcessById(Int32.Parse(args[0]))) {
                string directory = Path.GetDirectoryName(pet.MainModule.FileName);
                string mode;
                if (Installed("HKEY_CURRENT_USER", directory)) mode = "/currentuser";
                else if (Installed("HKEY_LOCAL_MACHINE", directory)) mode = "/allusers";
                else return 2;
                using (FileStream file = File.Open(args[1], FileMode.Open, FileAccess.Read, FileShare.Read))
                using (SHA256 hash = SHA256.Create()) {
                    string actual = BitConverter.ToString(hash.ComputeHash(file)).Replace("-", "");
                    if (!String.Equals(actual, args[2], StringComparison.OrdinalIgnoreCase)) return 3;
                    if (pet.HasExited) return 4;
                    // NSIS reuses the registered directory in update mode. Leave its
                    // progress and finish pages visible, including the launch checkbox.
                    var start = new ProcessStartInfo(args[1], "--updated " + mode);
                    start.UseShellExecute = true;
                    start.WindowStyle = ProcessWindowStyle.Normal;
                    start.WorkingDirectory = Path.GetDirectoryName(args[1]);
                    if (mode == "/allusers") start.Verb = "runas";
                    Console.WriteLine("launching");
                    Console.Out.Flush();
                    using (Process installer = Process.Start(start)) {
                        if (installer == null || installer.HasExited) return 5;
                        Console.WriteLine("started");
                    }
                }
            }
            return 0;
        } catch (Win32Exception error) {
            if (error.NativeErrorCode == 1223) return 6;
            if (error.NativeErrorCode == 5) return 7;
            return 5;
        } catch {
            return 5;
        }
    }
}
