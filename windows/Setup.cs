using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Threading.Tasks;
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

    internal static string Install(bool automaticUpdates)
    {
        using (PackageFiles.OpenLock())
        {
            PackageFiles.Recover();
            var installed = Directory.Exists(PackageFiles.Extension)
                ? PackageFiles.Manifest(PackageFiles.Extension) : null;
            var token = automaticUpdates ? PackageFiles.ReadToken() ?? PackageFiles.CreateToken() : null;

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
                        PackageFiles.WriteToken(staging, token);
                        PackageFiles.Replace(staging);
                    }
                    else PackageFiles.WriteToken(PackageFiles.Extension, token);
                }
                finally { PackageFiles.DeleteTemporary(staging); }
            }
            AutoUpdater.Register(automaticUpdates);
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

    internal static string FindChrome()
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

internal sealed class SetupForm : Form
{
    private static readonly string Language = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;
    private readonly CheckBox auto;
    private readonly Button install;
    private readonly Button copy;
    private readonly Button open;
    private readonly Label feedback;
    private readonly TextBox path;

    internal SetupForm()
    {
        Text = "Spool Setup";
        Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location);
        Font = new Font("Segoe UI", 11);
        BackColor = Color.White;
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        MinimizeBox = false;
        ClientSize = new Size(560, 320);
        AutoScaleMode = AutoScaleMode.Font;

        var layout = new TableLayoutPanel {
            Dock = DockStyle.Fill, Padding = new Padding(24, 17, 24, 16),
            ColumnCount = 1, RowCount = 7
        };
        Controls.Add(layout);
        for (var i = 0; i < layout.RowCount; i++)
            layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.Controls.Add(new Label {
            Text = "Spool", AutoSize = true, Font = new Font(Font.FontFamily, 26, FontStyle.Bold),
            Margin = new Padding(0, 0, 0, 10)
        });
        layout.Controls.Add(new Label {
            Text = CopyText("문서 폴더에 Spool을 준비합니다. 최초 한 번 Chrome에서 개발자 모드를 켜고 압축해제된 확장 프로그램을 로드하세요.",
                "Prepare Spool in Documents. In Chrome, turn on Developer mode and choose Load unpacked once.",
                "ドキュメントに Spool を準備します。初回のみ Chrome でデベロッパー モードを有効にして、パッケージ化されていない拡張機能を読み込みます。"),
            AutoSize = true, MaximumSize = new Size(500, 0), Margin = new Padding(0, 0, 0, 12)
        });
        path = new TextBox { Text = PackageFiles.Extension, ReadOnly = true, Dock = DockStyle.Top, Margin = new Padding(0, 0, 0, 10) };
        layout.Controls.Add(path);
        auto = new CheckBox {
            Text = CopyText("GitHub의 새 버전 자동 설치", "Install new versions from GitHub automatically", "GitHub の新しいバージョンを自動でインストール"),
            AutoSize = true, Margin = new Padding(0, 0, 0, 14)
        };
        try { auto.Checked = PackageFiles.ReadToken() != null; }
        catch (IOException) { }
        catch (ArgumentException) { }
        layout.Controls.Add(auto);
        var buttons = new FlowLayoutPanel { AutoSize = true, Dock = DockStyle.Top, WrapContents = true, Margin = Padding.Empty };
        layout.Controls.Add(buttons);
        install = AddButton(buttons, CopyText("설치 준비", "Set up Spool", "セットアップ"));
        copy = AddButton(buttons, CopyText("경로 복사", "Copy folder", "パスをコピー"));
        open = AddButton(buttons, CopyText("Chrome 열기", "Open Chrome", "Chrome を開く"));
        copy.Enabled = open.Enabled = Directory.Exists(PackageFiles.Extension);
        feedback = new Label { AutoSize = true, MaximumSize = new Size(500, 0), Margin = new Padding(0, 12, 0, 0), ForeColor = Color.FromArgb(76, 77, 72) };
        layout.Controls.Add(feedback);
        AcceptButton = install;
        install.Click += InstallClicked;
        copy.Click += delegate { CopyFolder(); };
        open.Click += delegate { OpenChrome(); };
    }

    private static string CopyText(string ko, string en, string ja)
    {
        return Language == "ko" ? ko : Language == "ja" ? ja : en;
    }

    private static Button AddButton(Control parent, string text)
    {
        var button = new Button { Text = text, AutoSize = true, MinimumSize = new Size(90, 36), Margin = new Padding(0, 0, 6, 0) };
        parent.Controls.Add(button);
        return button;
    }

    private async void InstallClicked(object sender, EventArgs args)
    {
        install.Enabled = auto.Enabled = false;
        bool enableAuto = auto.Checked;
        feedback.Text = CopyText("설치 파일 준비 중…", "Preparing Spool…", "準備中…");
        try
        {
            path.Text = await Task.Run(() => Setup.Install(enableAuto));
            copy.Enabled = open.Enabled = true;
            CopyFolder();
            OpenChrome();
        }
        catch (Exception error)
        {
            feedback.Text = CopyText("설치 준비 중 오류가 발생했습니다.", "Setup could not finish.", "セットアップを完了できませんでした。") + " " + error.Message;
        }
        finally { install.Enabled = auto.Enabled = true; }
    }

    private void CopyFolder()
    {
        try
        {
            Clipboard.SetText(path.Text);
            feedback.Text = CopyText("경로를 복사했습니다. 폴더 선택 창에 붙여넣으세요.",
                "Folder copied. Paste the path into Chrome’s folder picker.",
                "パスをコピーしました。Chrome のフォルダー選択画面に貼り付けてください。");
        }
        catch (System.Runtime.InteropServices.ExternalException)
        {
            path.Focus();
            path.SelectAll();
            feedback.Text = CopyText("위 경로를 복사해 Chrome에 붙여넣으세요.",
                "Copy the selected path into Chrome.",
                "選択したパスをコピーして Chrome に貼り付けてください。");
        }
    }

    private void OpenChrome()
    {
        try
        {
            var executable = Setup.FindChrome();
            if (executable == null)
            {
                feedback.Text = CopyText("Chrome 148 이상에서 chrome://extensions를 여세요.",
                    "In Chrome 148 or later, open chrome://extensions.",
                    "Chrome 148 以降で chrome://extensions を開いてください。");
                return;
            }
            Process.Start(new ProcessStartInfo(executable, "chrome://extensions") {
                UseShellExecute = true, WindowStyle = ProcessWindowStyle.Normal
            });
        }
        catch (System.ComponentModel.Win32Exception error) { feedback.Text = error.Message; }
    }
}
