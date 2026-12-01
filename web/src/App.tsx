import { attemptMessage, failureMessage, fromJob, launchFailure, readAttempts, rememberPlan, samePlan, saveAttempt, selectedPlan, tracked, type Attempt } from './services/optimizationAttempts';
import { completedMeasurement } from './services/routeEvidence';
import { PlanningWorkspace } from './components/PlanningWorkspace';
import { draftIdentity } from './services/planning';
import { ComparisonRun, type ComparisonProgress } from './services/comparison';
import { Home } from './components/Home';
import { BrandMark, Icon, ConfirmationProvider } from './components/Design';
import { useEffect, useRef, useState } from 'react';
import { CompareScreen } from './components/CompareScreen';
import { StrategyLab } from './components/StrategyLab';
import { defaultBudget } from './components/OptimizationControls';
import { activeStatus, watchTask, completedOptimizationResult, ConfirmationError, validateCompletedResult } from './services/product';
import { api } from './services/api';
import { generatePlan, initialPlan, methodNames, viewFromHash } from './services/workflow';
import type { Method, View } from './services/workflow';
import type { ComparisonResponse, InstanceResponse, RoutingResultResponse, HybridMethod, OptimizationJob } from './types/api';

function App() {
  const [comparisonProgress,setComparisonProgress]=useState<ComparisonProgress|null>(null);
  const comparisonTask=useRef<ComparisonRun|null>(null);
  const [view, setView] = useState<View>(() => viewFromHash(window.location.hash));
  const [labVisited, setLabVisited] = useState(() => viewFromHash(window.location.hash) === 'lab');
  const [strategyStatus, setStrategyStatus] = useState<string | null>(null);
  const [budget, setBudget] = useState(defaultBudget);
  const [optimization, setOptimization] = useState<OptimizationJob | null>(null);
  const [attempts, setAttempts] = useState(readAttempts);
  const history = useRef(attempts);
  const record = (attempt: Attempt) => {
    history.current = saveAttempt(history.current, attempt);
    setAttempts(history.current);
  };
  const [restorePlan] = useState(selectedPlan);
  const [restoring, setRestoring] = useState(!!restorePlan);
  const restoreRoutes = useRef(false);
  const invalidateComparison = () => setRefresh(value => value + 1);
  const [optimizationId, setOptimizationId] = useState<string | null>(null);
  const [optimizationError, setOptimizationError] = useState<string | ConfirmationError | null>(null);
  const requestedMethod = useRef<HybridMethod | null>(null);
  const [submittedDraft, setSubmittedDraft] = useState<string | null>(null);
  const optimizationRef = useRef<string | null>(null);
  const [draft, setDraft] = useState(initialPlan);
  const [planVisited,setPlanVisited]=useState(()=>['setup','routes'].includes(viewFromHash(window.location.hash)));
  const [instance, setInstance] = useState<InstanceResponse | null>(null);
  const [results, setResults] = useState(new Map<string, RoutingResultResponse>());
  const [method, setMethod] = useState<Method>('nearest_neighbor');
  const [driver, setDriver] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [comparison, setComparison] = useState<ComparisonResponse | null>(null);
  const [comparisonError, setComparisonError] = useState<string | null>(null);
  const [comparisonLoading, setComparisonLoading] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const busyRef = useRef(false);
  const instanceRef = useRef<string | null>(null);
  const main = useRef<HTMLElement>(null);
  const currentResult = results.get(method) || null;
  const optimizing = activeStatus(optimization?.status);
  const comparing=!!comparisonProgress && ['running','cancelling'].includes(comparisonProgress.status);
  const busyNow = restoring || !!busy || optimizing || comparing;
  const draftSignature = draftIdentity(draft);
  const draftChanged = !!instance && submittedDraft !== draftSignature;
  const navigate = (next: View) => { window.location.hash = next; setView(next); };
  useEffect(() => { const changed = () => setView(viewFromHash(window.location.hash)); window.addEventListener('hashchange', changed); return () => window.removeEventListener('hashchange', changed); }, []);
  useEffect(() => { main.current?.focus(); }, [view]);
  useEffect(()=>{if(view==='setup'||view==='routes')setPlanVisited(true);},[view]);
  useEffect(() => { if (view === 'lab') setLabVisited(true); }, [view]);
  useEffect(() => {
    if (!restorePlan) return;
    let current = true;
    api.getInstance(restorePlan.instance_id).then(plan => {
      if (!current) return;
      if (!samePlan(restorePlan,plan)) throw new Error('Plan identity changed');
      const restoredDraft = {...initialPlan, mode:plan.mode === 'road' ? 'road' as const : 'synthetic' as const,
        numStops:plan.num_stops, numDrivers:plan.num_drivers, seed:String(plan.seed),
        layout:plan.layout === 'clustered' ? 'clustered' as const : 'uniform' as const,
        workloadMode:plan.workload?.minimum_stops.some((n,i)=>n !== plan.workload!.maximum_stops[i]) ? 'balanced' as const :
          plan.workload && plan.num_stops % plan.num_drivers !== 0 ? 'fixed' as const : 'balanced' as const,
        depotLon:String(plan.depot.lon ?? ''), depotLat:String(plan.depot.lat ?? ''),
        stops:plan.mode === 'road' ? plan.stops.map(p=>({lon:String(p.x),lat:String(p.y)})) : []};
      instanceRef.current = plan.instance_id;
      restoreRoutes.current = true;
      setInstance(plan); setDraft(restoredDraft); setSubmittedDraft(draftIdentity(restoredDraft));
      const running = history.current.find(a=>samePlan(a,plan) && activeStatus(a.status));
      if (running?.job_id) {
        optimizationRef.current = running.job_id;
        requestedMethod.current = running.method;
        setOptimizationId(running.job_id);
        setOptimization({...running,job_id:running.job_id,status:'pending',stage:'reconnecting'});
      } else if (running) record({...running,status:'unavailable',termination:'launch_unconfirmed',updated:Date.now()});
    }).catch(reason => {
      if (!current) return;
      const expired = reason?.status === 404 || reason?.status === 410;
      const details: string[] = [];
      if (expired) for (const saved of history.current.filter(a=>samePlan(restorePlan,a))) {
        const attempt = activeStatus(saved.status) ? {...saved,status:'unavailable' as const,termination:'job_unavailable',updated:Date.now()} : saved;
        if (attempt !== saved) record(attempt);
        if (attempt.status === 'unavailable') details.push(attemptMessage(attempt,'')!);
      }
      setError((expired ? 'The backend no longer has the selected plan. Generate a new plan.' : 'Could not restore the selected plan. Refresh to retry.')+' '+details.join(' '));
    }).finally(()=>{if(current)setRestoring(false);});
    return ()=>{current=false;};
  }, [restorePlan]);
  function applyJob(plan: InstanceResponse, progress: OptimizationJob, latest?: Attempt) {
    if (optimizationRef.current !== progress.job_id || instanceRef.current !== plan.instance_id) return;
    if (progress.status === 'completed') {
      setOptimizationId(null);
      invalidateComparison();
      try {
        const result = completedOptimizationResult(plan,progress,requestedMethod.current ?? progress.method);
        if (!result) return;
        if (latest) record(fromJob(latest,progress));
        setOptimization(progress); setOptimizationError(null);
        setResults(previous => new Map(previous).set(progress.method,result)); setMethod(progress.method); setDriver(null);
      } catch (error) {
        if (!(error instanceof ConfirmationError)) throw error;
        if (latest) record({...latest,job_id:progress.job_id,status:'completed',verified:false,
          published:samePlan(progress,plan) && progress.published===true,distance:undefined,updated:Date.now()});
        setOptimization(null); setOptimizationError(error);
      }
      return;
    }
    if (!samePlan(progress,plan) || progress.method!==requestedMethod.current)
      throw new Error('Unexpected optimization result identity.');
    const updated = latest ? fromJob(latest,progress) : null;
    if (updated) record(updated);
    setOptimization(progress); setOptimizationError(null);
    if (activeStatus(progress.status)) return;
    setOptimizationId(null);
    invalidateComparison();
    if (progress.status === 'failed') setOptimizationError(updated ? attemptMessage(updated,plan.mode) : 'Optimization failed. Your earlier routes were retained.');
    if (progress.status === 'incomplete') setOptimizationError('No new completed result was produced. Your previous completed routes were retained.');
  }
  useEffect(() => {
    if (!optimizationId || !instance) return;
    return watchTask(optimizationId, api.optimizationStatus, progress => {
      const latest = history.current.find(a=>a.job_id === optimizationId && samePlan(a,instance));
      applyJob(instance,progress,latest);
    }, (_message, terminal) => {
      if (optimizationRef.current !== optimizationId) return;
      setOptimizationError(terminal ? 'The backend no longer has this optimization job.' : 'Progress unavailable. Retrying automatically.');
      if (terminal) {
        const latest = history.current.find(a=>a.job_id === optimizationId && samePlan(a,instance));
        if (latest) record({...latest,status:'unavailable',termination:'job_unavailable',updated:Date.now()});
        setOptimizationId(null); invalidateComparison();
      }
      if (terminal) setOptimization(previous => previous ? { ...previous, status: 'failed', stage: 'finished', error: 'Job unavailable.' } : previous);
    });
  }, [optimizationId, instance]);
  useEffect(() => {
    if (!instance) return;
    let current = true;
    const controller = new AbortController();
    setComparisonLoading(true);
    api.getComparison(instance.instance_id,controller.signal).then(response => {
      if (!current || instanceRef.current !== instance.instance_id) return;
      if (response.instance_id !== instance.instance_id || response.problem_fingerprint !== instance.problem_fingerprint ||
          response.matrix_fingerprint !== instance.matrix_fingerprint) throw new Error('Unexpected comparison identity');
      setComparison(response); setComparisonError(null);
      if (restoreRoutes.current) {
        const saved = new Map<string,RoutingResultResponse>();
        for (const row of response.comparisons) {
          if (row.server_verified && completedMeasurement(instance,row) && row.drivers)
            saved.set(row.method,{...row,instance_id:instance.instance_id,drivers:row.drivers});
        }
        setResults(previous=>new Map([...saved,...previous]));
        restoreRoutes.current = false;
      }
    }).catch(() => { if (current) setComparisonError('Comparison unavailable. Refresh comparison to retry.'); })
      .finally(() => { if (current) setComparisonLoading(false); });
    return () => { current = false; controller.abort(); };
  }, [instance, refresh]);

  const perform = async (message: string, action: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(message); setError(null);
    try { await action(); } catch (reason) { setError(reason instanceof Error ? reason.message : 'This action could not be completed. Please retry.'); }
    finally { busyRef.current = false; setBusy(null); }
  };
  const runComparison = async () => {
    if (!instance || draftChanged || busyNow || comparisonTask.current) return;
    const selected=instance.instance_id;
    const task=new ComparisonRun(instance,p=>{if(instanceRef.current===selected)setComparisonProgress(p);},row=>{
      if(instanceRef.current!==selected)return;
      setResults(previous=>new Map(previous).set(row.method,row));
    });
    comparisonTask.current=task;
    try { await task.run(); } finally { if(comparisonTask.current===task)comparisonTask.current=null; if(instanceRef.current===selected)invalidateComparison(); }
  };
  const cancelComparison=()=>{void comparisonTask.current?.cancel().catch(e=>setComparisonError(e instanceof Error?e.message:'Cancellation failed; retry.'));};
  const create = () => perform('Creating your plan…', async () => {
    if (optimizing) throw new Error('Finish or cancel the current optimization first.');
    const plan = await generatePlan(draft, setBusy);
    rememberPlan({instance_id:plan.instance.instance_id,problem_fingerprint:plan.instance.problem_fingerprint!,matrix_fingerprint:plan.instance.matrix_fingerprint!});
    restoreRoutes.current = false; setComparison(null); setComparisonError(null);
    optimizationRef.current = null; setOptimizationId(null); setOptimization(null); setOptimizationError(null);
    instanceRef.current = plan.instance.instance_id;
    setComparisonProgress(null); setInstance(plan.instance); setResults(plan.results); setDriver(null);
    setSubmittedDraft(draftSignature);
    const shortest = [...plan.results.values()].sort((a, b) => a.total_distance - b.total_distance)[0];
    setMethod((shortest?.method || 'nearest_neighbor') as Method);
    setError(plan.errors.length ? `Your plan was created, but some routes could not be calculated. ${plan.errors.join(' ')}` : null);
    navigate('routes');
  });
  const optimize = (selected: HybridMethod, strategyJob?: string, strategyId?: string) => perform('Starting bounded optimization…', async () => {
    if (!instance || draftChanged || optimizing) throw new Error('Select a plan and finish any active optimization first.');
    const identity = {instance_id:instance.instance_id, problem_fingerprint:instance.problem_fingerprint!,
      matrix_fingerprint:instance.matrix_fingerprint!};
    const attempt: Attempt | null = tracked(selected) ? {...identity,method:selected,status:'pending',search_seed:budget.search_seed,
      operation_limit:budget.operations,time_limit_seconds:budget.seconds,published:false,verified:false,updated:Date.now()} : null;
    if (!Number.isInteger(budget.operations) || budget.operations < 0 || budget.operations > 500000 || !Number.isFinite(budget.seconds) || budget.seconds < 0 || budget.seconds > 30 || !Number.isInteger(budget.search_seed) || budget.search_seed < 0 || budget.search_seed > 4294967295)
    {
      if (attempt) {
        record({...attempt,status:'failed',termination:'launch_failed',failure:'invalid_settings'});
        invalidateComparison();
      }
      throw new Error('Use 0–500,000 operations, 0–30 seconds, and a whole-number search seed.');
    }
    if (attempt) record(attempt);
    optimizationRef.current = null;
    requestedMethod.current = selected;
    let response: OptimizationJob;
    try {
      response = await api.startOptimization({ instance_id: instance.instance_id, method: selected, search_seed:budget.search_seed,
      ...(selected==='strategy' ? {} : {operations:budget.operations,seconds:budget.seconds}),
      ...(selected === 'adaptive' ? {adaptive:{provider:{model:budget.adaptiveModel || 'qwen3:1.7b',temperature:.3,timeout:5,retries:0,max_tokens:768},experience_job_ids:(budget.experienceJobs || '').split(',').map(s=>s.trim()).filter(Boolean)}} : {}),
      ...(selected === 'strategy' ? { strategy_job_id: strategyJob, strategy_id: strategyId } : {}) });
      if (instanceRef.current !== identity.instance_id || response.status !== 'completed' &&
          (!samePlan(identity,response) || response.method !== selected))
        throw new Error('Optimization started for an unexpected plan or matrix.');
    } catch (reason) {
      if (!attempt) throw reason;
      const failure = launchFailure(reason,attempt.method);
      if (instanceRef.current === identity.instance_id) {
        record({...attempt,status:'failed',termination:'launch_failed',failure,updated:Date.now()});
        invalidateComparison();
      }
      throw new Error(failureMessage(failure));
    }
    optimizationRef.current = response.job_id;
    applyJob(instance,response,attempt ?? undefined);
    if (activeStatus(response.status)) setOptimizationId(response.job_id);
    if (selected === 'strategy') navigate('routes');
  });
  const cancelOptimization = async () => {
    if (!optimizationId) return;
    try {
      const response = await api.cancelOptimization(optimizationId);
      if (optimizationRef.current !== optimizationId) return;
      if (response.job_id !== optimizationId || response.instance_id !== instanceRef.current) throw new Error('Unexpected cancellation identity.');
      if (response.status === 'cancelling') {
        const current = history.current.find(a=>a.job_id === optimizationId && a.instance_id === response.instance_id);
        if (current && activeStatus(current.status)) record({...current,status:'cancelling',updated:Date.now()});
        setOptimization(previous => previous && activeStatus(previous.status) ? {...previous,status:'cancelling'} : previous);
      }
    } catch (reason) { setOptimizationError(reason instanceof Error ? reason.message : 'Cancellation failed. Retry.'); }
  };
  const solve = (selected: Method) => {
    if (['portfolio', 'vnd', 'vnd_ils', 'adaptive'].includes(selected)) return optimize(selected as HybridMethod);
    if (selected === 'strategy' || selected === 'evolved') { navigate('lab'); return; }
    return perform(`Calculating ${methodNames[selected]} routes…`, async () => {
    if (!instance || draftChanged) throw new Error('Generate the current draft before calculating routes.');
    if (optimizing) throw new Error('Finish or cancel the current optimization first.');
    const result = await api.solveRouting({ instance_id: instance.instance_id, method: selected as 'nearest_neighbor' | '2opt' });
    validateCompletedResult(instance, result);
    if (result.instance_id !== instanceRef.current || result.method !== selected) throw new Error('The returned route does not match the selected plan. Please retry.');
    invalidateComparison(); setResults(previous => new Map(previous).set(selected, result)); setMethod(selected); setDriver(null);
    navigate('routes');
  }); };
  const emptyPlan = restoring ? <p role="status">Restoring selected plan…</p> : draftChanged ? <div className="panel empty-state"><h1>Draft changes need a new plan</h1><p>Generate the edited plan before comparing routes.</p><a className="button primary" href="#routes">Review Route Plan</a></div> : <div className="panel empty-state"><p className="eyebrow">Start with your deliveries</p><h1>No route plan yet</h1><p>Create a plan before viewing routes or comparing methods.</p><a className="button primary" href="#setup">Create route plan</a></div>;

  return <ConfirmationProvider><div className={`app-shell workspace-shell view-${view}`}>
    <a className="skip-link" href="#main-content" onClick={event => { event.preventDefault(); main.current?.focus(); }}>Skip to content</a>
    <header className="app-header"><a href="#home" className="brand" aria-label="RouteIQ home"><BrandMark /><span>Route<span className="brand-iq">IQ</span></span></a><nav aria-label="Main navigation">
      {([['home', 'Home'], ['routes', 'Route Plan'], ['compare', 'Compare'], ['lab', 'Evolution']] as [View, string][]).map(([target, title]) => <a key={title} title={title} href={`#${target}`} aria-current={view === target || title === 'Route Plan' && view === 'setup' ? 'page' : undefined}><Icon name={title === "Home" ? "home" : title === "Route Plan" ? "map" : title === "Compare" ? "compare" : "lab"} size={17}/><span>{title}</span>{title === 'Evolution' && strategyStatus && <span className="live-dot" aria-label="Experiment running" />}</a>)}
    </nav>
    <div className="context-bar"><span>{instance ? `${draftChanged ? 'Saved ' : ''}${instance.mode === 'road' ? 'Road' : 'Demo'} plan · ${instance.num_stops} stops · ${instance.num_drivers} drivers` : (view === 'setup' || view === 'routes') ? 'Draft plan' : 'No plan selected'}</span>{instance && <span className="instance-id" title={instance.instance_id}>Plan {instance.instance_id.slice(-8)}</span>}{comparing && <a href="#compare">Route comparison / {comparisonProgress?.status}</a>}{optimizing && <a href="#routes">Optimization · {optimization?.status}</a>}{strategyStatus && <a href="#lab">Strategy experiment · {strategyStatus}</a>}</div></header>
    <main id="main-content" ref={main} tabIndex={-1} className="app-main">
      {busy && <p role="status" className="notice busy">{busy} Your settings are preserved.</p>}
      {error && <div className="notice error" role="alert"><p>{error}</p><button className="text-button" onClick={() => setError(null)}>Dismiss message</button></div>}
      {draftChanged && view !== 'routes' && view !== 'setup' && <p className="notice" role="status">You have unapplied setup changes. Displayed results still belong to the saved plan. <a className="text-button" href="#setup">Review and generate a new plan</a></p>}
      {view === 'home' && <Home hasInstance={!!instance} instance={instance} stale={draftChanged} />}
      {planVisited && <div className="planning-host" hidden={view!=='setup'&&view!=='routes'}><PlanningWorkspace draft={draft} setDraft={setDraft} instance={instance} result={currentResult} results={results} stale={draftChanged} busy={busyNow} method={method} onMethod={value=>{setMethod(value);setDriver(null);}} driver={driver} onDriver={setDriver} onGenerate={create} onRun={solve} budget={budget} setBudget={setBudget} job={optimization} optimizationError={optimizationError} onCancel={cancelOptimization}/></div>}
      {view === 'compare' && (instance && !draftChanged ? <CompareScreen attempts={attempts} onCompare={runComparison} onCancelComparison={cancelComparison} progress={comparisonProgress} instance={instance} comparison={comparison} loading={comparisonLoading} error={comparisonError} busy={busyNow} evolution={null} appliedRunId={null} onRetry={() => setRefresh(value => value + 1)} onRun={solve} onView={value => { if (results.has(value)) { setMethod(value); setDriver(null); navigate('routes'); } else void solve(value); }} /> : emptyPlan)}
      {labVisited && <div hidden={view !== 'lab'}><StrategyLab hasInstance={!!instance && !draftChanged} applying={busyNow} onApply={(job, candidate) => optimize('strategy', job, candidate)} onStatus={setStrategyStatus} /></div>}
    </main><footer className="app-footer"><span>RouteIQ · Delivery route planning</span></footer>
  </div></ConfirmationProvider>;
}
export default App;
