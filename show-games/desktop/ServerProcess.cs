using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

internal sealed class DisplayInfo
{
    public string id { get; set; }
    public string title { get; set; }
    public override string ToString() { return title; }
}

internal sealed class ServerReady
{
    public string local { get; set; }
    public string display { get; set; }
    public string key { get; set; }
    public DisplayInfo[] displays { get; set; }
}

internal sealed class ServerProcess : IDisposable
{
    private const string ReadyPrefix = "SHOW_GAMES_READY ";
    private const string ErrorPrefix = "SHOW_GAMES_ERROR ";
    private readonly string runtime = Path.Combine(Path.GetTempPath(), "InvitroShowGames-" + Guid.NewGuid().ToString("N"));
    private Process child;
    public event Action<ServerProcess> Exited;
    public bool Running
    {
        get { try { return child != null && !child.HasExited; } catch (InvalidOperationException) { return false; } }
    }

    public void Prepare()
    {
        Directory.CreateDirectory(runtime);
        var assembly = Assembly.GetExecutingAssembly();
        using (var compressed = new GZipStream(assembly.GetManifestResourceStream("NodeRuntime"), CompressionMode.Decompress))
        using (var target = File.Create(Path.Combine(runtime, "node.exe"))) compressed.CopyTo(target);

        const string prefix = "Bundle/";
        foreach (string resource in assembly.GetManifestResourceNames()) {
            if (!resource.StartsWith(prefix, StringComparison.Ordinal)) continue;
            string path = Path.Combine(runtime, resource.Substring(prefix.Length));
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            using (var source = assembly.GetManifestResourceStream(resource))
            using (var target = File.Create(path)) source.CopyTo(target);
        }
    }

    public async Task<ServerReady> Start(string data, string address, int port)
    {
        var ready = new TaskCompletionSource<ServerReady>();
        string entry = Path.Combine(runtime, "show-games", "server.mjs");
        var start = new ProcessStartInfo(Path.Combine(runtime, "node.exe"), "\"" + entry + "\" --desktop \"" + data + "\" " + address + " " + port) {
            WorkingDirectory = runtime,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            StandardErrorEncoding = Encoding.UTF8,
            StandardOutputEncoding = Encoding.UTF8,
        };
        start.EnvironmentVariables.Remove("NODE_OPTIONS");
        start.EnvironmentVariables.Remove("NODE_PATH");
        var process = Process.Start(start);
        child = process;
        process.OutputDataReceived += delegate(object sender, DataReceivedEventArgs args) {
            if (args.Data == null || !args.Data.StartsWith(ReadyPrefix, StringComparison.Ordinal)) return;
            try {
                var result = new JavaScriptSerializer().Deserialize<ServerReady>(args.Data.Substring(ReadyPrefix.Length));
                ready.TrySetResult(result);
            } catch (Exception error) { ready.TrySetException(error); }
        };
        process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs args) {
            if (args.Data != null && args.Data.StartsWith(ErrorPrefix, StringComparison.Ordinal))
                ready.TrySetException(new InvalidOperationException(args.Data.Substring(ErrorPrefix.Length)));
        };
        process.Exited += delegate {
            // Wait for redirected output so a startup error can reach the form.
            try { process.WaitForExit(); } catch (InvalidOperationException) { }
            ready.TrySetException(new InvalidOperationException("Сервер остановился при запуске."));
            var handler = Exited;
            if (handler != null) handler(this);
        };
        process.BeginOutputReadLine();
        process.BeginErrorReadLine();
        process.EnableRaisingEvents = true;
        if (await Task.WhenAny(ready.Task, Task.Delay(15000)).ConfigureAwait(false) != ready.Task)
            throw new TimeoutException("Сервер не ответил на запуск.");
        return await ready.Task.ConfigureAwait(false);
    }

    public void Stop()
    {
        var process = child;
        child = null;
        if (process == null) return;
        try {
            if (!process.HasExited) {
                try { process.StandardInput.Close(); } catch (IOException) { }
                if (!process.WaitForExit(3000)) {
                    process.Kill();
                    process.WaitForExit(1000);
                }
            }
        } catch (InvalidOperationException) { }
        finally { process.Dispose(); }
    }

    public void Dispose()
    {
        Stop();
        try { if (Directory.Exists(runtime)) Directory.Delete(runtime, true); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }
}
