import { describeObservation, type PdfObservation } from '../domain/pdf-review'

export function PdfLineEvidence({ observation }: { observation: PdfObservation & { nextLine: string } }) {
  const { reason, measurements } = describeObservation(observation)
  return (
    <details className="source-context">
      <summary>
        {observation.reason === 'continuous' ? 'Check the next PDF line' : 'Why the PDF paragraph ended'}
      </summary>
      <p>
        <strong>Next line</strong> · {observation.nextLine}
      </p>
      <p>{reason}</p>
      <small>{measurements}</small>
    </details>
  )
}
