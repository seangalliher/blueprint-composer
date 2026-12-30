using System;
using System.IO;
using System.Drawing;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;
using System.Reflection;
using System.Windows.Forms;
using Microsoft.Win32;
using System.IO.Compression;

[assembly: AssemblyTitle("Company Composer")]
[assembly: AssemblyProduct("Company Composer")]
[assembly: AssemblyCompany("Sean Galliher")]
[assembly: AssemblyVersion("0.1.0.5")]
[assembly: AssemblyInformationalVersion(Composer.ReleaseVersion)]

partial class Composer {
    const string Title = "Company Composer";
    const string Key = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\ProcessBlueprintComposer";
    const string Url = "http://127.0.0.1:48173/?view=portfolio&section=Home";
    static string Root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ProcessBlueprintComposer");
    static string Current = Path.Combine(Root, "current");
    static string Shortcut = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), Title+".lnk");
    static string PreviousShortcut = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Blueprint Composer.lnk");
    static string LegacyShortcut = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Process Blueprint Composer.lnk");
    static string StudioShortcut = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Composer Studio sign-in.lnk");
    static string Work = Path.Combine(Root, "workspace");
    static string Exe = Path.Combine(Current, "Composer.exe");

    static ProcessStartInfo Node(string folder, string args, string cwd) {
        var info = new ProcessStartInfo(Path.Combine(folder, "runtime", "node.exe"), args);
        info.WorkingDirectory = cwd;
        info.UseShellExecute = false;
        info.CreateNoWindow = true;
        foreach (var k in new System.Collections.ArrayList(info.EnvironmentVariables.Keys)) {
            string key = k.ToString().ToUpperInvariant();
            if (key.StartsWith("PBC_") || key.StartsWith("COPILOT_") || key.StartsWith("NODE_") ||
                key.StartsWith("NPM_") || key.Contains("TOKEN") || key.Contains("SECRET")) info.EnvironmentVariables.Remove(k.ToString());
        }
        info.EnvironmentVariables["PATH"] = Path.Combine(folder, "runtime")+";"+Environment.SystemDirectory;
        return info;
    }
    internal static string SignInFlag(object choice, bool smoke) {
        return !smoke && choice is int && (int)choice == 1 ? "1" : "0";
    }
    static string SignInFlag(bool smoke) {
        if (smoke) return "0";
        using (var key = Registry.CurrentUser.OpenSubKey(Key)) {
            return SignInFlag(key == null ? null : key.GetValue("RememberStudio"), false);
        }
    }
    static bool ConfigureStudio() {
        var prompt = "Remember your Copilot Studio sign-in on this PC?\n\nCurrent setting: " +
            (SignInFlag(false)=="1" ? "Remember" : "Session only") +
            "\n\nYes lets Microsoft’s connector reuse an encrypted sign-in across apps under your Windows account. Only use this on a private PC. Check the account and environment before working." +
            "\n\nNo uses this session only. To clear an existing saved sign-in, first choose Disconnect in Composer while Remember is on. This also signs out other connected clients." +
            "\n\nYes or No opens Composer. Cancel leaves the setting unchanged.";
        var choice = MessageBox.Show(prompt, Title, MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question, MessageBoxDefaultButton.Button3);
        if (choice != DialogResult.Yes && choice != DialogResult.No) return false;
        using (var key = Registry.CurrentUser.OpenSubKey(Key, true)) {
            if (key == null) throw new Exception("Install Composer first.");
            key.SetValue("RememberStudio", choice == DialogResult.Yes ? 1 : 0, RegistryValueKind.DWord);
        }
        return true;
    }
    static int Desktop(bool smoke) {
        var info = new ProcessStartInfo(Path.Combine(Current,"composer-desktop.exe"), smoke ? "--smoke" : "");
        info.UseShellExecute=false;
        info.WorkingDirectory=Current;
        info.EnvironmentVariables["PBC_STUDIO_PERSIST_SIGN_IN"] = SignInFlag(smoke);
        info.CreateNoWindow=true;
        try {
            using (var desktop = Process.Start(info)) {
                desktop.WaitForExit();
                if (smoke || desktop.ExitCode == 0) return desktop.ExitCode;
            }
        } catch (System.ComponentModel.Win32Exception) { if(smoke) throw; }
        if (MessageBox.Show("Composer could not open. Check Microsoft Edge WebView2 and port 48173. Open the same workspace in your browser?", Title, MessageBoxButtons.YesNo) == DialogResult.Yes) Launch();
        return 1;
    }
    static void Launch() {
        var info = Node(Current, "dist-server/index.js", Path.Combine(Current,"app"));
        info.EnvironmentVariables["PBC_STUDIO_PERSIST_SIGN_IN"] = SignInFlag(false);
        info.EnvironmentVariables["PBC_DATA_DIR"] = Work;
        info.EnvironmentVariables["PBC_DESKTOP"] = "1";
        info.EnvironmentVariables["PBC_DEV_ORIGINS"] = "";
        info.EnvironmentVariables["PBC_GUIDED_SANDBOX"] = "1";
        info.EnvironmentVariables["PORT"] = "48173";
        info.RedirectStandardInput = true;
        info.RedirectStandardOutput = true;
        using (var server = Process.Start(info))
        using (var tray = new NotifyIcon()) {
            var ready = server.StandardOutput.ReadLineAsync();
            if (!ready.Wait(30000) || ready.Result == null || !ready.Result.Contains("listening on http://127.0.0.1:48173")) {
                server.StandardInput.Close();
                throw new Exception("Could not start the local workspace. Check port 48173 and whether your workspace is already open.");
            }
            server.StandardOutput.ReadToEndAsync();
            tray.Icon = Icon.ExtractAssociatedIcon(Exe);
            tray.Text = Title;
            tray.ContextMenuStrip = new ContextMenuStrip();
            tray.ContextMenuStrip.Items.Add("Open workspace",null,delegate { Process.Start(Url); });
            tray.ContextMenuStrip.Items.Add("Check for updates",null,delegate { Process.Start("https://github.com/seangalliher/blueprint-composer/releases/latest"); });
            tray.ContextMenuStrip.Items.Add("Quit Composer",null,delegate { Application.Exit(); });
            tray.DoubleClick += delegate { Process.Start(Url); };
            tray.Visible = true;
            var timer = new System.Windows.Forms.Timer {Interval=1500};
            timer.Tick += delegate { if (server.HasExited) Application.Exit(); };
            timer.Start();
            try { Process.Start(Url); Application.Run(); }
            finally {
                tray.Visible = false;
                if (!server.HasExited) { server.StandardInput.Close(); server.WaitForExit(15000); }
            }
        }
    }
    internal static bool ManagedLink(string path, string target, string args) {
        try {
            if ((File.GetAttributes(path) & (FileAttributes.Directory | FileAttributes.ReparsePoint)) != 0) return false;
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            dynamic link = shell.CreateShortcut(path);
            return String.Equals((string)link.TargetPath,target,StringComparison.OrdinalIgnoreCase)
                && String.Equals((string)link.WorkingDirectory,Path.GetDirectoryName(target),StringComparison.OrdinalIgnoreCase)
                && (string)link.Arguments == args;
        } catch (IOException) { return false; }
          catch (UnauthorizedAccessException) { return false; }
          catch (System.Runtime.InteropServices.COMException) { return false; }
    }
    internal static void RemoveLink(string path, string target, string args) {
        if (ManagedLink(path,target,args)) File.Delete(path);
    }
    static void Remove() {
        if (!File.Exists(Path.Combine(Current, "composer.install"))) return;
        if (MessageBox.Show("Remove Company Composer? Your processes will stay in "+Work, Title, MessageBoxButtons.YesNo) != DialogResult.Yes) return;
        RemoveFiles(Current,Shortcut,PreviousShortcut,LegacyShortcut,StudioShortcut);
        Registry.CurrentUser.DeleteSubKeyTree(Key, false);
    }
    internal static void RemoveFiles(string folder, string shortcut, string previous, string legacy, string studio) {
        if (!File.Exists(Path.Combine(folder,"composer.install"))) return;
        string target = Path.Combine(folder,"Composer.exe");
        RemoveLink(shortcut,target,"");
        RemoveLink(previous,target,"");
        RemoveLink(legacy,target,"");
        RemoveLink(studio,target,"/studio");
        Directory.Delete(folder, true);
    }
#if SETUP
    internal static bool CheckLink(string path, string target, string args, bool upgrading) {
        try { File.GetAttributes(path); }
        catch (FileNotFoundException) { return false; }
        if (upgrading && ManagedLink(path,target,args)) return true;
        throw new IOException("Setup cannot replace an unrelated Start shortcut. Check its target and rename it before retrying: "+path);
    }
    internal static void CreateLink(string path, string target, string args) {
        string temporary = Path.Combine(Path.GetDirectoryName(path),Guid.NewGuid().ToString("N")+".lnk");
        try {
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            dynamic link = shell.CreateShortcut(temporary);
            link.TargetPath = target;
            link.WorkingDirectory = Path.GetDirectoryName(target);
            link.Arguments = args;
            link.Save();
            File.Move(temporary,path);
        } finally { File.Delete(temporary); }
    }
    internal static bool StudioInstalled(string folder) {
        return File.Exists(Path.Combine(folder,@"tools\studio-bridge\node_modules\@microsoft\copilot-studio-mcp\package.json"));
    }
    internal static void PrepareRuntime(string folder, bool bridge, Action<string> update, Action<string,string> download) {
        if (!File.Exists(Path.Combine(folder,@"app\node_modules\.package-lock.json")) ||
            !File.Exists(Path.Combine(folder,@"app\node_modules\express\package.json"))) {
            throw new Exception("The local runtime is incomplete. Download a fresh copy of Setup.");
        }
        if (!bridge) return;
        update("Installing the Microsoft Studio connector from npm…");
        download(folder,Path.Combine(folder,@"tools\studio-bridge"));
        if (!StudioInstalled(folder)) throw new Exception("The optional connector was not installed. Clear the checkbox to continue offline.");
        string cache=Path.Combine(folder,"cache");
        if (Directory.Exists(cache)) Directory.Delete(cache,true);
    }
    internal static bool ConfirmRemoval(bool installed, bool requested, Func<bool> confirm) {
        return !installed || requested || confirm();
    }
    internal static void ApplyOfflineMode(ProcessStartInfo info, string offline) {
        // Honor only an explicit offline restriction. Keep all other npm overrides filtered.
        if (String.Equals(offline, "true", StringComparison.OrdinalIgnoreCase))
            info.EnvironmentVariables["NPM_CONFIG_OFFLINE"] = "true";
    }
    static void Dependencies(string folder, string cwd) {
        var info = Node(folder, "\""+Path.Combine(folder, @"runtime\node_modules\npm\bin\npm-cli.js")+"\" ci --omit=dev --ignore-scripts --no-audit --no-fund --fetch-retries=1 --registry=https://registry.npmjs.org/", cwd);
        ApplyOfflineMode(info,Environment.GetEnvironmentVariable("NPM_CONFIG_OFFLINE"));
        info.EnvironmentVariables["NPM_CONFIG_USERCONFIG"] = Path.Combine(folder, "empty.npmrc");
        info.EnvironmentVariables["NPM_CONFIG_CACHE"] = Path.Combine(folder, "cache");
        info.RedirectStandardError = true;
        using(var npm = Process.Start(info)) {
            var errors = npm.StandardError.ReadToEnd();
            npm.WaitForExit();
            if (npm.ExitCode != 0) {
                var code = System.Text.RegularExpressions.Regex.Match(errors, @"npm (?:error|ERR!) code [A-Z0-9_]+").Value;
                if (StudioInstalled(Current))
                    throw new Exception("Studio download failed. "+code+" Your installed copy is unchanged. Close Setup to keep it, or retry when npm is available. Clearing the box removes the connector.");
                throw new Exception("Download failed. "+code+" Check registry.npmjs.org access or clear the Studio checkbox to install offline.");
            }
        }
    }
    // A recently exited npm process or scanner can briefly hold a file in
    // the payload. Retry only sharing/access errors on the same directory.
    internal static void MoveInstallation(string source, string destination, Action<string,string> move = null) {
        if (move==null) move = Directory.Move;
        for (int attempt=0;;attempt++) {
            try {
                move(source,destination);
                return;
            } catch (Exception error) {
                int code = error.HResult & 0xffff;
                if (!(error is IOException || error is UnauthorizedAccessException)
                    || (code!=5 && code!=32 && code!=33) || attempt>=6
                    || !Directory.Exists(source) || Directory.Exists(destination) || File.Exists(destination)) throw;
                Thread.Sleep(125 << attempt);
            }
        }
    }
    static void Install(bool bridge, Action<string> update) {
        bool upgrading = File.Exists(Path.Combine(Current,"composer.install"));
        bool existing = CheckLink(Shortcut,Exe,"",upgrading);
        bool studio = CheckLink(StudioShortcut,Exe,"/studio",upgrading);
        bool rename = upgrading && ManagedLink(PreviousShortcut,Exe,"");
        bool migrate = upgrading && ManagedLink(LegacyShortcut,Exe,"");
        bool created = false, createdStudio = false;
        Directory.CreateDirectory(Root);
        // npm's content-addressed cache includes a 124-character leaf. Keep the
        // temporary root short enough for .NET Framework even on longer profiles.
        var stage = Path.Combine(Path.GetDirectoryName(Root),"pbc-"+Guid.NewGuid().ToString("N").Substring(0,16));
        if (Directory.Exists(stage)) throw new Exception("Temporary setup directory already exists.");
        var old = stage+"-previous";
        try {
            update("Unpacking Composer and its private Node runtime…");
            using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("payload"))
            using(var archive=new ZipArchive(stream,ZipArchiveMode.Read)) archive.ExtractToDirectory(stage);
            PrepareRuntime(stage,bridge,update,Dependencies);
            File.WriteAllText(Path.Combine(stage,"composer.install"),ReleaseVersion);
            update("Moving the verified installation into place…");
            bool replaced = false, installed = false;
            if (Directory.Exists(Current)) {
                if (!File.Exists(Path.Combine(Current,"composer.install"))) throw new Exception("The install folder contains an unrecognized application.");
                MoveInstallation(Current,old);
                replaced = true;
            }
            try {
                MoveInstallation(stage,Current);
                installed = true;
                update("Creating your Start menu shortcut…");
                File.Copy(Exe,Path.Combine(Root,"Remove.exe"),true);
                if (!existing) { CreateLink(Shortcut,Exe,""); created = true; }
                if (!studio) { CreateLink(StudioShortcut,Exe,"/studio"); createdStudio = true; }
                using (var key = Registry.CurrentUser.CreateSubKey(Key)) {
                    key.SetValue("DisplayName", Title+" Alpha");
                    key.SetValue("DisplayVersion",ReleaseVersion);
                    key.SetValue("Publisher","Sean Galliher");
                    key.SetValue("DisplayIcon",Exe);
                    key.SetValue("UninstallString","\""+Path.Combine(Root,"Remove.exe")+"\" /remove");
                }
            } catch {
                if(installed) MoveInstallation(Current,stage);
                if(replaced) MoveInstallation(old,Current);
                if(created) RemoveLink(Shortcut,Exe,"");
                if(createdStudio) RemoveLink(StudioShortcut,Exe,"/studio");
                throw;
            }
            if(rename) RemoveLink(PreviousShortcut,Exe,"");
            if(migrate) RemoveLink(LegacyShortcut,Exe,"");
            if(Directory.Exists(old)) Directory.Delete(old,true);
        } finally {
            if(Directory.Exists(stage)) Directory.Delete(stage,true);
        }
    }
    static bool Setup() {
        bool launch=false, open=false;
        var form=new Form {Text=Title+" Setup",ClientSize=new Size(540,330),Font=new Font("Segoe UI",10),StartPosition=FormStartPosition.CenterScreen,FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false,AutoScaleMode=AutoScaleMode.Dpi};
        form.Controls.Add(new Label {Text="Company Composer",Bounds=new Rectangle(26,22,490,46),Font=new Font("Segoe UI",21,FontStyle.Bold)});
        var message=new Label {Text="Windows Alpha  /  Install for your account\r\n\r\nStart offline with a sample or your own procedure. Design business processes and review workflows on this PC. You can add the Studio connector later by running Setup again.",Bounds=new Rectangle(30,78,476,112)};
        var bridge=new CheckBox {Text="Include Copilot Studio for sandbox testing",Bounds=new Rectangle(30,190,475,30),Checked=StudioInstalled(Current)};
        var note=new Label {Text="Optional download from npm. Leave unchecked to install offline.",Bounds=new Rectangle(30,222,475,26)};
        if (StudioInstalled(Current)) {
            Action describe=delegate {
                note.Text=bridge.Checked ? "Setup will download the Studio connector again from npm." :
                    "Updating offline removes your installed Studio connector.";
            };
            bridge.CheckedChanged+=delegate { describe(); };
            describe();
        }
        var bar=new ProgressBar {Bounds=new Rectangle(30,190,475,10),Style=ProgressBarStyle.Marquee,Visible=false};
        var button=new Button {Text=File.Exists(Exe) ? "Update" : "Install",Bounds=new Rectangle(320,263,185,42)};
        form.Controls.AddRange(new Control[]{message,bridge,note,bar,button});
        form.FormClosing+=delegate(object o, FormClosingEventArgs e){if (!button.Enabled) e.Cancel=true;};
        button.Click+=async delegate {
            if (launch) {open=true; form.Close(); return;}
            bool useStudio=bridge.Checked;
            if (!ConfirmRemoval(StudioInstalled(Current),useStudio,delegate {
                return MessageBox.Show(form,
                    "Remove the Studio connector and continue offline? Your local designs stay on this PC. To reconnect, run Setup again with Studio selected.",
                    "Update Composer",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)==DialogResult.Yes;
            })) {
                bridge.Checked=true;
                return;
            }
            button.Enabled=false; bridge.Visible=note.Visible=false; bar.Visible=true;
            try {
                await Task.Run(()=>Install(useStudio,t=>form.Invoke(new Action(()=>message.Text=t))));
                launch=true;
                message.Text="You're ready to start.\r\n\r\nOpen Composer from the Start menu. Try the Northwind tour or import a procedure. Loading the Microsoft catalog requires internet access.";
                button.Text="Open Composer";
            } catch(Exception ex) {message.Text=ex.Message;bridge.Visible=note.Visible=true;button.Text="Try again";}
            finally {bar.Visible=false;button.Enabled=true;}
        };
        form.ShowDialog();
        return open;
    }
#endif
    [STAThread] static int Main(string[] args) {
        Application.EnableVisualStyles();
        bool owns;
        try {
            using(var mutex=new Mutex(true,@"Local\ProcessBlueprintComposerAlpha",out owns)) {
                if(!owns) {
#if SETUP
                    throw new Exception("Close Composer before installing.");
#else
                    if (args.Length==0) MessageBox.Show("Composer is already open. Switch to its window or check the notification area.", Title);
                    else throw new Exception("Close Composer first.");
                    return 0;
#endif
                }
#if SETUP
                if (args.Length==1 && (args[0]=="/quiet" || args[0]=="/quiet-local")) {
                    Install(args[0]=="/quiet",Console.WriteLine);
                    return 0;
                }
                if (!Setup()) return 0;
                mutex.ReleaseMutex();
                Process.Start(Exe);
#else
                if (args.Length==1 && args[0]=="/remove") Remove();
                else if(args.Length==1 && args[0]=="/browser") Launch();
                else if(args.Length==1 && args[0]=="/studio") return ConfigureStudio() ? Desktop(false) : 0;
                else return Desktop(args.Length==1 && args[0]=="--smoke");
#endif
            }
            return 0;
        } catch (Exception ex) {
            if(args.Length==1 && (args[0]=="/quiet" || args[0]=="/quiet-local")) Console.Error.WriteLine(ex.Message);
            else MessageBox.Show(ex.Message,Title);
            return 1;
        }
    }
}
