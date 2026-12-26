// Render the installed-app rehearsal with FFmpeg and the Windows UI fonts.
import { execFileSync } from 'node:child_process'
import { writeFileSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const dir=resolve(process.argv[2])
const evidence=JSON.parse(readFileSync(resolve(dir,'evidence.json'),'utf8'))
assert.deepEqual(evidence.size,{width:800,height:700})
assert.match(evidence.commit,/^[a-f0-9]{40}$/)
const shots=[
  ['rule',4, '10 billed. 8 received.', 'Who catches the gap?', 'The matching rule flags two extra units.'],
  ['design',6,'Design the handoff.', 'Pick the reviewer.', 'Here, the regional controller owns the decision.'],
  ['agent',4,'Where can AI help?', 'Explain the mismatch.', 'The agent can suggest what to check next.'],
  ['approval',5,'Who decides?', 'The controller.', 'Reviewing a draft never authorizes payment.'],
  ['map',6,'Try this blueprint.', 'Share a better version.', 'composerblueprints.com'],
]
const total=shots.reduce((n,s)=>n+s[1],0)
const time=t=>'0:00:'+String(t).padStart(2,'0')+'.00'
const stamp=t=>'00:00:'+String(t).padStart(2,'0')+',000'
let captions=''
let overlay=String.raw`[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1350
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding
Style: Text,Segoe UI,44,&H00FCFBF6,&H00000000,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1

[Events]
Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text
`
let start=0
const filters=[]
const args=['-hide_banner','-loglevel','error','-n']
const mint='A8E95E', white='FCFBF6'
for (const [i,[name,seconds,a,b,note]] of shots.entries()) {
  const end=start+seconds
  if (name==='rule') args.push('-ss','0.84')
  args.push('-i',name+'.webm')
  const label=(x,y,size,color,text,bold=1,spacing=0)=>{
    overlay+='Dialogue: 1,'+time(start)+','+time(end)+',Text,,0,0,0,,{\\pos('+x+','+y+')\\fs'+size+'\\b'+bold+'\\fsp'+spacing+'\\c&H'+color+'&}'+text+'\n'
  }
  label(44,30,33,mint,'BLUEPRINT COMPOSER',1,3)
  label(718,30,32,white,'LOCAL REHEARSAL',1,2)
  label(38,81,99,white,a)
  label(38,177,i===4?86:94,mint,b)
  label(42,1214,i===4?56:46,white,note,1)
  label(44,1287,30,'D0BDAA','Synthetic invoice    /    No live workflow or payment',0)
  label(950,1285,31,mint,'0'+(i+1)+' / 05')
  filters.push('['+i+':v]fps=25,scale=1008:882:flags=lanczos,setsar=1,pad=1080:1350:36:316:color=0x0c1b28,tpad=stop_mode=clone:stop_duration='+seconds+',trim=duration='+seconds+',setpts=PTS-STARTPTS[v'+i+']')
  captions+=(i+1)+'\n'+stamp(start)+' --> '+stamp(end)+'\n'+(i===0?'[Synthetic local rehearsal]\n':'')+a+' '+b+'\n'+note+'\n\n'
  start=end
}
writeFileSync(resolve(dir,'titles.ass'),overlay)
writeFileSync(resolve(dir,'invoice.srt'),captions)
filters.push(shots.map((_,i)=>'[v'+i+']').join('')+'concat=n='+shots.length+':v=1:a=0,ass=titles.ass[frames]')
filters.push('color=c=0x5ee9a8:s=1080x6:r=25:d='+total+'[line]')
filters.push('[frames][line]overlay=x=-1080+1080*t/'+total+':y=1344:shortest=1[film]')
execFileSync('ffmpeg',[...args,'-filter_complex',filters.join(';'),'-map','[film]','-an','-c:v','libx264','-pix_fmt','yuv420p','-crf','16','-movflags','+faststart','invoice.mp4'],{cwd:dir})
const report=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json','invoice.mp4'],{cwd:dir,encoding:'utf8'}))
assert.equal(report.streams.length,1)
const [v]=report.streams
assert.equal(v.width,1080)
assert.equal(v.height,1350)
assert.equal(Number(v.nb_frames),total*25)
console.log('Verified',v.nb_frames,'frames, silent',v.codec_name)
