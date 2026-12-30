using System;
using System.IO;

// Compiled separately with Composer.cs. No setup, registry or user workspace access.
class SetupMoveTests {
    static void Main() {
        if (Composer.SignInFlag(null,false)!="0" || Composer.SignInFlag("1",false)!="0" || Composer.SignInFlag(2,false)!="0" ||
            Composer.SignInFlag(1,true)!="0" || Composer.SignInFlag(1,false)!="1") throw new Exception("Invalid sign-in preference");
        int prompts=0;
        Func<bool> decline=delegate { prompts++; return false; };
        if (!Composer.ConfirmRemoval(false,false,decline) || !Composer.ConfirmRemoval(false,true,decline) ||
            !Composer.ConfirmRemoval(true,true,decline) || prompts!=0 ||
            Composer.ConfirmRemoval(true,false,decline) || prompts!=1 ||
            !Composer.ConfirmRemoval(true,false,delegate {return true;})) throw new Exception("Unexpected removal decision");
        var info=new System.Diagnostics.ProcessStartInfo();
        info.EnvironmentVariables.Remove("NPM_CONFIG_OFFLINE");
        Composer.ApplyOfflineMode(info,"false");
        Composer.ApplyOfflineMode(info,"other");
        if (info.EnvironmentVariables.ContainsKey("NPM_CONFIG_OFFLINE")) throw new Exception("Unexpected npm override");
        Composer.ApplyOfflineMode(info,"TRUE");
        if (info.EnvironmentVariables["NPM_CONFIG_OFFLINE"]!="true") throw new Exception("Offline restriction lost");
        string root = Path.Combine(Path.GetTempPath(),"composer-move-"+Guid.NewGuid().ToString("N"));
        string stage = Path.Combine(root,"stage");
        string current = Path.Combine(root,"current");
        Directory.CreateDirectory(stage);
        try {
            string link=Path.Combine(root,"fixture.lnk");
            string target=System.Reflection.Assembly.GetExecutingAssembly().Location;
            if (Composer.CheckLink(link,target,"",false)) throw new Exception("Unexpected existing shortcut");
            Composer.CreateLink(link,target,"");
            if (!Composer.CheckLink(link,target,"",true)) throw new Exception("Owned shortcut missing");
            foreach (var mismatch in new [] { "fresh", "arguments", "target" }) {
                string exe=mismatch=="target" ? Path.Combine(root,"other.exe") : target;
                string args=mismatch=="arguments" ? "/studio" : "";
                try {
                    Composer.CheckLink(link,exe,args,mismatch!="fresh");
                    throw new Exception("Unrelated shortcut accepted");
                } catch(IOException) {}
                if (mismatch!="fresh") Composer.RemoveLink(link,exe,args);
                if (!File.Exists(link)) throw new Exception("Unrelated shortcut removed");
            }
            Composer.RemoveLink(link,target,"");
            if (File.Exists(link)) throw new Exception("Managed shortcut retained");
            string runtime=Path.Combine(root,"runtime");
            Directory.CreateDirectory(runtime);
            string launcher=Path.Combine(runtime,"Composer.exe");
            File.WriteAllText(launcher,"fixture");
            string studio=Path.Combine(root,"studio.lnk"), legacy=Path.Combine(root,"legacy.lnk");
            string previous=Path.Combine(root,"previous.lnk");
            Composer.CreateLink(previous,launcher,"");
            Composer.CreateLink(link,launcher,"");
            Composer.CreateLink(studio,launcher,"/studio");
            Composer.CreateLink(legacy,target,"");
            Composer.RemoveFiles(runtime,link,previous,legacy,studio);
            if (!File.Exists(link) || !File.Exists(launcher)) throw new Exception("Missing marker ignored");
            File.WriteAllText(Path.Combine(runtime,"composer.install"),"fixture");
            Composer.RemoveFiles(runtime,link,previous,legacy,studio);
            if (Directory.Exists(runtime) || File.Exists(previous) || File.Exists(link) || File.Exists(studio) || !File.Exists(legacy))
                throw new Exception("Incorrect uninstall scope");
            string local=Path.Combine(root,"local");
            int downloads=0;
            Action<string,string> fetch=(folder,cwd)=>{
                if(folder!=local || cwd!=Path.Combine(local,@"tools\studio-bridge")) throw new Exception("Unexpected registry request");
                downloads++;
                string module=Path.Combine(cwd,@"node_modules\@microsoft\copilot-studio-mcp");
                Directory.CreateDirectory(module);
                File.WriteAllText(Path.Combine(module,"package.json"),"{}");
            };
            Action<string> report=text=>{};
            bool rejected=false;
            try { Composer.PrepareRuntime(local,false,report,fetch); }
            catch(Exception error) { rejected=error.Message.Contains("incomplete"); }
            if (!rejected) throw new Exception("Incomplete local payload accepted");
            string packages=Path.Combine(local,@"app\node_modules");
            Directory.CreateDirectory(Path.Combine(packages,"express"));
            File.WriteAllText(Path.Combine(packages,".package-lock.json"),"{}");
            File.WriteAllText(Path.Combine(packages,@"express\package.json"),"{}");
            Composer.PrepareRuntime(local,false,report,fetch);
            if (downloads!=0 || Composer.StudioInstalled(local)) throw new Exception("Local installation used npm");
            Composer.PrepareRuntime(local,true,report,fetch);
            if (downloads!=1 || !Composer.StudioInstalled(local)) throw new Exception("Missing connector choice on upgrade");
            int calls = 0;
            Composer.MoveInstallation(stage,current,(from,to) => {
                if (++calls==1) throw new UnauthorizedAccessException();
                Directory.Move(from,to);
            });
            if (calls!=2 || !Directory.Exists(current)) throw new Exception("Transient lock was not recovered.");

            Directory.CreateDirectory(stage);
            calls = 0;
            try {
                Composer.MoveInstallation(stage,current,(from,to) => {
                    calls++;
                    throw new UnauthorizedAccessException();
                });
                throw new Exception("Occupied destination accepted.");
            } catch (UnauthorizedAccessException) {}
            if (calls!=1 || !Directory.Exists(stage) || !Directory.Exists(current))
                throw new Exception("Existing installation was disturbed.");

            calls = 0;
            try {
                Composer.MoveInstallation(current,Path.Combine(root,"backup"),(from,to) => {
                    calls++;
                    throw new UnauthorizedAccessException();
                });
                throw new Exception("Permanent denial was swallowed.");
            } catch (UnauthorizedAccessException) {}
            if (calls!=7 || !Directory.Exists(current)) throw new Exception("Retry bound failed.");
            Console.WriteLine("Setup move checks passed.");
        } finally {
            Directory.Delete(root,true);
        }
    }
}
