using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

internal static class PackageFiles
{
    internal const string ExtensionId = "bebikjonnlkphjpadnfmgjejppcckoaj";
    internal const string Marker = "spool-managed.json";
    internal const int MaxArchive = 32 * 1024 * 1024;
    internal static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 2 * 1024 * 1024 };
    internal static string Root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "Spool");
    internal static readonly string CompanionFolder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Spool");
    internal static readonly string Companion = Path.Combine(CompanionFolder, "Spool Setup.exe");
    internal static string Extension { get { return Path.Combine(Root, "Extension"); } }
    private static string Previous { get { return Path.Combine(Root, "Extension.previous"); } }
    private static readonly string[] GrantFields = {
        "permissions", "optional_permissions", "host_permissions", "optional_host_permissions",
        "content_security_policy", "externally_connectable", "content_scripts", "web_accessible_resources", "update_url"
    };

    internal static FileStream OpenLock()
    {
        if (!Path.IsPathRooted(Root)) throw new IOException("Windows could not locate the Documents folder.");
        Directory.CreateDirectory(Root);
        CheckDirectory(Root);
        CheckDirectory(Extension);
        CheckDirectory(Previous);
        return new FileStream(Path.Combine(Root, "install.lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
    }

    internal static void Recover()
    {
        if (!Directory.Exists(Previous)) return;
        if (!Directory.Exists(Extension)) Directory.Move(Previous, Extension);
        else DeleteTemporary(Previous);
    }

    internal static void CheckDirectory(string path)
    {
        if (Directory.Exists(path) && (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
            throw new IOException("The Spool folder cannot be a link to another directory.");
    }

    internal static Dictionary<string, object> ReadObject(string text)
    {
        return Json.Deserialize<Dictionary<string, object>>(text);
    }

    internal static string Text(Dictionary<string, object> values, string key)
    {
        object value;
        return values.TryGetValue(key, out value) ? value as string : null;
    }

    internal static Version ParseVersion(string value)
    {
        if (value == null || !Regex.IsMatch(value, @"\Av?\d{1,5}\.\d{1,5}\.\d{1,5}(?:\.\d{1,5})?\z"))
            return null;
        var version = Version.Parse(value.TrimStart('v'));
        return new Version(version.Major, version.Minor, version.Build, Math.Max(0, version.Revision));
    }

    internal static Dictionary<string, object> Manifest(string folder)
    {
        var manifest = ReadObject(File.ReadAllText(Path.Combine(folder, "manifest.json")));
        var key = Convert.FromBase64String(Text(manifest, "key") ?? "");
        string id;
        using (var hash = SHA256.Create())
        {
            id = string.Concat(hash.ComputeHash(key).Take(16)
                .SelectMany(b => new[] { (char)('a' + (b >> 4)), (char)('a' + (b & 15)) }));
        }
        if (id != ExtensionId || Convert.ToInt32(manifest["manifest_version"]) != 3 || ParseVersion(Text(manifest, "version")) == null)
            throw new InvalidDataException("The archive is not a Spool extension package.");
        return manifest;
    }

    internal static bool SameGrants(Dictionary<string, object> previous, Dictionary<string, object> next)
    {
        return GrantFields.All(key => SerializeField(previous, key) == SerializeField(next, key));
    }

    private static string SerializeField(Dictionary<string, object> manifest, string key)
    {
        object value;
        return manifest.TryGetValue(key, out value) ? Json.Serialize(value) : "";
    }

    internal static ManagedInstallation ReadManagedInstallation()
    {
        var marker = Path.Combine(Extension, Marker);
        if (!File.Exists(marker)) return null;
        if ((File.GetAttributes(marker) & FileAttributes.ReparsePoint) != 0)
            throw new IOException("The Spool update marker cannot be a link.");
        var values = ReadObject(File.ReadAllText(marker));
        var token = Text(values, "token");
        if (token == null || !Regex.IsMatch(token, @"\A[A-Za-z0-9+/]{32}\z")) return null;

        object enabled;
        // Version 3.7.0 wrote the token only for installs that opted in.
        var optedIn = !values.TryGetValue("automaticUpdates", out enabled) || (enabled is bool && (bool)enabled);
        return new ManagedInstallation(token, optedIn);
    }

    internal static string CreateToken()
    {
        var bytes = new byte[24];
        using (var random = RandomNumberGenerator.Create()) random.GetBytes(bytes);
        return Convert.ToBase64String(bytes);
    }

    internal static void WriteManagedInstallation(string directory, ManagedInstallation managed)
    {
        var marker = Path.Combine(directory, Marker);
        if (File.Exists(marker) && (File.GetAttributes(marker) & FileAttributes.ReparsePoint) != 0)
            throw new IOException("The Spool update marker cannot be a link.");
        File.WriteAllText(marker, Json.Serialize(new { token = managed.Token, automaticUpdates = managed.AutomaticUpdates }));
    }

    internal static string Stage(Stream stream)
    {
        var staging = Path.Combine(Root, "stage-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(staging);
        try
        {
            using (var archive = new ZipArchive(stream, ZipArchiveMode.Read))
            {
                if (archive.Entries.Count > 512) throw new InvalidDataException("Too many files in the Spool archive.");
                long total = 0;
                var buffer = new byte[81920];
                foreach (var entry in archive.Entries)
                {
                    var name = entry.FullName.TrimEnd('/');
                    if (name.Split('/').Any(part => !Regex.IsMatch(part, @"\A[A-Za-z0-9_.-]+\z") ||
                        part.EndsWith(".") || Regex.IsMatch(part, @"\A(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|\z)", RegexOptions.IgnoreCase)) ||
                        String.Equals(name, Marker, StringComparison.OrdinalIgnoreCase))
                        throw new InvalidDataException("Invalid path in the Spool archive.");
                    if (entry.Name.Length == 0) continue;
                    var path = Path.GetFullPath(Path.Combine(staging, name.Replace('/', Path.DirectorySeparatorChar)));
                    if (!path.StartsWith(staging + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                        throw new InvalidDataException("Invalid path in the Spool archive.");
                    Directory.CreateDirectory(Path.GetDirectoryName(path));
                    using (var source = entry.Open())
                    using (var destination = new FileStream(path, FileMode.CreateNew))
                    {
                        int read;
                        while ((read = source.Read(buffer, 0, buffer.Length)) != 0)
                        {
                            total += read;
                            if (total > 64L * 1024 * 1024) throw new InvalidDataException("The Spool archive is too large.");
                            destination.Write(buffer, 0, read);
                        }
                    }
                }
            }
            Manifest(staging);
            foreach (var file in new[] { "background.js", "popup.js", "popup.html", "media.js", "media.html", "_locales/en/messages.json" })
                if (!File.Exists(Path.Combine(staging, file))) throw new InvalidDataException("Missing file in Spool archive: " + file);
            return staging;
        }
        catch
        {
            DeleteTemporary(staging);
            throw;
        }
    }

    internal static void Replace(string staging)
    {
        if (Directory.Exists(Extension)) Directory.Move(Extension, Previous);
        try { Directory.Move(staging, Extension); }
        catch
        {
            if (Directory.Exists(Previous)) Directory.Move(Previous, Extension);
            throw;
        }
        if (Directory.Exists(Previous))
        {
            try { DeleteTemporary(Previous); }
            catch (IOException) { /* Retry removal at the next update. */ }
            catch (UnauthorizedAccessException) { /* Retry removal at the next update. */ }
        }
    }

    internal static void DeleteTemporary(string path)
    {
        var resolved = Path.GetFullPath(path);
        if (!String.Equals(Path.GetDirectoryName(resolved), Root, StringComparison.OrdinalIgnoreCase) ||
            (resolved != Previous && !Regex.IsMatch(Path.GetFileName(resolved), @"\Astage-[0-9a-f]{32}\z")))
            throw new IOException("Unexpected Spool staging path.");
        CheckDirectory(resolved);
        if (Directory.Exists(resolved)) Directory.Delete(resolved, true);
    }
}

internal sealed class ManagedInstallation
{
    internal readonly string Token;
    internal readonly bool AutomaticUpdates;

    internal ManagedInstallation(string token, bool automaticUpdates)
    {
        Token = token;
        AutomaticUpdates = automaticUpdates;
    }
}
