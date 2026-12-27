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
