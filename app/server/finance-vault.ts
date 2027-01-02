import {spawnSync} from 'node:child_process'
import {createHash, randomUUID} from 'node:crypto'
import {lstatSync, readFileSync} from 'node:fs'
import {isAbsolute, join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {registration, type Registration} from '../src/domain/erp-mcp.js'

// Only the fixed program is passed in argv. The cache travels over private pipes.
// Never propagate stderr, child process errors or the protected blob.
export function windowsProtection(action:'Protect'|'Unprotect', input:Uint8Array, binding:string) {
  const root=process.env.SYSTEMROOT
  if(process.platform!=='win32' || !root || !isAbsolute(root) || !/^[a-f0-9]{64}$/.test(binding)
    || !input.length || input.length>2_000_000)throw Error('Windows protection unavailable')
  const script=[
    "$ErrorActionPreference='Stop'",
    'Add-Type -AssemblyName System.Security',
    // A runner can keep a duplicate pipe handle open. Do not wait for EOF.
    '$reader=[IO.BinaryReader]::new([Console]::OpenStandardInput())',
    '$size=$reader.ReadInt32()',
    'if($size -lt 1 -or $size -gt 2000000){exit 1}',
    '$data=$reader.ReadBytes($size)',
    'if($data.Length -ne $size){exit 1}',
    "$machine=[Microsoft.Win32.Registry]::GetValue('HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography','MachineGuid',$null)",
    'if(!$machine){exit 1}',
    "$entropy=[Text.Encoding]::UTF8.GetBytes($machine+'"+binding+"')",
    '$bytes=[Security.Cryptography.ProtectedData]::'+action+'($data,$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser)',
    '[Console]::OpenStandardOutput().Write($bytes,0,$bytes.Length)',
  ].join(';')
  const size=Buffer.alloc(4)
  size.writeInt32LE(input.byteLength)
  const result=spawnSync(join(root,'System32','WindowsPowerShell','v1.0','powershell.exe'),
    ['-NoProfile','-NonInteractive','-NoLogo','-Command',script],{
      env:{SYSTEMROOT:root,WINDIR:root,LOCALAPPDATA:process.env.LOCALAPPDATA,USERPROFILE:process.env.USERPROFILE,
        TEMP:process.env.TEMP,TMP:process.env.TMP},
      input:Buffer.concat([size,input]),windowsHide:true,maxBuffer:2_000_000,timeout:30_000,
    })
  if(result.error && 'code' in result.error && result.error.code==='ETIMEDOUT')throw Error('Windows protection timed out')
  if(result.status!==0 || result.error || !result.stdout?.length || result.stderr?.length)throw Error('Windows protection failed')
  return result.stdout
}

export function sandboxBinding(target:Registration){
  return createHash('sha256').update(JSON.stringify(registration.parse(target))).digest('hex')
}

// A local operator pins a single registration. No API can create or change this file.
export function desktopVault(){
  const local=process.env.LOCALAPPDATA
  if(process.platform!=='win32'||!local||!isAbsolute(local))return
  const dir=join(local,'ProcessBlueprintComposer','development')
  try{
    const pin=join(dir,'finance.pin')
    const stat=lstatSync(pin)
    if(!lstatSync(dir).isDirectory()||!stat.isFile()||stat.size>80)return
    const binding=readFileSync(pin,'utf8').trim()
    if(!/^[a-f0-9]{64}$/.test(binding))return
    return financeVault(dir,binding,windowsProtection,()=>readFileSync(pin,'utf8').trim()===binding)
  }catch{return}
}

export function financeVault(dir:string,binding:string,protect:typeof windowsProtection,pinned:()=>boolean){
  if(!/^[a-f0-9]{64}$/.test(binding))throw Error()
  const file=join(dir,`finance-${binding}.sqlite`)
  function access<T>(run:(db:DatabaseSync)=>T){
    const db=new DatabaseSync(file)
    try{
      db.exec('PRAGMA busy_timeout=1000; PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS session (id INTEGER PRIMARY KEY, epoch TEXT NOT NULL, revision TEXT NOT NULL, data BLOB)')
      return run(db)
    }finally{db.close()}
  }
  function matches(target:Registration){
    return pinned() && sandboxBinding(target)===binding
  }
  function status(){
    return access(db=>{
      const row=db.prepare('SELECT epoch, revision, data IS NOT NULL AS saved FROM session WHERE id=1').get()
      return row?{epoch:String(row.epoch),revision:String(row.revision),saved:!!row.saved}:undefined
    })
  }
  return {
    matches,status,
    enable(target:Registration){
      if(!matches(target))throw Error()
      access(db=>db.prepare('INSERT OR IGNORE INTO session VALUES(1,?,?,NULL)').run(randomUUID(),randomUUID()))
    },
    forget(){access(db=>db.exec('DELETE FROM session'))},
    open(target:Registration){
      if(!matches(target))return
      const row=access(db=>db.prepare('SELECT * FROM session WHERE id=1').get())
      if(!row)return
      const epoch=String(row.epoch)
      const valid=()=>{
        try{return matches(target) && status()?.epoch===epoch}catch{return false}
      }
      const cache=row.data===null?undefined:protect('Unprotect',row.data as Uint8Array,binding).toString('utf8')
      return {valid,cache,save(value:string){
        if(!valid())throw Error()
        const bytes=protect('Protect',Buffer.from(value),binding)
        const changes=access(db=>db.prepare('UPDATE session SET data=?, revision=? WHERE id=1 AND epoch=? AND revision=?')
          .run(bytes,randomUUID(),epoch,String(row.revision)).changes)
        if(changes!==1 || !valid())throw Error()
      }}
    },
  }
}
