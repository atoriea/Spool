using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32;

internal static class AutoUpdater
{
    internal const string HostName = "io.github.atoriea.spool";
    internal const string Origin = "chrome-extension://" + PackageFiles.ExtensionId + "/";
    private const string RegistryPath = @"Software\Google\Chrome\NativeMessagingHosts\" + HostName;
    private const string ReleasePage = "https://github.com/atoriea/Spool/releases/download/";
    private const string Latest = "https://api.github.com/repos/atoriea/Spool/releases/latest";
    private static readonly string HostManifest = Path.Combine(PackageFiles.CompanionFolder, "updater.json");

    internal static void Register(bool enabled)
    {
        if (!enabled)
        {
            bool registered;
            using (var key = Registry.CurrentUser.OpenSubKey(RegistryPath))
                registered = key != null && String.Equals(key.GetValue("") as string, HostManifest, StringComparison.OrdinalIgnoreCase);
            if (registered) Registry.CurrentUser.DeleteSubKey(RegistryPath, false);
            return;
        }
        if (File.Exists(HostManifest) && (File.GetAttributes(HostManifest) & FileAttributes.ReparsePoint) != 0)
            throw new IOException("The Spool updater configuration cannot be a link.");
        File.WriteAllText(HostManifest, PackageFiles.Json.Serialize(new {
            name = HostName,
            description = "Applies verified Spool releases from GitHub",
            path = PackageFiles.Companion,
            type = "stdio",
            allowed_origins = new[] { Origin }
        }));
        using (var key = Registry.CurrentUser.CreateSubKey(RegistryPath))
            key.SetValue("", HostManifest, RegistryValueKind.String);
    }

    internal static void Run()
    {
        var input = Console.OpenStandardInput();
        var output = Console.OpenStandardOutput();
        string result;
        try
        {
            var header = ReadExactly(input, 4);
            var size = BitConverter.ToInt32(header, 0);
            if (size <= 0 || size > 1024) throw new InvalidDataException("Invalid update request.");
            var request = PackageFiles.ReadObject(Encoding.UTF8.GetString(ReadExactly(input, size)));
            result = Update(request);
        }
        catch (Exception) { result = "error"; }
        var reply = Encoding.UTF8.GetBytes(PackageFiles.Json.Serialize(new { status = result }));
        var length = BitConverter.GetBytes(reply.Length);
        output.Write(length, 0, length.Length);
        output.Write(reply, 0, reply.Length);
        output.Flush();
    }

    private static byte[] ReadExactly(Stream stream, int count)
    {
        var buffer = new byte[count];
        int offset = 0;
        while (offset < count)
        {
            var read = stream.Read(buffer, offset, count - offset);
            if (read == 0) throw new EndOfStreamException();
            offset += read;
        }
        return buffer;
    }

    private static string Update(Dictionary<string, object> request)
    {
        if (PackageFiles.Text(request, "command") != "update") return "ignored";
        var running = PackageFiles.ParseVersion(PackageFiles.Text(request, "version"));
        if (running == null) return "ignored";
        using (PackageFiles.OpenLock())
        {
            PackageFiles.Recover();
            var token = PackageFiles.ReadToken();
            if (String.IsNullOrEmpty(token) || PackageFiles.Text(request, "token") != token) return "ignored";
            var installed = PackageFiles.Manifest(PackageFiles.Extension);
            var version = PackageFiles.ParseVersion(PackageFiles.Text(installed, "version"));
            if (version > running) return "updated";
            if (version != running) return "ignored";

            ServicePointManager.SecurityProtocol = SecurityProtocolType.SystemDefault;
            using (var client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false }))
            {
                client.DefaultRequestHeaders.UserAgent.ParseAdd("Spool-Windows-Updater/1.0");
                client.Timeout = TimeSpan.FromSeconds(8);
                client.MaxResponseContentBufferSize = PackageFiles.MaxArchive;
                var release = PackageFiles.ReadObject(Encoding.UTF8.GetString(Fetch(client, new Uri(Latest), 0)));
                var tag = PackageFiles.Text(release, "tag_name");
                var published = PackageFiles.ParseVersion(tag);
                if (published == null || published <= version) return "current";
                if (Convert.ToBoolean(release["prerelease"]) || Convert.ToBoolean(release["draft"])) return "ignored";
                var url = ReleasePage + tag + "/Spool.zip";
                var asset = ((IEnumerable)release["assets"]).OfType<Dictionary<string, object>>()
                    .SingleOrDefault(item => PackageFiles.Text(item, "name") == "Spool.zip" &&
                                             PackageFiles.Text(item, "browser_download_url") == url);
                if (asset == null) return "manual";
                var digest = PackageFiles.Text(asset, "digest");
                if (digest == null || !Regex.IsMatch(digest, @"\Asha256:[0-9a-fA-F]{64}\z")) return "manual";
                var size = Convert.ToInt64(asset["size"]);
                if (size <= 0 || size > PackageFiles.MaxArchive) return "manual";
                var bytes = Fetch(client, new Uri(url), 1);
                if (bytes.LongLength != size || !VerifyDigest(bytes, digest)) return "error";
                using (var archive = new MemoryStream(bytes))
                    return Apply(archive, published, installed, token);
            }
        }
    }

    private static byte[] Fetch(HttpClient client, Uri url, int redirects)
    {
        using (var response = client.GetAsync(url).GetAwaiter().GetResult())
        {
            if ((int)response.StatusCode >= 300 && (int)response.StatusCode < 400)
            {
                var destination = response.Headers.Location;
                if (redirects == 0 || destination == null || !destination.IsAbsoluteUri ||
                    destination.Scheme != Uri.UriSchemeHttps || !destination.IsDefaultPort ||
                    (destination.Host != "release-assets.githubusercontent.com" && destination.Host != "objects.githubusercontent.com"))
                    throw new IOException("Unexpected update download location.");
                return Fetch(client, destination, redirects - 1);
            }
            response.EnsureSuccessStatusCode();
            return response.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult();
        }
    }

    internal static bool VerifyDigest(byte[] bytes, string expected)
    {
        using (var sha = SHA256.Create())
        {
            var actual = "sha256:" + BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-", "");
            return String.Equals(actual, expected, StringComparison.OrdinalIgnoreCase);
        }
    }

    internal static string Apply(Stream archive, Version version, Dictionary<string, object> installed, string token)
    {
        var staging = PackageFiles.Stage(archive);
        try
        {
            var next = PackageFiles.Manifest(staging);
            if (PackageFiles.ParseVersion(PackageFiles.Text(next, "version")) != version) return "error";
            if (!PackageFiles.SameGrants(installed, next)) return "manual";
            PackageFiles.WriteToken(staging, token);
            PackageFiles.Replace(staging);
            return "updated";
        }
        finally { PackageFiles.DeleteTemporary(staging); }
    }
}
