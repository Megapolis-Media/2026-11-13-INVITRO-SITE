using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class Launcher : Form
{
    private const string Title = "Игры эфира ИНВИТРО";
    private const string Loopback = "127.0.0.1";
    private static readonly Color Ink = Color.FromArgb(11, 34, 49);
    private static readonly Color Teal = Color.FromArgb(0, 85, 100);
    private static readonly Color Paper = Color.FromArgb(239, 247, 248);
    private readonly string data;
    private readonly ServerProcess server = new ServerProcess();
    private readonly NotifyIcon tray;
    private readonly Stream iconStream;
    private readonly Icon appIcon;
    private readonly Icon trayIcon;
    private readonly ContextMenuStrip trayMenu = new ContextMenuStrip();
    private readonly ToolStripMenuItem trayDisplay = new ToolStripMenuItem("Открыть дисплей");
    private readonly ComboBox addresses = SelectBox("IP-адрес");
    private readonly ComboBox displays = SelectBox("Дисплей игры");
    private readonly NumericUpDown port = new NumericUpDown {
        AccessibleName = "Порт", Minimum = 1, Maximum = 65535, Dock = DockStyle.Fill,
    };
    private readonly Button apply = ActionButton("Запустить сервер", true);
    private readonly Button copy = ActionButton("Копировать", false);
    private readonly Button open = ActionButton("Открыть", false);
    private readonly TextBox displayUrl = new TextBox { ReadOnly = true, Dock = DockStyle.Fill, AccessibleName = "Ссылка на дисплей" };
    private readonly Label status = new Label { AutoSize = true, Dock = DockStyle.Fill, Text = "Запускаем сервер…" };
    private readonly WebView2 web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Paper };
    private ServerReady ready;
    private Task restart;
    private string filter;
    private string panelPath = "/admin";
    private bool prepared;
    private bool loaderConfigured;
    private bool exiting;
    private bool cleaned;

    private sealed class Preferences
    {
        public string address { get; set; }
        public int port { get; set; }
    }

    private sealed class Address
    {
        public string Ip;
        public string Name;
        public override string ToString() { return Ip + "   " + Name; }
    }

    public Launcher(string dataDirectory)
    {
        data = dataDirectory;
        Text = Title;
        iconStream = Assembly.GetExecutingAssembly().GetManifestResourceStream("ShowGames.Icon");
        appIcon = new Icon(iconStream);
        trayIcon = new Icon(appIcon, SystemInformation.SmallIconSize);
        Icon = appIcon;
        ClientSize = new Size(850, 790);
        MinimumSize = new Size(710, 570);
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        Font = new Font("Segoe UI", 10f);
        BackColor = Paper;
        ForeColor = Ink;
        Controls.Add(BuildWindow());

        var preferences = LoadPreferences();
        port.Value = preferences.port;
        PopulateAddresses(preferences.address);
        addresses.DropDown += delegate { PopulateAddresses(SelectedAddress); };
        displays.SelectedIndexChanged += delegate { RefreshDisplay(); };
        apply.Click += async delegate { await StartServer(); };
        copy.Click += delegate {
            if (displayUrl.Text.Length == 0) return;
            try { Clipboard.SetText(displayUrl.Text); status.Text = "Ссылка скопирована."; }
            catch (System.Runtime.InteropServices.ExternalException) { status.Text = "Буфер обмена занят. Повторите копирование."; }
        };
        open.Click += delegate { OpenDisplay(); };

        trayMenu.Items.Add("Открыть панель", null, delegate { Reveal(); });
        trayMenu.Items.Add(trayDisplay);
        trayMenu.Items.Add(new ToolStripSeparator());
        trayMenu.Items.Add("Выйти", null, async delegate { await Quit(); });
        trayDisplay.Click += delegate { OpenDisplay(); };
        tray = new NotifyIcon { Text = Title, Icon = trayIcon, ContextMenuStrip = trayMenu, Visible = true };
        tray.DoubleClick += delegate { Reveal(); };
        server.Exited += delegate {
            OnUi(delegate {
                if (exiting || (restart != null && !restart.IsCompleted) || server.Running) return;
                ready = null;
                RefreshDisplay();
                apply.Text = "Запустить сервер";
                status.Text = "Сервер остановлен. Нажмите «Запустить сервер».";
            });
        };
        RefreshDisplay();
        Shown += async delegate { await StartServer(); };
    }

    private Control BuildWindow()
    {
        var layout = new TableLayoutPanel { ColumnCount = 1, RowCount = 2, Dock = DockStyle.Fill, Margin = Padding.Empty };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        var settings = new TableLayoutPanel {
            ColumnCount = 1, RowCount = 3, Dock = DockStyle.Fill, AutoSize = true,
            Padding = new Padding(12, 8, 12, 8), Margin = Padding.Empty, BackColor = Color.White,
        };
        settings.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));

        var connection = new TableLayoutPanel { ColumnCount = 3, RowCount = 2, Dock = DockStyle.Fill, AutoSize = true, Margin = Padding.Empty };
        connection.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        connection.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 90));
        connection.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 188));
        connection.Controls.Add(FieldLabel("IP-адрес сервера"), 0, 0);
        connection.Controls.Add(FieldLabel("Порт"), 1, 0);
        connection.Controls.Add(addresses, 0, 1);
        connection.Controls.Add(port, 1, 1);
        connection.Controls.Add(apply, 2, 1);
        settings.Controls.Add(connection, 0, 0);

        var links = new TableLayoutPanel { ColumnCount = 4, RowCount = 2, Dock = DockStyle.Fill, AutoSize = true, Margin = new Padding(0, 4, 0, 0) };
        links.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 30));
        links.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 70));
        links.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 112));
        links.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 92));
        links.Controls.Add(FieldLabel("Дисплей"), 0, 0);
        links.Controls.Add(FieldLabel("Ссылка для браузера"), 1, 0);
        links.Controls.Add(displays, 0, 1);
        links.Controls.Add(displayUrl, 1, 1);
        links.Controls.Add(copy, 2, 1);
        links.Controls.Add(open, 3, 1);
        settings.Controls.Add(links, 0, 1);
        status.Margin = new Padding(3, 5, 3, 0);
        settings.Controls.Add(status, 0, 2);
        layout.Controls.Add(settings, 0, 0);
        web.Margin = Padding.Empty;
        layout.Controls.Add(web, 0, 1);
        return layout;
    }

    private static Label FieldLabel(string text)
    {
        return new Label { Text = text, AutoSize = true, Margin = new Padding(3, 2, 3, 0) };
    }

    private static ComboBox SelectBox(string label)
    {
        return new ComboBox { AccessibleName = label, Dock = DockStyle.Fill, DropDownStyle = ComboBoxStyle.DropDownList };
    }

    private static Button ActionButton(string text, bool primary)
    {
        var button = new Button {
            Text = text, Dock = DockStyle.Fill, MinimumSize = new Size(0, 32),
            FlatStyle = FlatStyle.Flat, UseVisualStyleBackColor = false, Cursor = Cursors.Hand,
            BackColor = primary ? Teal : Paper, ForeColor = primary ? Color.White : Ink,
        };
        button.FlatAppearance.BorderColor = primary ? Teal : Color.FromArgb(200, 220, 226);
        return button;
    }

    private string SelectedAddress { get { return (addresses.SelectedItem as Address ?? new Address { Ip = Loopback }).Ip; } }

    private void PopulateAddresses(string selected)
    {
        var values = (from adapter in NetworkInterface.GetAllNetworkInterfaces()
                      where adapter.OperationalStatus == OperationalStatus.Up
                      from unicast in adapter.GetIPProperties().UnicastAddresses
                      where unicast.Address.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(unicast.Address)
                      select new Address { Ip = unicast.Address.ToString(), Name = adapter.Name })
                      .GroupBy(item => item.Ip).Select(group => group.First()).OrderBy(item => item.Name).ToList();
        values.Insert(0, new Address { Ip = Loopback, Name = "Только этот компьютер" });
        addresses.BeginUpdate();
        addresses.Items.Clear();
        addresses.Items.AddRange(values.ToArray());
        addresses.SelectedItem = values.FirstOrDefault(item => item.Ip == selected) ?? values[0];
        addresses.EndUpdate();
    }

    private Preferences LoadPreferences()
    {
        try {
            var value = new JavaScriptSerializer().Deserialize<Preferences>(File.ReadAllText(Path.Combine(data, "launcher.json")));
            if (value != null && value.port >= 1 && value.port <= 65535) return value;
        } catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        catch (ArgumentException) { }
        catch (InvalidOperationException) { }
        return new Preferences { address = Loopback, port = 3139 };
    }

    private void SavePreferences(string address, int selectedPort)
    {
        string path = Path.Combine(data, "launcher.json");
        string temp = path + ".tmp";
        File.WriteAllText(temp, new JavaScriptSerializer().Serialize(new Preferences { address = address, port = selectedPort }));
        if (File.Exists(path)) File.Replace(temp, path, null);
        else File.Move(temp, path);
    }

    private async Task InitializePanel()
    {
        if (!loaderConfigured) {
            string folder = Path.Combine(data, "webview2", typeof(CoreWebView2Environment).Assembly.GetName().Version.ToString());
            Directory.CreateDirectory(folder);
            using (var source = Assembly.GetExecutingAssembly().GetManifestResourceStream("WebView2Loader.dll"))
            using (var target = File.Create(Path.Combine(folder, "WebView2Loader.dll"))) source.CopyTo(target);
            CoreWebView2Environment.SetLoaderDllFolderPath(folder);
            loaderConfigured = true;
        }
        var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(data, "webview2", "profile"));
        await web.EnsureCoreWebView2Async(environment);
        var view = web.CoreWebView2;
        view.Settings.AreDevToolsEnabled = false;
        view.Settings.AreDefaultContextMenusEnabled = false;
        view.Settings.AreBrowserAcceleratorKeysEnabled = false;
        view.WebResourceRequested += delegate(object sender, CoreWebView2WebResourceRequestedEventArgs args) {
            Uri url;
            if (IsLocal(args.Request.Uri, out url)) args.Request.Headers.SetHeader("X-Show-Games-Desktop", ready.key);
        };
        view.NavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs args) {
            if (args.Uri == "about:blank") return;
            Uri url;
            if (IsLocal(args.Uri, out url) && (url.AbsolutePath == "/admin" || url.AbsolutePath.StartsWith("/admin/", StringComparison.Ordinal))) {
                panelPath = url.AbsolutePath;
                return;
            }
            args.Cancel = true;
            OpenDisplayLink(args.Uri);
        };
        view.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs args) {
            args.Handled = true;
            OpenDisplayLink(args.Uri);
        };
    }

    private bool IsLocal(string text, out Uri url)
    {
        return Uri.TryCreate(text, UriKind.Absolute, out url) && ready != null &&
            url.GetLeftPart(UriPartial.Authority) == ready.local;
    }

    private void OpenDisplayLink(string uri)
    {
        Uri url;
        if (IsLocal(uri, out url) && url.AbsolutePath.StartsWith("/display/", StringComparison.Ordinal))
            OpenInBrowser(ready.display + url.AbsolutePath);
    }

    private Task StartServer()
    {
        if (exiting || (restart != null && !restart.IsCompleted)) return Task.FromResult(0);
        restart = RestartServer();
        return restart;
    }

    private async Task RestartServer()
    {
        string address = SelectedAddress;
        int selectedPort = (int)port.Value;
        string currentDisplay = (displays.SelectedItem as DisplayInfo ?? new DisplayInfo()).id;
        addresses.Enabled = port.Enabled = apply.Enabled = false;
        status.ForeColor = Ink;
        status.Text = "Запускаем сервер…";
        ready = null;
        RefreshDisplay();
        Exception failure = null;
        try {
            if (!prepared) {
                await Task.Run((Action)server.Prepare);
                prepared = true;
            }
            if (web.CoreWebView2 == null) await InitializePanel();
            await Task.Run((Action)server.Stop);
            if (exiting) return;
            ready = await server.Start(data, address, selectedPort);
            if (exiting) return;
            var view = web.CoreWebView2;
            if (filter != ready.local) {
                if (filter != null) view.RemoveWebResourceRequestedFilter(filter + "/*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
                filter = ready.local;
                view.AddWebResourceRequestedFilter(filter + "/*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
            }
            view.Navigate(ready.local + panelPath);
            displays.Items.Clear();
            displays.Items.AddRange(ready.displays);
            if (displays.Items.Count != 0) displays.SelectedItem = ready.displays.FirstOrDefault(item => item.id == currentDisplay) ?? ready.displays[0];
            RefreshDisplay();
            apply.Text = "Перезапустить сервер";
            status.Text = "Сервер работает   " + address + ":" + selectedPort;
            try { SavePreferences(address, selectedPort); }
            catch (IOException) { status.Text += "   ·   Настройки не сохранены"; }
            catch (UnauthorizedAccessException) { status.Text += "   ·   Настройки не сохранены"; }
        } catch (Exception error) { failure = error; }
        if (failure != null) {
            await Task.Run((Action)server.Stop);
            ready = null;
            RefreshDisplay();
            apply.Text = "Запустить сервер";
            status.ForeColor = Color.FromArgb(161, 46, 33);
            status.Text = failure is WebView2RuntimeNotFoundException ? "Для встроенного пульта нужен Microsoft Edge WebView2 Runtime." : failure.Message;
        }
        if (!exiting) addresses.Enabled = port.Enabled = apply.Enabled = true;
    }

    private void RefreshDisplay()
    {
        var display = displays.SelectedItem as DisplayInfo;
        displayUrl.Text = ready == null || display == null ? "" : ready.display + "/display/" + display.id;
        displays.Enabled = ready != null && displays.Items.Count != 0;
        copy.Enabled = open.Enabled = trayDisplay.Enabled = displayUrl.Text.Length != 0;
    }

    private void OpenDisplay()
    {
        if (displayUrl.Text.Length != 0) OpenInBrowser(displayUrl.Text);
    }

    private void OpenInBrowser(string url)
    {
        try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); }
        catch (Exception error) { status.Text = "Не удалось открыть браузер. " + error.Message; }
    }

    public void RevealFromOtherInstance() { OnUi(Reveal); }

    private void Reveal()
    {
        if (exiting) return;
        ShowInTaskbar = true;
        Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
    }

    private void OnUi(Action action)
    {
        try { BeginInvoke(action); } catch (InvalidOperationException) { }
    }

    private async Task Quit()
    {
        if (exiting) return;
        exiting = true;
        tray.Visible = false;
        Enabled = false;
        if (restart != null) await restart;
        web.Dispose();
        await Task.Run((Action)server.Dispose);
        cleaned = true;
        Close();
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!exiting && e.CloseReason == CloseReason.UserClosing) {
            e.Cancel = true;
            ShowInTaskbar = false;
            Hide();
            return;
        }
        if (!cleaned) {
            e.Cancel = true;
            BeginInvoke((Action)(async delegate { await Quit(); }));
            return;
        }
        base.OnFormClosing(e);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) {
            tray.Visible = false;
            tray.Dispose();
            trayMenu.Dispose();
            trayIcon.Dispose();
            appIcon.Dispose();
            iconStream.Dispose();
            if (!cleaned) server.Dispose();
        }
        base.Dispose(disposing);
    }
}
