// Captioned internal review cut. Use only local, synthetic invoice-capture frames.
import { chromium } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

process.chdir('build/cut130')
const meta = JSON.parse(readFileSync('capture.json', 'utf8'))
assert.equal(meta.monthlyCases, 1000)
assert.equal(meta.version, '0.1.0-alpha.34')
const cash = [437, 292, 590, 308]
const shots = [
  [
    4,
    'low',
    cash,
    '52 hours back a month.\nStill paying more?',
    'AI briefs could cost $5,064 extra in year one at 1,000 invoices a month.',
  ],
  [
    4,
    'find',
    [238, 69, 850, 444],
    'Start with the process.',
    'I picked supplier invoices in the Dynamics 365 process catalog.',
  ],
  [
    4,
    'tailor',
    [274, 478, 798, 380],
    'Who owns the decision?',
    'I added a reference check and put our controller in charge.',
  ],
  [
    4,
    'map',
    [946, 322, 154, 366],
    'Follow the handoff.',
    'The agent explains the discrepancy. The controller decides.',
  ],
  [
    5,
    'hours',
    [441, 272, 580, 386],
    '200 hours down to 148.',
    'Those 52 hours give the team more capacity. How much spending will actually go away?',
  ],
  [
    5,
    'change',
    cash,
    'Change one assumption.',
    'What if 25% of the time saved actually reduced costs? Say, by cutting overtime.',
  ],
  [
    5,
    'high',
    cash,
    'A $264 edge in year one.',
    'Now AI is slightly cheaper than moving the checks earlier.',
  ],
  [
    4,
    'workflow',
    [125, 410, 850, 151],
    'Check the boundaries.',
    'The Studio draft covers advice. Approval stays manual in this design.',
  ],
  [
    5,
    'sample',
    [264, 66, 802, 454],
    'Try a related blueprint.',
    'Explore the invoice collection. What exception should we add next?',
  ],
]
const browser = await chromium.launch({ channel: 'msedge' })
const frames = [],
  captions = []
const clock = (s) => new Date(s * 1000).toISOString().slice(11, 23).replace('.', ',')
let time = 0
try {
  const page = await browser.newPage({ viewport: { width: 1080, height: 1350 } })
  await page.setContent(`<style>
*{box-sizing:border-box}body{margin:0;background:#10252c;color:#f3faf7;font-family:Segoe UI,sans-serif;padding:42px 56px}
header,footer{display:flex;align-items:center;justify-content:space-between;font-size:27px;font-weight:600}
header span,footer span{color:#87e1c6}
h1{margin:20px 0 28px;font-size:71px;line-height:1.04;letter-spacing:-3px;height:185px;display:flex;align-items:center;white-space:pre-line}
section{height:638px;display:grid;place-items:center;overflow:hidden;border-radius:18px;background:white}
#crop{position:relative;overflow:hidden}img{position:absolute}
p{margin:38px 0 18px;height:193px;font-size:46px;line-height:1.25;font-weight:500;letter-spacing:-0.7px}
footer{border-top:2px solid #406267;padding-top:23px;font-size:28px}aside{background:#31505b;height:7px;margin-top:30px}b{background:#82e3c3;display:block;height:100%}
</style><header>Blueprint Composer<span>ALPHA 34 &nbsp; / &nbsp; SAMPLE DATA</span></header>
<h1></h1><section><div id="crop"><img></div></section><p></p>
<footer><span></span><div></div></footer><aside><b></b></aside>`)
  for (const [i, [seconds, source, [x, y, w, h], title, caption]] of shots.entries()) {
    const count = source === 'change' ? 25 : 1
    for (let j = 1; j <= count; j++) {
      const input = source === 'change' ? 'change' + j : source
      const data = 'data:image/png;base64,' + readFileSync(input + '.png').toString('base64')
      await page.evaluate(
        async ({ data, title, caption, i, x, y, w, h, total }) => {
          const q = (s) => document.querySelector(s)
          q('h1').textContent = title
          q('p').textContent = caption
          q('footer span').textContent =
            i === total - 1
              ? 'ComposerBlueprints.com'
              : i === 7
                ? 'Local workflow preview'
                : i === 3
                  ? 'Proposed design'
                  : i === 1 || i === 2
                    ? 'Process catalog'
                    : 'Illustrative estimates'
          q('footer div').textContent = String(i + 1).padStart(2, '0') + '   /   0' + total
          q('b').style.width = ((i + 1) / total) * 100 + '%'
          const factor = Math.min(968 / w, 638 / h)
          Object.assign(q('#crop').style, { width: w * factor + 'px', height: h * factor + 'px' })
          q('section').style.background = i === 3 ? '#212529' : 'white'
          const img = q('img')
          img.src = data
          await img.decode()
          if (img.naturalWidth !== 2200 || img.naturalHeight !== 1720) throw Error('Unexpected capture size')
          Object.assign(img.style, {
            width: 1100 * factor + 'px',
            left: -x * factor + 'px',
            top: -y * factor + 'px',
          })
          for (const s of ['p', 'h1', 'body'])
            if (q(s).scrollHeight > q(s).clientHeight + 1 || q(s).scrollWidth > q(s).clientWidth + 1)
              throw Error(
                'Text overflow ' +
                  s +
                  ' ' +
                  title +
                  ' ' +
                  [q(s).scrollHeight, q(s).clientHeight, q(s).scrollWidth, q(s).clientWidth],
              )
        },
        { data, title, caption, i, x, y, w, h, total: shots.length },
      )
      const file = 'scene-' + i + '-' + j + '.png'
      await page.screenshot({ path: file })
      frames.push("file '" + file + "'", 'duration ' + seconds / count)
    }
    captions.push(
      [i + 1, clock(time) + ' --> ' + clock(time + seconds), title.replace('\n', ' '), caption].join('\n'),
    )
    time += seconds
  }
} finally {
  await browser.close()
}
writeFileSync('frames.txt', [...frames, frames.at(-2)].join('\n') + '\n')
writeFileSync('invoice.srt', captions.join('\n\n') + '\n')
execFileSync('ffmpeg', [
  '-loglevel',
  'error',
  '-y',
  '-f',
  'concat',
  '-safe',
  '1',
  '-i',
  'frames.txt',
  '-vf',
  'fps=25,format=yuv420p',
  '-t',
  String(time),
  '-an',
  '-c:v',
  'libx264',
  '-crf',
  '16',
  '-movflags',
  '+faststart',
  'invoice.mp4',
])
console.log('Internal review only', time, 'seconds', meta.commit)
