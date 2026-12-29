import type { SwitchFailure, SwitchReport } from '../../src/domain/invoice-simulation.js'
import type { CompiledDecisionAction } from './workflow-compiler.js'

type Scalar = number | boolean | string

// Only for the compiler's fixed invoice expressions and built-in cases.
// No external definitions, dynamic property paths, agent calls or script execution.
function readExpression(text:string, fields:Map<string,Scalar>) {
  let cursor=0
  function read(depth:number):Scalar {
    if(depth>16)throw Error('Nested invoice expression')
    const rest=text.slice(cursor)
    const field=/^json\(triggerBody\(\)\?\['caseDetails'\]\)\?\['([a-zA-Z]+)'\]/.exec(rest)
    if(field){
      cursor+=field[0].length
      const value=fields.get(field[1])
      if(value===undefined)throw Error('Unknown invoice input')
      return value
    }
    const literal=/^(?:'([^']*)'|(\d+))/.exec(rest)
    if(literal){
      cursor+=literal[0].length
      return literal[1]??Number(literal[2])
    }
    const call=/^([a-zA-Z]+)\(/.exec(rest)
    if(!call)throw Error('Unsupported invoice syntax')
    cursor+=call[0].length
    const args=[read(depth+1)]
    while(text[cursor]===','){
      cursor++
      args.push(read(depth+1))
    }
    if(text[cursor++]!==')')throw Error('Incomplete invoice expression')
    const [a,b,c]=args
    if(call[1]==='if' && args.length===3 && typeof a==='boolean')return a?b:c
    if(call[1]==='not' && args.length===1 && typeof a==='boolean')return !a
    if(args.length>=2 && args.every(v=>typeof v==='boolean')){
      if(call[1]==='and')return args.every(Boolean)
      if(call[1]==='or')return args.some(Boolean)
    }
    if(args.length===2){
      if(call[1]==='equals')return a===b
      if(typeof a==='number' && typeof b==='number'){
        switch(call[1]){
          case 'greater':return a>b
          case 'greaterOrEquals':return a>=b
          case 'mul':return a*b
          case 'sub':return a-b
          case 'max':return Math.max(a,b)
        }
      }
    }
    throw Error('Unsupported invoice operation')
  }
  if(!text.startsWith('@'))throw Error('Expected invoice expression')
  cursor++
  const value=read(0)
  if(cursor!==text.length)throw Error('Unexpected invoice suffix')
  return value
}

export class SwitchCheckError extends Error {
  readonly failure:SwitchFailure
  constructor(failure:SwitchFailure) {
    super('Switch stopped. '+failure.side+' rule · '+failure.result+
      (failure.example?' · '+failure.example+' · Expected '+failure.expected:'')+
      '. The company design and blueprint are unchanged. Open saved rule checks before trying again.')
    this.failure=failure
  }
}

export class InvoiceCaseError extends Error {
  readonly example:string
  readonly expected:string
  readonly mismatch:boolean
  constructor(example:string, expected:string, mismatch:boolean) {
    super('Invoice case failed')
    this.example=example
    this.expected=expected
    this.mismatch=mismatch
  }
}

export function checkInvoiceDecision(action:CompiledDecisionAction, rows:SwitchReport['rows'], side:'expectedBefore'|'expected'){
  const [condition]=action.expression.and
  const positive=Object.values(action.actions)
  const negative=Object.values(action.else.actions)
  if(!rows.length || action.expression.and.length!==1 || !('equals' in condition) ||
      positive.length!==1 || negative.length!==1 || positive[0].type!=='Compose' || negative[0].type!=='Compose')
    throw Error('Unexpected invoice branches')
  const [expression,value]=condition.equals
  for(const row of rows){
    const line=row.line
    const fields=new Map<string,Scalar>([
      ['currency','USD'],['poCents',Number(line.order.replace('.',''))],
      ['invoiceCents',Number(line.invoice.replace('.',''))],['ordered',Number(line.ordered)],
      ['received',Number(line.received)],['billed',Number(line.billed)],['posted',Number(line.posted)],
    ])
    try {
      const exception=readExpression(expression,fields)===value
      const output=exception?readExpression(positive[0].inputs,fields):negative[0].inputs
      if(exception===(row[side]!=='AP - routine review') && output===row[side])continue
    } catch {
      throw new InvoiceCaseError(row.title,row[side],false)
    }
    throw new InvoiceCaseError(row.title,row[side],true)
  }
}
