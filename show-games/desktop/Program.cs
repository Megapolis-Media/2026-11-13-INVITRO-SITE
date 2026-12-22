using System;
using System.IO;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Игры ИНВИТРО")]
[assembly: AssemblyProduct("Игры ИНВИТРО")]
[assembly: AssemblyVersion(Program.Version + ".0")]
[assembly: AssemblyFileVersion(Program.Version + ".0")]
[assembly: AssemblyInformationalVersion(Program.Version)]

internal static class Program
{
    internal const string Version = "1.2.10";

    [STAThread]
    private static void Main()
    {
        string home = AppDomain.CurrentDomain.BaseDirectory;
        string instance;
        using (var sha = SHA256.Create()) {
            instance = Convert.ToBase64String(sha.ComputeHash(Encoding.UTF8.GetBytes(home.ToUpperInvariant()))).Replace('/', '_');
        }
        string signalName = "Local\\InvitroShowGames-Reveal-" + instance;
        bool owned;
        using (var mutex = new Mutex(true, "Local\\InvitroShowGames-" + instance, out owned)) {
            if (!owned) {
                try { using (var signal = EventWaitHandle.OpenExisting(signalName)) signal.Set(); }
                catch (WaitHandleCannotBeOpenedException) { }
                return;
            }
            AppDomain.CurrentDomain.AssemblyResolve += ResolveWebViewAssembly;
            try {
                using (var signal = new EventWaitHandle(false, EventResetMode.AutoReset, signalName))
                    Run(Path.Combine(home, "Invitro-Show-Games-data"), signal);
            } finally { mutex.ReleaseMutex(); }
        }
    }

    private static Assembly ResolveWebViewAssembly(object sender, ResolveEventArgs args)
    {
        string name = new AssemblyName(args.Name).Name;
        if (name != "Microsoft.Web.WebView2.Core" && name != "Microsoft.Web.WebView2.WinForms") return null;
        using (var source = Assembly.GetExecutingAssembly().GetManifestResourceStream(name + ".dll"))
        using (var bytes = new MemoryStream()) {
            source.CopyTo(bytes);
            return Assembly.Load(bytes.ToArray());
        }
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    private static void Run(string data, EventWaitHandle signal)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using (var launcher = new Launcher(data)) {
            var wait = ThreadPool.RegisterWaitForSingleObject(signal, delegate { launcher.RevealFromOtherInstance(); }, null, -1, false);
            try { Application.Run(launcher); }
            finally { wait.Unregister(null); }
        }
    }
}
