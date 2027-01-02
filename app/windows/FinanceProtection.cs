using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Win32;

// Single request over stdin. No cache material in arguments, files or diagnostics.
internal static class FinanceProtection
{
    static int Main(string[] args)
    {
        try
        {
            if (args.Length != 1 || (args[0] != "Protect" && args[0] != "Unprotect")) return 1;
            var reader = new BinaryReader(Console.OpenStandardInput());
            int size = reader.ReadInt32();
            if (size < 1 || size > 2000000) return 1;
            var binding = reader.ReadBytes(64);
            var input = reader.ReadBytes(size);
            if (binding.Length != 64 || input.Length != size) return 1;
            var machine = Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Cryptography",
                "MachineGuid", null) as string;
            if (String.IsNullOrEmpty(machine)) return 1;
            var entropy = Encoding.UTF8.GetBytes(machine + Encoding.ASCII.GetString(binding));
            var scope = DataProtectionScope.CurrentUser;
            var output = args[0] == "Protect"
                ? ProtectedData.Protect(input, entropy, scope)
                : ProtectedData.Unprotect(input, entropy, scope);
            Console.OpenStandardOutput().Write(output, 0, output.Length);
            return 0;
        }
        catch { return 1; }
    }
}
