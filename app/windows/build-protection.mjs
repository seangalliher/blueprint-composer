import {execFileSync} from 'node:child_process'
import {mkdirSync} from 'node:fs'
import {join, resolve} from 'node:path'

const output=resolve(process.argv[2] ?? join(import.meta.dirname,'../build'))
mkdirSync(output,{recursive:true})
execFileSync(join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),[
  '/nologo','/platform:x64','/target:exe','/optimize+','/r:System.Security.dll',
  '/out:'+join(output,'FinanceProtection.exe'),join(import.meta.dirname,'FinanceProtection.cs'),
],{windowsHide:true,timeout:30_000})
