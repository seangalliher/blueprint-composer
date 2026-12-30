import {it,expect} from 'vitest'
import {periodSignals} from './period-comparison'

const period=(start:string,end:string,eligible:number|null=10)=>({start,end,eligible})
it('compares inclusive UTC weekdays across weeks without assuming a work schedule',()=>{
  expect(periodSignals(period('2025-03-01','2025-03-02'),period('2025-03-14','2025-03-15',15)))
    .toEqual(['Eligible cases 10 → 15','Days of the week differ (Sun 1 → 0, Fri 0 → 1)'])
  expect(periodSignals(period('2025-03-01','2025-03-07',null),period('2025-03-10','2025-03-16'))).toEqual([])
})
it('counts calendar closes even with identical weekday mixes and checks leap days',()=>{
  expect(periodSignals(period('2023-12-25','2023-12-31'),period('2024-02-23','2024-02-29')))
    .toEqual(['Quarter ends 1 → 0','Year ends 1 → 0'])
  expect(periodSignals(period('2024-02-22','2024-02-28'),period('2024-02-23','2024-02-29')))
    .toEqual(['Month ends 0 → 1'])
})
it('reports uneven periods, missing denominators and invalid dates without fabricating volume',()=>{
  expect(periodSignals(period('2024-05-02','2024-05-02',null),period('2024-05-02','2024-05-03',0)))
    .toEqual(['Period length in days 1 → 2'])
  expect(periodSignals(period('2024-05-04','2024-05-02'),period('2024-05-02','2024-05-03')))
    .toEqual(['Check reporting dates'])
})
