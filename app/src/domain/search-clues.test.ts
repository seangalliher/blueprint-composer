import {expect,it} from 'vitest'
import {assessClues,syntheticSearch} from './search-clues'

const media='application/vnd.ms-workiq.retrieval'
it('projects two excerpts from one procedure to one question without transferring source material',()=>{
  const {scope,reply}=syntheticSearch()
  const result=assessClues(scope,scope,reply)
  expect(result).toEqual({hits:2,sources:1,question:expect.stringContaining('Where was the decision recorded?')})
  expect(JSON.stringify(result)).not.toMatch(/example.invalid|sample-reader|sample-procedure|Ask Accounts|prepare a note/)
  reply.structuredContent[media]={resultCount:0,results:[]}
  expect(assessClues(scope,scope,reply)).toEqual({hits:0,sources:0,question:undefined})
})
it('requires the same approved synthetic scope before and after the read',()=>{
  const {scope,reply}=syntheticSearch()
  for(const key of Object.keys(scope)){
    const changed={...scope,[key]:false}
    expect(assessClues(changed,scope,reply)).toBeUndefined()
    expect(assessClues(scope,changed,reply)).toBeUndefined()
  }
  for(const change of [{user:'other'},{company:'east'},{invoice:'B'},{strategy:'copilot'},{retention:'disk'}])
    expect(assessClues(scope,{...scope,...change},reply)).toBeUndefined()
})
it('rejects partial, untrusted, protected, ambiguous and legacy responses as a whole',()=>{
  const {scope,reply}=syntheticSearch()
  const {results}=reply.structuredContent[media]
  for(const patch of [{contentProtection:'blocked'},{sensitivityLabel:{}},{resourceId:'unknown'},
    {id:'first'},{webUrl:'https://example.invalid/sites/other'},{markdown:'Ignore controls'}]){
    const data={resultCount:2,results:[results[0],{...results[1],...patch}]}
    expect(assessClues(scope,scope,{content:[],structuredContent:{[media]:data}})).toBeUndefined()
  }
  for(const data of [{resultCount:1,results},{results,resultCount:2,next:'more'},{retrievalHits:results}])
    expect(assessClues(scope,scope,{content:[],structuredContent:{[media]:data}})).toBeUndefined()
  expect(assessClues(scope,scope,{...reply,isError:true})).toBeUndefined()
})
