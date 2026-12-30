import {periodSignals,type WindowReading} from '../domain/period-comparison'

export function PeriodSignals({before,after}:{before:WindowReading;after:WindowReading}){
  const signals=periodSignals(before,after)
  return signals.length?<p><strong>Check the comparison</strong> · {signals.join(' · ')}.
    {' '}Check case mix, holidays and your fiscal calendar before attributing a change to the rollout.</p>:null
}
