import type { AdaptiveEvidence } from '../types/api';
import { statusText } from '../services/product';

export function AdaptiveActivity({ evidence }: { evidence: AdaptiveEvidence }) {
  const latest = evidence.decisions[evidence.decisions.length - 1];
  const feedback = evidence.pending_checkpoint ?? latest?.telemetry;
  const units = evidence.problem?.distance_units === 'meters' ? 'm' : 'map units';
  const order = latest?.execution?.status === 'applied' && latest.proposal?.action === 'reorder'
    ? latest.proposal.operators : feedback?.operator_order ?? latest?.proposal?.config?.operators;
  return <section className="stack" aria-label="Adaptive search activity">
    <h3>Adaptive search activity</h3>
    {latest && <p className="small">
      {latest.stage === 'initial' ? 'Initial selection' : 'Checkpoint decision'} · {latest.source} ·{' '}
      {latest.execution ? [latest.execution.action, statusText(latest.execution.status), latest.execution.reason].filter(Boolean).join(' / ')
        : latest.accepted ? (latest.stage === 'initial' ? 'Strategy selected' : 'Recommendation received') : 'Proposal unavailable'}
      {latest.request.error && <> · {statusText(latest.request.error)}</>}
    </p>}
    {evidence.pending_checkpoint && <p role="status">Checkpoint reached. Requesting a search decision.</p>}
    {!latest && !feedback && <p className="small muted">Awaiting initial strategy evidence.</p>}
    {Array.isArray(order) && <p className="small">Operator order · {order.map(statusText).join(' → ')}</p>}
    {feedback && <><p className="small">Best distance {feedback.best_distance.toFixed(2)} {units} ·
      {' '}{feedback.improvement_since_checkpoint.toFixed(2)} {units} saved since the previous checkpoint ·
      {' '}{feedback.remaining_operations.toLocaleString()} operations remaining</p>
      <ul className="small">{Object.entries(feedback.operator_statistics).map(([name, s]) =>
        <li key={name}>{statusText(name)} · {s.attempts} attempts, {s.accepted_improvements} accepted,
          {' '}{s.rejected_moves} rejected · {s.operations} operations
          {s.improvement_per_operation != null && <> · {s.improvement_per_operation.toPrecision(3)} {units}/operation</>}</li>
      )}</ul></>}
  </section>;
}
