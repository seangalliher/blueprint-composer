import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { navigationSearch } from './navigation'

type Rgb = [number, number, number]
type Color = { rgb: Rgb; alpha: number }

const appRoot = fileURLToPath(new URL('../../', import.meta.url))
const srcRoot = join(appRoot, 'src')
const indexCss = readFileSync(join(srcRoot, 'index.css'), 'utf8')

const sources = (readdirSync(srcRoot, { recursive: true }) as string[])
  .filter(name => /\.(css|tsx?)$/.test(name) && !/\.(test|smoke)\./.test(name))
  .map(name => ({ name: name.replaceAll('\\', '/'), text: readFileSync(join(srcRoot, name), 'utf8') }))

function declarations(selector: RegExp): Map<string, string> {
  const block = indexCss.match(selector)?.[1] ?? ''
  return new Map([...block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)].map(match => [match[1], match[2].trim()]))
}

const light = declarations(/:root\s*\{([^}]*)\}/)
const dark = declarations(/html\[data-theme="dark"\]\s*\{([^}]*)\}/)

function parseColor(value: string): Color {
  const hex = value.match(/^#([0-9a-f]{6})$/i)
  if (hex) return { rgb: [0, 2, 4].map(offset => parseInt(hex[1].slice(offset, offset + 2), 16)) as Rgb, alpha: 1 }
  const rgba = value.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/)
  if (rgba) return { rgb: [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])], alpha: rgba[4] === undefined ? 1 : Number(rgba[4]) }
  throw new Error(`Unsupported color token value: ${value}`)
}

const channel = (value: number) => {
  const scaled = value / 255
  return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4
}
const luminance = ([red, green, blue]: Rgb) => 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue)
const contrast = (first: Rgb, second: Rgb) => {
  const [high, low] = [luminance(first), luminance(second)].sort((a, b) => b - a)
  return (high + 0.05) / (low + 0.05)
}
const over = (top: Color, bottom: Rgb): Rgb => top.rgb.map((value, index) => Math.round(value * top.alpha + bottom[index] * (1 - top.alpha))) as Rgb

function hue([red, green, blue]: Rgb): number {
  const [r, g, b] = [red, green, blue].map(value => value / 255)
  const spread = Math.max(r, g, b) - Math.min(r, g, b)
  if (spread === 0) return 0
  const sector = Math.max(r, g, b) === r ? ((g - b) / spread) % 6 : Math.max(r, g, b) === g ? (b - r) / spread + 2 : (r - g) / spread + 4
  return (sector * 60 + 360) % 360
}

describe('design tokens', () => {
  it('declares one palette with the --pbc- prefix and the same tokens in both themes', () => {
    expect(light.size).toBeGreaterThan(0)
    expect([...light.keys(), ...dark.keys()].filter(name => !name.startsWith('--pbc-'))).toEqual([])
    expect([...dark.keys()].toSorted()).toEqual([...light.keys()].toSorted())
  })

  it('references only custom properties that are declared', () => {
    const declared = new Set(sources.flatMap(file => [...file.text.matchAll(/(--[a-z0-9-]+)\s*:/g)].map(match => match[1])))
    const missing = sources.flatMap(file => [...file.text.matchAll(/var\((--[a-z0-9-]+)/g)]
      .map(match => match[1])
      .filter(name => !declared.has(name))
      .map(name => `${file.name}: ${name}`))
    expect(missing).toEqual([])
  })

  it('keeps literal colors in index.css only', () => {
    const literalColor = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})(?![-\w])|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix)\(/
    const offenders = sources
      .filter(file => file.name !== 'index.css')
      .flatMap(file => file.text.split(/\r?\n/).flatMap((line, index) => literalColor.test(line) ? [`${file.name}:${index + 1}`] : []))
    expect(offenders).toEqual([])
  })

  it('shares one theme query parameter between the startup asset and in-app navigation', () => {
    const html = readFileSync(join(appRoot, 'index.html'), 'utf8')
    expect(html).toContain('<script src="/theme.js"></script>')
    const startup = readFileSync(join(appRoot, 'public/theme.js'), 'utf8')
    const parameter = startup.match(/\.get\(["']([^"']+)["']\)/)?.[1]
    expect(parameter).toBe('theme')
    expect(startup).toMatch(/param === ["']light["'] \|\| param === ["']dark["']/)
    expect(navigationSearch({ view: 'templates' }, `?${parameter}=dark`)).toBe(`?${parameter}=dark&view=templates`)
  })
})

function variant(name: string, mode: string, base: Map<string,string>) {
  const overrides = declarations(new RegExp('html\\[data-interface="'+name+'"\\]\\[data-theme="'+mode+'"\\]\\s*\\{([^}]*)\\}'))
  expect(overrides.size).toBeGreaterThan(0)
  return new Map([...base,...overrides])
}

describe.each([['light', light], ['dark', dark],
  ['graphite light', variant('graphite','light',light)], ['graphite dark', variant('graphite','dark',dark)],
  ['forest light', variant('forest','light',light)], ['forest dark', variant('forest','dark',dark)],
] as const)('%s theme palette', (_theme, palette) => {
  const token = (name: string) => parseColor(palette.get(`--pbc-${name}`) ?? '')
  const surfaces = ['bg', 'bg-elevated', 'surface', 'surface-soft'].map(name => token(name).rgb)
  const tints = surfaces.map(surface => over(token('accent-soft'), surface))
  const worst = (foreground: Rgb, backgrounds: Rgb[]) => Math.min(...backgrounds.map(background => contrast(foreground, background)))

  it('keeps body text at 7:1 and other text at 4.5:1 on every surface and accent tint', () => {
    expect(worst(token('text').rgb, [...surfaces, ...tints])).toBeGreaterThanOrEqual(7)
    for (const name of ['text-muted', 'text-soft', 'accent', 'link', 'success', 'danger', 'warning']) {
      expect(worst(token(name).rgb, [...surfaces, ...tints]), name).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('keeps filled controls readable and strong borders visible', () => {
    expect(worst(token('accent-fg').rgb, [token('accent').rgb, token('accent-hover').rgb])).toBeGreaterThanOrEqual(4.5)
    expect(worst(token('border-strong').rgb, [token('surface').rgb, token('bg').rgb])).toBeGreaterThanOrEqual(3)
  })

  it('keeps the link and accent hues apart so chart series stay distinguishable', () => {
    const distance = Math.abs(hue(token('link').rgb) - hue(token('accent').rgb))
    expect(Math.min(distance, 360 - distance)).toBeGreaterThanOrEqual(20)
  })
})
