// SPDX-License-Identifier: Apache-2.0
import { writeFileSync } from 'node:fs'
import { generateExamples } from './examples.ts'

const [industry,specialty,region,scale,number,file,...extra] = process.argv.slice(2)
if (!file?.endsWith('.json') || extra.length || !/^[1-9][0-9]{0,5}$/.test(number))
  throw Error('Expected industry, specialty, region, scale, seed and a new .json filename')
const pack = generateExamples({industry,specialty,region,scale,seed:Number(number)})
writeFileSync(file, JSON.stringify(pack,null,2), {flag:'wx'})
console.log('Created six synthetic invoice cases in ' + pack.currency)
