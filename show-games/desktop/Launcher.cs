using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

[assembly: AssemblyTitle("Игры ИНВИТРО")]
[assembly: AssemblyProduct("Игры ИНВИТРО")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

internal sealed class Launcher : Form
{
    private const string Title = "Игры ИНВИТРО";
    private const string ReadyPrefix = "SHOW_GAMES_READY ";
    private const string ResourcePrefix = "Bundle/";
    private readonly string home;
    private readonly string runtime = Path.Combine(Path.GetTempPath(), "InvitroShowGames-" + Guid.NewGuid().ToString("N"));
    private readonly Button moderator = new Button { Text = "Игровая панель", Enabled = false, Dock = DockStyle.Fill };
    private readonly Button display = new Button { Text = "Дисплеи", Enabled = false, Dock = DockStyle.Fill };
    private readonly Label status = new Label { Text = "Запускаем игру…", Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft };
    private Process server;
    private string baseUrl;
    private bool starting = true;
    private bool closing;

    private Launcher(string home)
    {
        this.home = home;
        Text = Title;
        ClientSize = new Size(420, 170);
        MinimumSize = new Size(350, 185);
        StartPosition = FormStartPosition.CenterScreen;
        Font = new Font("Segoe UI", 10f);
        BackColor = Color.FromArgb(239, 247, 248);
        ForeColor = Color.FromArgb(11, 34, 49);

        var title = new Label {
            Text = Title, Font = new Font("Segoe UI", 17f, FontStyle.Bold),
            Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft,
        };
        var layout = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(14), ColumnCount = 2, RowCount = 3 };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 50));
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 50));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 40));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 51));
        layout.Controls.Add(title, 0, 0);
        layout.SetColumnSpan(title, 2);
        layout.Controls.Add(status, 0, 1);
        layout.SetColumnSpan(status, 2);
        layout.Controls.Add(moderator, 0, 2);
        layout.Controls.Add(display, 1, 2);
        Controls.Add(layout);

        moderator.Click += delegate { OpenWindow("/admin"); };
        display.Click += delegate { OpenWindow("/display"); };
        Shown += async delegate {
            try { await Task.Run((Action)StartServer); }
            catch (Exception error) { ShowError(error.Message); }
            finally {
                starting = false;
                if (closing) Close();
            }
        };
    }

    private void StartServer()
    {
        var assembly = Assembly.GetExecutingAssembly();
        Directory.CreateDirectory(runtime);
        string node = Path.Combine(runtime, "node.exe");
        using (var compressed = new GZipStream(assembly.GetManifestResourceStream("NodeRuntime"), CompressionMode.Decompress))
        using (var target = File.Create(node)) compressed.CopyTo(target);

        foreach (string resource in assembly.GetManifestResourceNames()) {
            if (!resource.StartsWith(ResourcePrefix, StringComparison.Ordinal)) continue;
            string path = Path.Combine(runtime, resource.Substring(ResourcePrefix.Length));
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            using (var source = assembly.GetManifestResourceStream(resource))
            using (var target = File.Create(path)) source.CopyTo(target);
        }

        string entry = Path.Combine(runtime, "show-games", "server.mjs");
        string data = Path.Combine(home, "Invitro-Show-Games-data");
        var start = new ProcessStartInfo(node, "\"" + entry + "\" --desktop \"" + data + "\"") {
            WorkingDirectory = runtime, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardOutput = true, RedirectStandardError = true, RedirectStandardInput = true,
            StandardErrorEncoding = Encoding.UTF8, StandardOutputEncoding = Encoding.UTF8,
        };
        start.EnvironmentVariables.Remove("NODE_OPTIONS");
        start.EnvironmentVariables.Remove("NODE_PATH");
        server = Process.Start(start);
        server.OutputDataReceived += delegate(object sender, DataReceivedEventArgs args) {
            if (args.Data == null || !args.Data.StartsWith(ReadyPrefix, StringComparison.Ordinal)) return;
            string url = args.Data.Substring(ReadyPrefix.Length);
            Dispatch(delegate {
                baseUrl = url;
                moderator.Enabled = display.Enabled = true;
                status.Text = "Выберите, какое окно открыть.";
            });
        };
        server.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs args) {
            if (args.Data != null && args.Data.StartsWith("Error:", StringComparison.Ordinal))
                Dispatch(delegate { status.Text = args.Data.Substring(6).Trim(); });
        };
        server.Exited += delegate {
            Dispatch(delegate {
                moderator.Enabled = display.Enabled = false;
                status.Text = "Локальный сервер остановлен. Перезапустите приложение.";
            });
        };
        server.BeginOutputReadLine();
        server.BeginErrorReadLine();
        server.EnableRaisingEvents = true;
    }

    private void Dispatch(Action action)
    {
        try { BeginInvoke((Action)delegate { if (!closing) action(); }); }
        catch (InvalidOperationException) { }
    }

    private void OpenWindow(string page)
    {
        string url = baseUrl + page;
        try {
            foreach (string folder in new[] {
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            }) {
                if (String.IsNullOrEmpty(folder)) continue;
                foreach (string executable in new[] { @"Microsoft\Edge\Application\msedge.exe", @"Google\Chrome\Application\chrome.exe" }) {
                    string path = Path.Combine(folder, executable);
                    if (!File.Exists(path)) continue;
                    Process.Start(new ProcessStartInfo(path, "--app=" + url) { UseShellExecute = false });
                    return;
                }
            }
            Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
        } catch (Exception error) { ShowError(error.Message); }
    }

    private static void ShowError(string message)
    {
        MessageBox.Show(message, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        closing = true;
        if (starting) {
            e.Cancel = true;
            return;
        }
        try {
            if (server != null && !server.HasExited) {
                server.StandardInput.Close();
                if (!server.WaitForExit(3000)) {
                    server.Kill();
                    server.WaitForExit(1000);
                }
            }
        } catch (InvalidOperationException) { }
        finally {
            if (server != null) server.Dispose();
            try { if (Directory.Exists(runtime)) Directory.Delete(runtime, true); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
        base.OnFormClosing(e);
    }

    [STAThread]
    private static void Main()
    {
        string home = AppDomain.CurrentDomain.BaseDirectory;
        string instance;
        using (var sha = SHA256.Create()) {
            instance = Convert.ToBase64String(sha.ComputeHash(Encoding.UTF8.GetBytes(home.ToUpperInvariant()))).Replace('/', '_');
        }
        bool owned;
        using (var mutex = new Mutex(true, "Local\\InvitroShowGames-" + instance, out owned)) {
            if (!owned) {
                MessageBox.Show("Откройте уже запущенное окно игр.", Title, MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            try {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                using (var launcher = new Launcher(home)) Application.Run(launcher);
            } finally { mutex.ReleaseMutex(); }
        }
    }
}
