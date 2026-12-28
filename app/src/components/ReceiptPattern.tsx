import { useState } from 'react'
import { receiptPattern, receiptProposal } from '../domain/receipt-pattern'
import { downloadText } from '../ui/workbench'

export function ReceiptPattern() {
  const [file, show] = useState('')
  const [proposal,preview]=useState<Awaited<ReturnType<typeof receiptProposal>>>()
  const [trial, selectTrial] = useState(0)
  const example = proposal?.rehearsal.trials[trial]
  const [destination,choose]=useState('private')
  const [approved,confirmRights]=useState(false)
  const [error, fail] = useState(false)
  return (
    <section aria-label="Reusable receipt check">
      <p>
        Reuse the early receipt check in another company. This draft uses the public invoice starter.
        Local edits, cases, connections and results stay here.
      </p>
      {!file ? (
        <button
          type="button"
          onClick={async () => {
            try {
              const {default:published}=await import('../../../samples/company-models/invoice-collection-r2.json?raw')
              preview(await receiptProposal(published))
              show(await receiptPattern())
              fail(false)
            } catch {
              fail(true)
            }
          }}
        >
          Preview reusable design
        </button>
      ) : (
        <>
          <p>
            Compare the order and receipt before invoice review. Hold missing or mismatched receipts.
            Review local controls after importing in Blueprint Library.
          </p>
          {example && <details>
            <summary>Try a split delivery</summary>
            <p>Local simulation with fictional receipts. {proposal?.rehearsal.first} What happens on Tuesday?</p>
            <label>Tuesday’s delivery
              <select value={trial} onChange={event => selectTrial(Number(event.target.value))}>
                {proposal?.rehearsal.trials.map((item, i) => <option key={item.name} value={i}>{item.name}</option>)}
              </select>
            </label>
            <p role="status"><strong>{example.finding}</strong> {example.route}</p>
            <p>The proposed check needs a verified total for one order line. This example simulates the review without reading Dynamics 365 or posting an invoice.</p>
          </details>}
          <label>Sharing preference<select value={destination} onChange={e=>{choose(e.target.value);confirmRights(false)}}>
            <option value="private">Keep private</option>
            <option value="team">Propose in a private repository</option>
            <option value="community">Prepare community contribution</option>
          </select></label>
          {destination==='private' ? <>
          <textarea readOnly aria-label="Exact blueprint file" rows={6} value={file} />
          <button type="button" onClick={() => downloadText('early-receipt-check.json', file)}>
            Download receipt blueprint
          </button>
          </> : proposal && <>
            <p>{destination==='team'?'Use your organization’s private GitHub repository. Check who can read it first.':'Anyone could see a public pull request, including your GitHub identity.'} This preview starts from the published invoice collection, revision 2. Nothing is uploaded.</p>
            <textarea readOnly aria-label="Proposed review brief" rows={9} value={proposal.brief}/>
            <details><summary>blueprint.json · Process only</summary>
              <textarea readOnly aria-label="Proposed blueprint file" rows={5} value={proposal.blueprint}/>
            </details>
            <details><summary>collection.json · Process and linked designs</summary>
              <textarea readOnly aria-label="Proposed collection file" rows={5} value={proposal.file}/>
            </details>
            <label><input type="checkbox" checked={approved} onChange={e=>confirmRights(e.target.checked)}/> I reviewed the files, credits and sharing rights for this destination.</label>
            <button type="button" disabled={!approved} onClick={()=>downloadText('blueprint.json',proposal.blueprint)}>Save proposed blueprint</button>
            <button type="button" disabled={!approved} onClick={()=>downloadText('collection.json',proposal.file)}>Save proposed collection</button>
            <button type="button" disabled={!approved} onClick={()=>downloadText('receipt-review.md',proposal.brief,'text/markdown')}>Save review brief</button>
            <p>Create a branch in {destination==='team'?'your private repository':'your fork of the process-blueprints library'}. Put blueprint.json and collection.json together in a new early-receipt-check folder. Use the brief as your pull request description. Ask a maintainer to review the sample and its permissions.</p>
          </>}
          <button type="button" onClick={() => {show('');selectTrial(0);choose('private');confirmRights(false)}}>
            Close preview
          </button>
        </>
      )}
      {error && <p role="alert">Could not validate the starter. No file was created.</p>}
    </section>
  )
}
