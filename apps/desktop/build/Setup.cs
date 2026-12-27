// Built with the .NET Framework compiler on the Windows release runner.
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Markup;
using System.Windows.Media.Imaging;
using Microsoft.Win32;
using FolderPicker = System.Windows.Forms.FolderBrowserDialog;

class Setup {
    static Window window;
    static bool busy;
    static int result;
    static string target;
    static Stream Resource(string name) {
        return Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
    }
    static T View<T>(string name) where T : FrameworkElement {
        return (T)window.FindName(name);
    }
    static string InstalledPath() {
        // electron-builder's NSIS install key for com.fatalmistake02.mira.
        const string key = @"Software\3a7c770f-f025-532c-ad06-f4e129b2dc59";
        foreach (var hive in new[] { RegistryHive.CurrentUser, RegistryHive.LocalMachine })
        foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 }) {
            using (var root = RegistryKey.OpenBaseKey(hive, view))
            using (var entry = root.OpenSubKey(key)) {
                var dir = entry == null ? null : entry.GetValue("InstallLocation") as string;
                if (!String.IsNullOrEmpty(dir) && File.Exists(Path.Combine(dir, "Mira.exe"))) return dir;
            }
        }
        return null;
    }

    static int RunInstaller(string arguments) {
        var dir = Path.Combine(Path.GetTempPath(), "Mira-" + Guid.NewGuid());
        Directory.CreateDirectory(dir);
        try {
            var installer = Path.Combine(dir, "Mira-setup.exe");
            using (var input = Resource("package"))
            using (var output = new FileStream(installer, FileMode.CreateNew, FileAccess.Write))
                input.CopyTo(output);
            using (var child = Process.Start(new ProcessStartInfo(installer, arguments) {
                UseShellExecute = false, WorkingDirectory = dir
            })) {
                child.WaitForExit();
                return child.ExitCode;
            }
        } finally {
            try { Directory.Delete(dir, true); } catch (IOException) { }
        }
    }

    static async void Install(bool advanced, bool update) {
        if (busy) return;
        busy = true;
        try {
            if (!advanced && !update && Directory.Exists(target) && Directory.GetFileSystemEntries(target).Length > 0)
                throw new IOException("Choose an empty folder for Mira.");
            foreach (string name in new[] { "Options", "Install", "Advanced", "Close" })
                View<FrameworkElement>(name).Visibility = Visibility.Collapsed;
            View<StackPanel>("Working").Visibility = Visibility.Visible;
            View<TextBlock>("Status").Text = advanced ? "Opening advanced setup..." :
                update ? "Updating Mira..." : "Installing Mira...";
            View<TextBlock>("Hint").Text = advanced ? "Continue in the setup wizard." : "Mira will open when installation finishes.";
            // NSIS requires /D last and unquoted, including paths containing spaces.
            var args = advanced ? "" : update ? "/S --updated" : "/S /currentuser /D=" + target;
            result = await Task.Run(() => RunInstaller(args));
            if (result != 0) throw new IOException("Installation failed. Try advanced setup or choose another folder.");
            if (!advanced) Process.Start(Path.Combine(InstalledPath() ?? target, "Mira.exe"));
            busy = false;
            window.Close();
        } catch (Exception error) {
            result = 1;
            busy = false;
            View<StackPanel>("Working").Visibility = Visibility.Collapsed;
            View<TextBlock>("Error").Text = error.Message;
            foreach (string name in new[] { "Options", "Install", "Advanced", "Close", "Error" })
                View<FrameworkElement>(name).Visibility = Visibility.Visible;
        }
    }

    [STAThread]
    static int Main(string[] args) {
        try {
            // Preserve unattended NSIS invocations. The updater owns progress and relaunch.
            if (args.Length != 0) {
                string command = Environment.CommandLine.TrimStart();
                int end = command[0] == '"' ? command.IndexOf('"', 1) + 1 : command.IndexOfAny(new[] { ' ', '\t' });
                return RunInstaller(command.Substring(end).TrimStart());
            }
            using (var view = Resource("view")) window = (Window)XamlReader.Load(view);
            using (var version = new StreamReader(Resource("version"))) View<TextBlock>("Version").Text = version.ReadToEnd();
            var image = new BitmapImage();
            image.BeginInit();
            image.StreamSource = Resource("logo");
            image.DecodePixelWidth = 80;
            image.CacheOption = BitmapCacheOption.OnLoad;
            image.EndInit();
            window.Icon = View<Image>("Logo").Source = image;
            var existing = InstalledPath();
            target = existing ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Mira");
            View<TextBlock>("Location").Text = target;
            if (existing != null) {
                View<Button>("Change").Visibility = Visibility.Collapsed;
                View<Button>("Install").Content = "Update Mira";
            }
            window.Closing += (_, e) => e.Cancel = busy;
            View<Grid>("Header").MouseLeftButtonDown += (_, e) => window.DragMove();
            View<Button>("Close").Click += (_, e) => window.Close();
            View<Button>("Change").Click += (_, e) => {
                using (var picker = new FolderPicker()) {
                    picker.Description = "Choose where to install Mira";
                    if (picker.ShowDialog() == System.Windows.Forms.DialogResult.OK)
                        View<TextBlock>("Location").Text = target = Path.Combine(picker.SelectedPath, "Mira");
                }
            };
            View<Button>("Install").Click += (_, e) => Install(false, existing != null);
            View<Button>("Advanced").Click += (_, e) => Install(true, existing != null);
            window.ShowDialog();
            return result;
        } catch (Exception error) {
            if (args.Length == 0) MessageBox.Show(error.Message, "Mira Setup");
            return 1;
        }
    }
}
