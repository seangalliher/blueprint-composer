import { build } from 'esbuild'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const read = (name) => readFileSync(name, 'utf8')
mkdirSync('dist', { recursive: true })
await build({
  entryPoints: ['fixtures.ts'],
  platform: 'node',
  bundle: true,
  format: 'esm',
  outfile: 'dist/fixtures.mjs',
})
const { study } = await import('./dist/fixtures.mjs')
await build({
  entryPoints: ['projection-fixtures.ts'],
  platform: 'node',
  bundle: true,
  format: 'esm',
  outfile: 'dist/projection-fixtures.mjs',
})
const { examples, review } = await import('./dist/projection-fixtures.mjs')
const explorer = await build({
  entryPoints: ['explorer.js'],
  bundle: true,
  minify: true,
  write: false,
  define: { EXAMPLES: JSON.stringify(examples), REVIEW: JSON.stringify(review) },
})
const css = read('../../app/src/index.css')
const dark = css.match(/html\[data-theme="dark"\]\s*(\{[^}]+\})/)
if (!dark) throw Error('Missing Composer dark theme')
const tokens = css.slice(0, dark.index) + '@media (prefers-color-scheme: dark) { :root ' + dark[1] + ' }'
const markup = read('explorer.html').replace('/* THEME */', () => tokens + read('explorer.css'))
writeFileSync(
  'dist/Explorer.web.html',
  markup.replace('</body>', '<script src="./Explorer.js"></script></body>'),
)
writeFileSync(
  'dist/Explorer.js',
  explorer.outputFiles[0].text + '\n/*' + read('node_modules/three/LICENSE') + '*/',
)
writeFileSync(
  'dist/Explorer.html',
  markup.replace(
    '</body>',
    () =>
      '<script>' +
      explorer.outputFiles[0].text.replaceAll('</script', '<\\/script') +
      '</script><!--' +
      read('node_modules/three/LICENSE') +
      '--></body>',
  ),
)
for (const trial of [false, true]) {
  const output = await build({
    entryPoints: ['tour.js'],
    bundle: true,
    minify: true,
    write: false,
    define: { STUDY: JSON.stringify(study), TRIAL: String(trial) },
  })
  writeFileSync(
    trial ? 'dist/Trial.html' : 'dist/Tour.html',
    read('index.html')
      .replace('/* THEME */', () => read('index.css') + (trial ? read('trial.css') : ''))
      .replace('</body>', () => (trial ? read('trial.html') : '') + '</body>')
      .replace(
        '</body>',
        () =>
          '<script>' +
          output.outputFiles[0].text.replaceAll('</script', '<\\/script') +
          '</script><!--' +
          read('node_modules/three/LICENSE') +
          '--></body>',
      ),
  )
}
