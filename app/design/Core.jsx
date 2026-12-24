import React from 'react'
import { Database, Workflow, UserRound, Bot, ChevronRight } from 'lucide-react'

import { coreStatus, systemFor } from './coreStatus'
export function Core({
  entity,
  env,
  snapshot,
  limit,
  policy,
  openStep,
  chooseEnvironment,
  model,
}) {
  const status = coreStatus(entity, snapshot, limit)
  const known = entity.type === 'Subsidiary' && snapshot
  return (
    <div className="split">
      <section className="paper">
        <div className="bar">
          <b>
            <Database /> System of record
          </b>
          <small>{entity.region}</small>
        </div>
        <div className="pad">
          <h2>{systemFor(entity)}</h2>
          <p>
            {entity.type === 'Copy'
              ? 'Select a system and verify the company mapping before using this design.'
              : 'The invoice, purchase order and goods receipt belong here. The workflow reads them to prepare the review.'}
          </p>
          <div className="core-policy">
            <label>
              Proposed price tolerance
              <select
                value={limit}
                onChange={(e) => policy(Number(e.target.value))}
              >
                <option value="1">1%</option>
                <option value="2">2%</option>
              </select>
            </label>
            <div>
              Recorded tolerance
              <strong>{known ? entity.limit + '%' : 'Unknown'}</strong>
            </div>
          </div>
          <h3>{status}</h3>
          <p>
            {known
              ? 'Sample snapshot for ' +
                entity.name +
                ' in ' +
                env +
                '. Changing the design leaves the snapshot intact.'
              : entity.type === 'Subsidiary'
                ? 'Select Northwind · Test to compare this design with a sample snapshot.'
                : 'Confirm the system and local policy with the company owner. There is no sample snapshot for this company.'}
          </p>
          {entity.type === 'Subsidiary' && (
            <button
              aria-label="Choose comparison environment"
              onClick={chooseEnvironment}
            >
              {env || 'Select environment'}
              <ChevronRight />
            </button>
          )}
        </div>
      </section>
      <section className="info">
        <em>Impact on invoice review</em>
        <h2>{limit === 1 ? 'Ask the buyer' : 'Continue AP review'}</h2>
        <p>
          At {limit}% tolerance, a $101.50 invoice against a $100 order{' '}
          {limit === 1 ? 'exceeds the limit.' : 'falls within the limit.'}
        </p>
        {[
          [Workflow, 'Matching rule', 'Compare price and quantity', 1],
          [
            Bot,
            'Invoice agent',
            model.lookup ? 'Look up the receipt' : 'Use supplied evidence',
            2,
          ],
          [UserRound, entity.owner, 'Review the proposed note', 3],
        ].map(([Icon, title, text, step]) => (
          <button
            className="core-link"
            key={step}
            onClick={() => openStep(step)}
          >
            <Icon />
            <span>
              {title}
              <small>{text}</small>
            </span>
            <ChevronRight />
          </button>
        ))}
        <p>Only the reviewer can authorize the note. No payment is made.</p>
      </section>
    </div>
  )
}
