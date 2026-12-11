using System;
using System.Drawing;
using System.Globalization;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed class SetupForm : Form
{
    private enum Step { Prepare, Preparing, OpenChrome, DeveloperMode, LoadExtension, Finish }

    private static readonly string Language = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName;
    private static readonly Color Ink = Color.FromArgb(37, 34, 30);
    private static readonly Color Muted = Color.FromArgb(99, 92, 84);
    private static readonly Color Accent = Color.FromArgb(148, 63, 28);

    private readonly Func<string> prepare;
    private readonly Func<bool> openChrome;
    private readonly Label stepLabel;
    private readonly Label title;
    private readonly Label description;
    private readonly Label feedback;
    private readonly ProgressBar progress;
    private readonly TextBox path;
    private readonly Button next;
    private readonly Button back;
    private readonly Button manual;
    private Step current;
    private bool openingChrome;

    internal SetupForm() : this(Setup.Install, Setup.OpenExtensionsPage) { }

    internal SetupForm(Func<string> prepare, Func<bool> openChrome)
    {
        this.prepare = prepare;
        this.openChrome = openChrome;
        Text = L("Spool 설치", "Spool Setup", "Spool のセットアップ");
        Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location);
        Font = new Font("Segoe UI", 11);
        BackColor = Color.FromArgb(250, 247, 241);
        ForeColor = Ink;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(560, 330);
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        AutoScaleMode = AutoScaleMode.Font;

        var layout = new TableLayoutPanel {
            Dock = DockStyle.Fill, Padding = new Padding(24, 20, 24, 16),
            ColumnCount = 1, RowCount = 7
        };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        for (var i = 0; i < 5; i++) layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        Controls.Add(layout);

        stepLabel = AddLabel(layout, 0, 10, Accent, 11);
        title = AddLabel(layout, 1, 24, Ink, 10);
        title.Name = "wizard-title";
        description = AddLabel(layout, 2, 11, Ink, 14);

        progress = new ProgressBar {
            Name = "wizard-progress", Dock = DockStyle.Top, Height = 8, Style = ProgressBarStyle.Marquee,
            MarqueeAnimationSpeed = 25, Margin = new Padding(0, 0, 0, 11)
        };
        layout.Controls.Add(progress, 0, 3);

        var folder = new TableLayoutPanel {
            AutoSize = true, Dock = DockStyle.Top, ColumnCount = 2, RowCount = 1, Margin = Padding.Empty
        };
        folder.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        folder.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        path = new TextBox { Dock = DockStyle.Fill, ReadOnly = true, Margin = new Padding(0, 5, 8, 0),
            AccessibleName = L("Spool 폴더 경로", "Spool folder path", "Spool フォルダーのパス") };
        folder.Controls.Add(path, 0, 0);
        var copy = MakeButton(folder, L("경로 복사", "Copy path", "パスをコピー"), CopyFolder);
        copy.Margin = Padding.Empty;
        layout.Controls.Add(folder, 0, 4);

        feedback = AddLabel(layout, 5, 10, Muted, 0);
        feedback.Dock = DockStyle.Fill;
        feedback.Padding = new Padding(0, 8, 0, 0);
        feedback.AutoEllipsis = true;

        var actions = new FlowLayoutPanel {
            AutoSize = true, Dock = DockStyle.Top, FlowDirection = FlowDirection.RightToLeft,
            WrapContents = false, Margin = Padding.Empty
        };
        layout.Controls.Add(actions, 0, 6);
        next = MakeButton(actions, "", Advance);
        next.Name = "wizard-next";
        next.Margin = Padding.Empty;
        next.BackColor = Ink;
        next.ForeColor = Color.White;
        next.FlatAppearance.BorderColor = Ink;
        next.FlatAppearance.MouseOverBackColor = Color.FromArgb(65, 61, 55);
        back = MakeButton(actions, L("이전", "Back", "戻る"), GoBack);
        manual = MakeButton(actions, L("직접 열었어요", "I opened it", "手動で開きました"), () => ShowStep(Step.DeveloperMode));
        manual.Name = "wizard-manual";
        AcceptButton = next;
        FormClosing += (sender, args) => { if (current == Step.Preparing || openingChrome) args.Cancel = true; };
        ShowStep(Step.Prepare);
    }

    private static string L(string ko, string en, string ja)
    {
        return Language == "ko" ? ko : Language == "ja" ? ja : en;
    }

    private Label AddLabel(TableLayoutPanel parent, int row, int size, Color color, int bottom)
    {
        var label = new Label {
            AutoSize = true, MaximumSize = new Size(500, 0), ForeColor = color,
            Font = new Font(Font.FontFamily, size, size == 24 ? FontStyle.Bold : FontStyle.Regular),
            Margin = new Padding(0, 0, 0, bottom)
        };
        parent.Controls.Add(label, 0, row);
        return label;
    }

    private static Button MakeButton(Control parent, string text, Action select)
    {
        var button = new Button {
            Text = text, AutoSize = true, MinimumSize = new Size(88, 36), FlatStyle = FlatStyle.Flat,
            Padding = new Padding(8, 0, 8, 0), Margin = new Padding(0, 0, 8, 0)
        };
        button.FlatAppearance.BorderColor = Color.FromArgb(198, 189, 176);
        button.Click += (sender, args) => select();
        parent.Controls.Add(button);
        return button;
    }

    private void ShowStep(Step step)
    {
        current = step;
        feedback.Text = "";
        var number = Math.Max(1, (int)step);
        stepLabel.Text = L("Spool 설치  ·  ", "Spool Setup  ·  ", "Spool セットアップ  ·  ") + number + " / 5";
        progress.Visible = step == Step.Preparing;
        path.Parent.Visible = step == Step.LoadExtension;
        back.Visible = step == Step.DeveloperMode || step == Step.LoadExtension;
        manual.Visible = false;
        next.Visible = step != Step.Preparing;
        next.Text = L("다음", "Next", "次へ");

        switch (step)
        {
            case Step.Prepare:
                title.Text = L("Spool 설치를 시작할게요", "Set up Spool", "Spool をセットアップ");
                description.Text = L(
                    "Spool 파일을 문서 폴더에 준비한 뒤 Chrome에 등록합니다. Chrome 148 이상이 필요합니다.",
                    "Setup prepares Spool in Documents and guides you through adding it to Chrome. Use Chrome 148 or later.",
                    "ドキュメントに Spool を準備してから Chrome に登録します。Chrome 148 以降が必要です。");
                break;
            case Step.Preparing:
                title.Text = L("설치 파일 준비 중", "Preparing your files", "インストールファイルを準備中");
                description.Text = L(
                    "파일을 준비하면 다음 화면으로 넘어갑니다.",
                    "Setup will continue when the files are ready.",
                    "ファイルの準備が完了すると次の画面に進みます。");
                break;
            case Step.OpenChrome:
                title.Text = L("확장 프로그램 화면 열기", "Open the extensions page", "拡張機能ページを開く");
                description.Text = L(
                    "파일 준비가 끝났습니다. 아래 버튼을 누르면 Chrome의 확장 프로그램 관리 화면이 열립니다.",
                    "Your files are ready. Use the button below to open the extensions page in Chrome.",
                    "ファイルの準備ができました。下のボタンで Chrome の拡張機能ページを開きます。");
                next.Text = L("Chrome 확장 프로그램 열기", "Open Chrome extensions", "Chrome の拡張機能を開く");
                break;
            case Step.DeveloperMode:
                title.Text = L("개발자 모드 켜기", "Turn on Developer mode", "デベロッパー モードを有効にする");
                description.Text = L(
                    "Chrome 확장 프로그램 화면의 오른쪽 위에서 ‘개발자 모드’를 켜세요. 켠 뒤 여기로 돌아와 ‘다음’을 누르세요.",
                    "In Chrome, turn on Developer mode at the top right of the extensions page. Then return here and click Next.",
                    "Chrome の拡張機能ページの右上で「デベロッパー モード」を有効にします。ここに戻って「次へ」を押してください。");
                break;
            case Step.LoadExtension:
                title.Text = L("Chrome에 Spool 등록하기", "Add Spool to Chrome", "Chrome に Spool を登録");
                description.Text = L(
                    "Chrome에서 ‘압축해제된 확장 프로그램을 로드합니다’를 누르고 아래 폴더를 선택하세요. 같은 폴더에서 설치한 Spool이 있으면 그 카드의 새로고침 버튼을 누르세요.",
                    "In Chrome, click Load unpacked and select the folder below. If Spool is already loaded from that folder, click Reload on its card.",
                    "Chrome で「パッケージ化されていない拡張機能を読み込む」を押し、下のフォルダーを選択します。同じフォルダーの Spool がある場合は、カードの再読み込みを押します。");
                next.Text = L("등록했어요", "Spool is added", "登録しました");
                break;
            case Step.Finish:
                title.Text = L("Spool을 사용할 수 있어요", "Spool is ready", "Spool の準備ができました");
                description.Text = L(
                    "Chrome 도구 모음의 ‘확장 프로그램’ 메뉴에서 Spool을 여세요. 자동 업데이트는 Spool의 설정에서 켜거나 끌 수 있습니다.",
                    "Open Spool from Chrome’s Extensions menu. You can turn automatic updates on or off in Spool settings.",
                    "Chrome の「拡張機能」メニューから Spool を開きます。自動アップデートは Spool の設定で切り替えられます。");
                next.Text = L("완료", "Finish", "完了");
                break;
        }
        if (next.Visible) next.Focus();
    }

    private async void Advance()
    {
        switch (current)
        {
            case Step.Prepare:
                ShowStep(Step.Preparing);
                try {
                    path.Text = await Task.Run(prepare);
                    ShowStep(Step.OpenChrome);
                }
                catch (Exception error) {
                    ShowStep(Step.Prepare);
                    feedback.Text = L("파일을 준비하지 못했어요.", "Could not prepare Spool.", "Spool を準備できませんでした。") + " " + error.Message;
                }
                break;
            case Step.OpenChrome:
                await OpenChrome();
                break;
            case Step.DeveloperMode:
                ShowStep(Step.LoadExtension);
                break;
            case Step.LoadExtension:
                ShowStep(Step.Finish);
                break;
            case Step.Finish:
                Close();
                break;
        }
    }

    private void GoBack()
    {
        ShowStep(current == Step.LoadExtension ? Step.DeveloperMode : Step.OpenChrome);
    }

    private async Task OpenChrome()
    {
        if (openingChrome) return;
        openingChrome = true;
        next.Enabled = false;
        manual.Visible = false;
        feedback.Text = L("Chrome을 여는 중…", "Opening Chrome…", "Chrome を開いています…");
        try {
            if (await Task.Run(openChrome)) {
                ShowStep(Step.DeveloperMode);
                return;
            }
        }
        catch (System.ComponentModel.Win32Exception) { }
        catch (System.IO.IOException) { }
        finally {
            openingChrome = false;
            next.Enabled = true;
        }

        feedback.Text = L("Chrome에서 직접 여세요. ", "In Chrome 148 or later, open ", "Chrome 148 以降で開いてください。 ") + Setup.ExtensionsPage;
        manual.Visible = true;
    }

    private void CopyFolder()
    {
        try {
            Clipboard.SetText(path.Text);
            feedback.Text = L("폴더 경로를 복사했어요.", "Folder path copied.", "フォルダーのパスをコピーしました。");
        }
        catch (System.Runtime.InteropServices.ExternalException) {
            path.Focus();
            path.SelectAll();
            feedback.Text = L("선택된 경로를 복사하세요.", "Copy the selected path.", "選択したパスをコピーしてください。");
        }
    }
}
