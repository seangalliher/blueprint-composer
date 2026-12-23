using System;
using System.IO;

// Compiled separately with Composer.cs. No setup, registry or user workspace access.
class SetupMoveTests {
    static void Main() {
        if (Composer.SignInFlag(null,false)!="0" || Composer.SignInFlag("1",false)!="0" || Composer.SignInFlag(2,false)!="0" ||
            Composer.SignInFlag(1,true)!="0" || Composer.SignInFlag(1,false)!="1") throw new Exception("Invalid sign-in preference");
        string root = Path.Combine(Path.GetTempPath(),"composer-move-"+Guid.NewGuid().ToString("N"));
        string stage = Path.Combine(root,"stage");
        string current = Path.Combine(root,"current");
        Directory.CreateDirectory(stage);
        try {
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
