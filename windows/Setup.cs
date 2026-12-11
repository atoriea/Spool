using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;
using Microsoft.Win32;

internal static class Setup
{
    [STAThread]
    private static void Main(string[] args)
    {
        if (args.Length != 0)
        {
            if (args[0] == AutoUpdater.Origin) AutoUpdater.Run();
            return;
        }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new SetupForm());
    }

    internal static string Install()
    {
        using (PackageFiles.OpenLock())
        {
            PackageFiles.Recover();
            var installed = Directory.Exists(PackageFiles.Extension)
                ? PackageFiles.Manifest(PackageFiles.Extension) : null;
            var managed = PackageFiles.ReadManagedInstallation() ?? new ManagedInstallation(PackageFiles.CreateToken(), false);

            if (!Path.IsPathRooted(PackageFiles.CompanionFolder))
                throw new IOException("Windows could not locate the local app data folder.");
            Directory.CreateDirectory(PackageFiles.CompanionFolder);
            PackageFiles.CheckDirectory(PackageFiles.CompanionFolder);
            CopyCompanion();

            var assembly = Assembly.GetExecutingAssembly();
            using (var resource = assembly.GetManifestResourceStream("Spool.zip"))
            {
                var staging = PackageFiles.Stage(resource);
                try
                {
                    var bundled = PackageFiles.Manifest(staging);
                    if (installed == null || PackageFiles.ParseVersion(PackageFiles.Text(bundled, "version")) >=
                        PackageFiles.ParseVersion(PackageFiles.Text(installed, "version")))
                    {
                        PackageFiles.WriteManagedInstallation(staging, managed);
                        PackageFiles.Replace(staging);
                    }
                    else PackageFiles.WriteManagedInstallation(PackageFiles.Extension, managed);
                }
                finally { PackageFiles.DeleteTemporary(staging); }
            }
            AutoUpdater.Register();
            return PackageFiles.Extension;
        }
    }

    private static void CopyCompanion()
    {
        var source = Assembly.GetExecutingAssembly().Location;
        var destination = PackageFiles.Companion;
        if (String.Equals(source, destination, StringComparison.OrdinalIgnoreCase)) return;
        if (File.Exists(destination) && (File.GetAttributes(destination) & FileAttributes.ReparsePoint) != 0)
            throw new IOException("The Spool updater cannot be a link.");
        var next = Path.Combine(PackageFiles.CompanionFolder, Guid.NewGuid().ToString("N") + ".exe");
        try
        {
            File.Copy(source, next);
            if (File.Exists(destination)) File.Replace(next, destination, null);
            else File.Move(next, destination);
        }
        finally { File.Delete(next); }
    }

    internal const string ExtensionsPage = "chrome://extensions/";

    internal static bool OpenExtensionsPage()
    {
        var executable = FindChrome();
        if (executable == null) return false;
        using (Process.Start(ChromeStartInfo(executable))) { }
        return true;
    }

    internal static ProcessStartInfo ChromeStartInfo(string executable)
    {
        return new ProcessStartInfo(executable, "--new-window " + ExtensionsPage) {
            UseShellExecute = false, WindowStyle = ProcessWindowStyle.Normal
        };
    }

    private static string FindChrome()
    {
        const string appPaths = @"Software\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe";
        foreach (var hive in new[] { Registry.CurrentUser, Registry.LocalMachine })
        {
            using (var key = hive.OpenSubKey(appPaths))
            {
                var executable = key == null ? null : key.GetValue("") as string;
                if (IsSupportedChrome(executable)) return executable;
            }
        }
        foreach (var folder in new[] { Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86, Environment.SpecialFolder.LocalApplicationData })
        {
            var executable = Path.Combine(Environment.GetFolderPath(folder), @"Google\Chrome\Application\chrome.exe");
            if (IsSupportedChrome(executable)) return executable;
        }
        return null;
    }

    private static bool IsSupportedChrome(string path)
    {
        return path != null && Path.IsPathRooted(path) && File.Exists(path) &&
            FileVersionInfo.GetVersionInfo(path).ProductMajorPart >= 148;
    }
}
