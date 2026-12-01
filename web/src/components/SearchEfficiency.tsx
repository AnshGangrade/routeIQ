import type { AdaptiveEvidence, MethodComparison } from '../types/api';
import { formatDistance } from '../services/distance';

const measured = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;
const seconds = (value: unknown) => measured(value) ? value.toFixed(3) + ' s' : 'Unavailable';

function inferenceSeconds(controller: AdaptiveEvidence) {
  const requests = controller.decisions.filter(d => d.request.calls === 1);
  if (!requests.length || requests.length !== controller.actual_calls ||
      requests.some(d => !measured(d.request.inference_seconds))) return null;
  return requests.reduce((sum, d) => sum + d.request.inference_seconds!, 0);
}

function percentDifference(delta: number, baseline: number) {
  return baseline > 0 ? (Math.abs(delta) / baseline * 100).toFixed(2) + '%' : 'percentage unavailable with zero baseline';
}

function RunMetrics({ row, mode }: { row: MethodComparison; mode: string }) {
  const execution = row.execution!;
  const controller = execution.controller;
  return <article className="method-option"><div>
    <h3>{row.method === 'vnd' ? 'Hybrid VND' : 'Adaptive VND (LLM-guided)'}</h3>
    <dl className="execution-grid">
      <div><dt>Total fleet distance</dt><dd>{formatDistance(row.total_distance, mode)}</dd></div>
      <div><dt>Longest driver route</dt><dd>{formatDistance(row.longest_route_distance, mode)}</dd></div>
      <div><dt>Solver operations</dt><dd>{execution.operations?.toLocaleString()}</dd></div>
      <div><dt>Operator calls</dt><dd>{execution.operator_calls ?? 'Unavailable'}</dd></div>
      <div><dt>Elapsed search time (includes model requests)</dt><dd>{seconds(row.computation_time)}</dd></div>
      <div><dt>Total job time (includes validation and geometry)</dt><dd>{seconds(execution.job_elapsed_seconds)}</dd></div>
      {controller && <>
        <div><dt>Model requests</dt><dd>{controller.actual_calls ?? 'Unavailable'}</dd></div>
        <div><dt>Provider request time</dt><dd>{seconds(controller.model_seconds)}</dd></div>
        <div><dt>Ollama inference (prompt and generation)</dt><dd>{seconds(inferenceSeconds(controller))}</dd></div>
        <div><dt>Reported tokens</dt><dd>{controller.reported_tokens ?? 'Unavailable'}{controller.usage_known === false && ' (incomplete reporting)'}</dd></div>
      </>}
    </dl>
  </div></article>;
}

/** The caller supplies only independently verified completed rows from the selected plan. */
export function SearchEfficiency({ completed, mode }: { completed: MethodComparison[]; mode: string }) {
  const conventional = completed.find(r => r.method === 'vnd' && r.server_verified);
  const adaptive = completed.find(r => r.method === 'adaptive' && r.server_verified);
  const a = adaptive?.execution, b = conventional?.execution;
  let reason = '';
  if (!conventional || !adaptive || !a || !b) reason = 'Both searches must complete and pass verification on this plan and matrix.';
  else {
    for (const [key, label] of [['search_seed','search seed'], ['operation_limit','operation limit'], ['time_limit_seconds','time limit']] as const) {
      if (!measured(a[key]) || !measured(b[key]) || a[key] !== b[key]) {
        reason = 'The configured ' + label + ' is missing or differs between runs.';
        break;
      }
    }
    if (!reason && (a.controller?.mode !== 'ollama' ||
        !a.controller.decisions.some(d => d.stage === 'initial' && d.source === 'LLM proposal' && d.accepted))) {
      reason = 'Verified Ollama initial-selection evidence is unavailable.';
    }
  }
  if (reason || !adaptive || !conventional || !measured(a?.operations) || !measured(b?.operations)) {
    return <section className="panel"><h2>Search efficiency vs route quality</h2>
      <p>Comparison unavailable. {reason || 'Solver work was not recorded for both runs.'}</p></section>;
  }
  const distance = adaptive.total_distance - conventional.total_distance;
  const work = a.operations - b.operations;
  const slower = measured(a.job_elapsed_seconds) && measured(b.job_elapsed_seconds) && a.job_elapsed_seconds > b.job_elapsed_seconds;
  return <section className="panel stack">
    <h2>Search efficiency vs route quality</h2>
    <div className="form-grid"><RunMetrics row={conventional} mode={mode}/><RunMetrics row={adaptive} mode={mode}/></div>
    <p>Compared with Hybrid VND, adaptive search produced {distance === 0 ? 'the same fleet distance'
      : 'a ' + (distance < 0 ? 'shorter' : 'longer') + ' route'} · {formatDistance(Math.abs(distance), mode)} difference
      {' '}({percentDifference(distance, conventional.total_distance)}).</p>
    <p>Adaptive search used {Math.abs(work).toLocaleString()} {work > 0 ? 'more' : work < 0 ? 'fewer' : 'additional'} solver operations
      {' '}({percentDifference(work, b.operations)}). {work < 0 && slower && 'Total job time was higher despite the reduction in solver work.'}</p>
    {a.controller?.decisions.some(d => d.source === 'deterministic fallback') &&
      <p className="small">This run used a deterministic fallback at one or more checkpoints.</p>}
    <p className="small muted">Operations and operator calls measure solver work. CPU instructions and wall-clock seconds use different measures. Provider time includes request overhead and is part of elapsed search time.</p>
  </section>;
}
