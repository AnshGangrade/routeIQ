// Presentation regressions, loaded after the existing TypeScript/React setup.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const React=require('react');
const {renderToStaticMarkup:render}=require('react-dom/server');
const {Home}=require('../src/components/Home.tsx');
const {FitnessPlot,Lineage,ResearchVisuals,ComparisonBars,CandidateComparison}=require('../src/components/ResearchVisuals.tsx');
const {driverColor,finiteSeries,sourceLabel,mapRouteStyle}=require('../src/services/presentation.ts');
const {ConfirmationProvider}=require('../src/components/Design.tsx');
const {ControllerEvidence}=require('../src/components/OptimizationDetails.tsx');
const el=(component,props)=>render(React.createElement(component,props));

test('adaptive evidence distinguishes offline proposals, fallback and measured units',()=>{
 const html=el(ControllerEvidence,{evidence:{mode:'offline fixture',model:'fixture-model',calls:2,reserved_tokens:10000,reported_tokens:0,usage_known:false,model_seconds:.2,problem:{distance_units:'meters'},decisions:[
  {stage:'initial',source:'offline fixture',accepted:true,request:{},proposal:{rationale:'<script>not executable</script>'}},
  {stage:'checkpoint',source:'deterministic fallback',accepted:false,request:{error:'timeout'},telemetry:{best_distance:100,improvement_since_checkpoint:0,stagnated:true,remaining_operations:12,operator_statistics:{swap:{attempts:2,accepted_improvements:0,rejected_moves:2,operations:3,distance_reduction:0}}}}
 ]}});
 assert.match(html,/offline fixture/);assert.match(html,/deterministic fallback/);assert.match(html,/meters/);
 assert.match(html,/incomplete reporting/);assert.match(html,/Rejected/);assert.match(html,/timeout/);
 assert.doesNotMatch(html,/<script>|trained itself|LLM proposal/);
});

test('home illustration is explicitly decorative and cannot be mistaken for route evidence',()=>{
 const html=el(Home,{hasInstance:false});
 assert.match(html,/Illustration only/);assert.match(html,/not a geographic map or route result/);
 assert.match(html,/Create route plan/);assert.match(html,/href="#lab"/);
 assert.doesNotMatch(html,/\d+\.\d+ km|% improvement|<input/);
});
test('driver colors remain consistent and distinct for the all twenty supported drivers',()=>{
 assert.equal(new Set(Array.from({length:20},(_,i)=>driverColor(i))).size,20);
 assert.equal(driverColor(0),driverColor(20));assert.match(driverColor(-1),/^#[0-9a-f]{6}$/i);
});

test('driver colors survive selection and baseline patterns in map styles',()=>{
 for (let id=0;id<20;id++) for (const method of ['nearest_neighbor','2opt','portfolio','vnd','vnd_ils','strategy','adaptive']) {
  const selected=mapRouteStyle(method,true,id),other=mapRouteStyle(method,false,id);
  assert.equal(selected.color,driverColor(id));assert.equal(other.color,selected.color);
  assert.ok(selected.weight>other.weight);assert.ok(selected.opacity>other.opacity);
  if(['nearest_neighbor','2opt'].includes(method))assert.equal(selected.dashArray,'8 6');
 }
 assert.ok(new Set(Array.from({length:20},(_,i)=>driverColor(i))).size===20);
});
test('palette uses distinct muted colors and chart nodes preserve source labels',()=>{
 for(let i=0;i<20;i++)assert.ok(new Set(driverColor(i).slice(1).match(/../g)).size>1);
 const html=el(Lineage,{records:[{strategy_id:'winner',generation:0,creation_method:'seed',parents:[]}],bestId:'winner',offline:true});
 assert.match(html,/fill="var\(--color-primary\)"/);assert.match(html,/Hand-authored/);
});
test('chart statistics ignore failed, nonfinite and negative observations but retain zero',()=>{
 assert.deepEqual(finiteSeries([null,NaN,Infinity,-1,0,12]),{min:0,max:12,count:2});
 assert.deepEqual(finiteSeries([]),{min:0,max:0,count:0});
});
for (const values of [[0],[12,12],[20,null,10],[null,NaN]]) test(`fitness chart safely renders ${JSON.stringify(values)} without interpolating missing evidence`,()=>{
 const html=el(FitnessPlot,{history:values.map((best_so_far,generation)=>({generation,best_so_far}))});
 assert.doesNotMatch(html,/NaN|Infinity|undefined/);
 if(values.every(v=>v==null||!Number.isFinite(v))) assert.match(html,/No measured fitness/);
 else assert.match(html,/lower is better/);
 if(values.length===3) assert.match(html,/d="M[^L"]+ M/);
});
test('lineage draws only recorded relationships, and distinguishes offline fixture proposals',()=>{
 const seed={strategy_id:'parent',generation:0,creation_method:'seed',parents:[]};
 const child={strategy_id:'child',generation:1,creation_method:'llm',parents:['parent','unavailable']};
 const html=el(Lineage,{records:[seed,child],bestId:'child',offline:true});
 assert.equal((html.match(/<path /g)||[]).length,1);
 assert.match(html,/Hand-authored/);assert.match(html,/Offline fixture/);assert.doesNotMatch(html,/LLM proposal/);
 assert.equal(sourceLabel('llm',false),'LLM proposal');assert.equal(sourceLabel('mutation',true),'Mutation');
});
test('distance chart retains completed zero and excludes incomplete results',()=>{
 const html=el(ComparisonBars,{mode:'road',busy:false,onView(){},rows:[{method:'nearest_neighbor',total_distance:0,execution:{status:'completed'}},{method:'vnd',total_distance:1000,execution:{status:'incomplete'}},{method:'2opt',total_distance:NaN}]});
 assert.match(html,/0 m/);assert.doesNotMatch(html,/1.00 km|Incomplete search/);
 assert.doesNotMatch(html,/NaN|2-Opt|% shorter/);assert.match(html,/width:0%/);
});
test('empty research notebook discloses missing validation and held-out evidence',()=>{
 const html=el(ResearchVisuals,{state:null});
 assert.match(html,/Not supplied by this API/);assert.match(html,/No new held-out evaluation/);
 assert.match(html,/No evaluated generations/);assert.doesNotMatch(html,/<circle/);
});
test('confirmation shell has accessible labels and a safe non-destructive action',()=>{
 const html=el(ConfirmationProvider,{children:'Application'});
 assert.match(html,/aria-labelledby="confirm-title"/);assert.match(html,/aria-describedby="confirm-copy"/);
 assert.match(html,/Keep current plan/);assert.match(html,/Confirm change/);assert.doesNotMatch(html,/<dialog[^>]* open/);
});

test('candidate comparison retains failed evaluations and separate measured work and runtime',()=>{
 const html=el(CandidateComparison,{offline:true,records:[{strategy_id:'failed-candidate',creation_method:'llm',fitness:{mean_distance:null,eligible:false,completed:0,incomplete:1,failed:1,operations:100,seconds:2}}]});
 assert.match(html,/Ineligible/);assert.match(html,/Unavailable/);assert.match(html,/0 \/ 1 \/ 1/);
 assert.match(html,/100/);assert.match(html,/2.000 s/);assert.match(html,/Offline fixture/);
 assert.doesNotMatch(html,/improved|% shorter/);
});

test('candidate comparison handles a pending record before evaluation fields arrive',()=>{
 const html=el(CandidateComparison,{offline:true,records:[{strategy_id:'pending',creation_method:'seed',fitness:{}}]});
 assert.match(html,/Pending evaluation/);assert.match(html,/Unavailable/);assert.doesNotMatch(html,/NaN|undefined|0.000 s/);
});

const {CompareScreen}=require('../src/components/CompareScreen.tsx');
const planKey = {instance_id:'a',matrix_fingerprint:'m',problem_fingerprint:'p'};
const completedAttempt = method => ({...planKey,method,status:'completed',job_id:'job-'+method,
  published:true,verified:true,operation_limit:500,time_limit_seconds:10,search_seed:0,updated:1});
function quietComparison(rows, attempts=rows.filter(r=>r.execution?.optimization_job_id).map(r=>completedAttempt(r.method))) {
 return el(CompareScreen,{attempts,instance:{instance_id:'a',mode:'synthetic',num_stops:5,num_drivers:2,stops:[1,2,3,4,5].map(stop_id=>({stop_id})),distance_units:'map_units',matrix_fingerprint:'m',problem_fingerprint:'p'},comparison:{instance_id:'a',matrix_fingerprint:'m',problem_fingerprint:'p',comparisons:rows},loading:false,error:null,busy:false,evolution:null,onRetry(){},onRun(){},onView(){}});
}
const quietRow=(method,distance,status='completed')=>({method,total_distance:distance,longest_route_distance:distance/2,server_verified:true,drivers:[{driver_id:0,route:[0,1,2,3,0],distance:distance/2},{driver_id:1,route:[0,4,5,0],distance:distance/2}],computation_time:.01,feasible:true,distance_units:'map_units',matrix_fingerprint:'m',problem_fingerprint:'p',execution:{status,termination:status==='completed'?'local_search_complete':'operation_budget',budget_exhausted:status==='incomplete',operations:100}});
test('only incomplete comparisons remain collapsed diagnostics without a recommendation',()=>{
 const html=quietComparison([quietRow('nearest_neighbor',100,'incomplete'),quietRow('portfolio',80,'incomplete')]);
 const main=html.split('<details')[0];
 assert.match(main,/No completed validated route is available yet/);
 assert.doesNotMatch(main,/80.00|100.00|% shorter|fleet distance chart|View routes/);
 assert.match(html,/80.00 map units/);assert.match(html,/operation budget reached/);
 assert.match(html,/<details class="panel comparison-diagnostics">/);assert.doesNotMatch(html,/<details[^>]* open/);
});

test('Quiet Atlas excludes failed and mismatched results from best measured selection',()=>{
 const bad=quietRow('vnd_ils',1);bad.matrix_fingerprint='other';
 const html=quietComparison([quietRow('nearest_neighbor',100),quietRow('vnd',2,'failed'),bad]);
 const hero=html.slice(html.indexOf('aria-label="Best completed validated result"'),html.indexOf('aria-label="Completed fleet distance chart"'));
 assert.match(hero,/100.00 map units/);assert.doesNotMatch(hero,/2.00 map units|1.00 map units/);assert.match(html,/Failed evaluation/);assert.match(html,/Unverified or mismatched records/);
});

test('completed comparison result takes recommendation priority over a shorter incomplete incumbent',()=>{
 const html=quietComparison([quietRow('nearest_neighbor',100),quietRow('portfolio',80,'incomplete')]);
 const hero=html.slice(html.indexOf('aria-label="Best completed validated result"'),html.indexOf('aria-label="Completed fleet distance chart"'));
 assert.match(hero,/100.00 map units/);assert.match(html,/80.00 map units/);assert.match(html,/incomplete/);
});
test('no valid comparison result is actionable and never creates a recommendation',()=>{
 const html=quietComparison([quietRow('portfolio',1,'failed')]);
 assert.doesNotMatch(html,/aria-label="Best completed validated result"/);assert.match(html,/No completed validated route is available yet/);assert.match(html,/Run route comparison/);
});

const {ComparisonRun}=require('../src/services/comparison.ts');
const presetInstance={instance_id:'a',distance_units:'map_units',num_stops:1,num_drivers:1,stops:[{stop_id:1}],matrix_fingerprint:'m',problem_fingerprint:'p'};
const presetResult=method=>({instance_id:'a',method,distance_units:'map_units',longest_route_distance:2,feasible:true,total_distance:2,matrix_fingerprint:'m',problem_fingerprint:'p',drivers:[{driver_id:0,route:[0,1,0],distance:2}],execution:{status:'completed',termination:'local_search_complete'}});
test('one comparison invocation runs exactly two baselines on one identity and rejects repeated starts',async()=>{
 const calls=[],received=[],progress=[];
 const client={solveRouting:async body=>{calls.push(body);return presetResult(body.method);},startOptimization:async body=>{calls.push(body);return {job_id:'j',instance_id:'a',method:'portfolio'};},optimizationStatus:async()=>({job_id:'j',instance_id:'a',method:'portfolio',matrix_fingerprint:'m',problem_fingerprint:'p',status:'completed',result:presetResult('portfolio')})};
 const run=new ComparisonRun(presetInstance,p=>progress.push(p),r=>received.push(r),client);
 await Promise.all([run.run(),run.run()]);
 assert.deepEqual(calls.map(c=>c.method),['nearest_neighbor','2opt']);
 assert.deepEqual(received.map(r=>r.method),['nearest_neighbor','2opt']);
 assert.ok(calls.every(c=>c.instance_id==='a'));assert.equal(progress.at(-1).status,'completed');
});
test('comparison cancellation during a baseline prevents later jobs and publishing late results',async()=>{
 let release;const received=[],progress=[],calls=[];
 const client={solveRouting:body=>{calls.push(body);return new Promise(r=>{release=r});}};
 const run=new ComparisonRun(presetInstance,p=>progress.push(p),r=>received.push(r),client);
 const pending=run.run();await run.cancel();release(presetResult('nearest_neighbor'));await pending;
 assert.equal(calls.length,1);assert.equal(received.length,0);assert.equal(progress.at(-1).status,'cancelled');
});
test('comparison retains errors instead of inventing success when no method can run',async()=>{
 const progress=[],received=[];
 const client={solveRouting:async()=>{throw Error('offline');},startOptimization:async()=>{throw Error('offline');}};
 await new ComparisonRun(presetInstance,p=>progress.push(p),r=>received.push(r),client).run();
 assert.equal(received.length,0);assert.equal(progress.at(-1).errors.length,2);assert.equal(progress.at(-1).status,'failed');
});

test('cancelling during the second baseline retains the first and suppresses the late response',async()=>{
 let release;const received=[],progress=[];
 const client={solveRouting:async body=>body.method==='2opt'?new Promise(r=>release=r):presetResult(body.method)};
 const run=new ComparisonRun(presetInstance,p=>progress.push(p),r=>received.push(r),client);const pending=run.run();
 while(!release) await new Promise(r=>setImmediate(r));
 await run.cancel();release(presetResult('2opt'));await pending;
 assert.deepEqual(received.map(r=>r.method),['nearest_neighbor']);assert.equal(progress.at(-1).status,'cancelled');
});
test('comparison rejects wrong matrix even for an otherwise feasible route',async()=>{
 const received=[],progress=[];
 const client={solveRouting:async body=>({...presetResult(body.method),matrix_fingerprint:'wrong'}),startOptimization:async()=>{throw Error('offline');}};
 await new ComparisonRun(presetInstance,p=>progress.push(p),r=>received.push(r),client).run();
 assert.equal(received.length,0);assert.equal(progress.at(-1).status,'failed');assert.equal(progress.at(-1).errors.length,2);
});

test('completed experiment loop never hides incomplete or failed evaluations in the result headline',()=>{
 const {experimentStatus}=require('../src/services/presentation.ts');
 assert.equal(experimentStatus({status:'completed',records:{a:{fitness:{incomplete:2,failed:0}}}}),'Finished with incomplete evaluations');
 assert.equal(experimentStatus({status:'completed',records:{a:{fitness:{incomplete:0,failed:1}}}}),'Finished with evaluation failures');
 assert.equal(experimentStatus({status:'cancelled',records:{}}),'cancelled');
});


test('comparison never publishes a feasible incomplete incumbent to primary route state',async()=>{
 const received=[],progress=[];
 const incomplete={...presetResult('2opt'),execution:{status:'incomplete',termination:'operation_budget',budget_exhausted:true}};
 const client={solveRouting:async body=>body.method==='2opt'?incomplete:presetResult(body.method)};
 await new ComparisonRun(presetInstance,p=>progress.push(p),r=>received.push(r),client).run();
 assert.deepEqual(received.map(r=>r.method),['nearest_neighbor']);
 assert.equal(progress.at(-1).status,'incomplete');
});

test('completed recommendation rejects contradictory completion and forged metrics',()=>{
 const {completedMeasurement}=require('../src/services/routeEvidence.ts');
 const valid=presetResult('portfolio');
 assert.equal(completedMeasurement(presetInstance,valid),true);
 for(const patch of [{longest_route_distance:NaN},{longest_route_distance:3},{total_distance:3},
   {execution:{...valid.execution,schedule_completed:false}},
   {execution:{...valid.execution,neighborhoods_truncated:1}},
   {execution:{...valid.execution,budget_exhausted:true}},
   {execution:{...valid.execution,termination:'deadline'}}])
   assert.equal(completedMeasurement(presetInstance,{...valid,...patch}),false);
 const {instance_id,...cached}=valid;
 assert.equal(completedMeasurement(presetInstance,cached),false);
 assert.equal(completedMeasurement(presetInstance,{...cached,server_verified:true}),true);
});


test('contradictory completed comparison metrics are reported as failures instead of silent success',async()=>{
 const received=[],progress=[];
 const client={solveRouting:async body=>({...presetResult(body.method),longest_route_distance:99}),startOptimization:async()=>{throw Error('unavailable')}};
 await new ComparisonRun(presetInstance,p=>progress.push(p),r=>received.push(r),client).run();
 assert.equal(received.length,0);assert.equal(progress.at(-1).status,'failed');assert.equal(progress.at(-1).errors.length,2);
});

function matchedRuns(distance=102, work=75) {
  const conventional=quietRow('vnd',100), adaptive=quietRow('adaptive',distance);
  for(const row of [conventional,adaptive]) Object.assign(row.execution,{optimization_job_id:'job-'+row.method,schedule_completed:true,search_status:'completed',independently_validated:true,operation_limit:500,time_limit_seconds:10,search_seed:0,operator_calls:6,job_elapsed_seconds:.2});
  Object.assign(adaptive.execution,{operations:work,job_elapsed_seconds:1.5,controller:{
    mode:'ollama',actual_calls:1,model_seconds:1,usage_known:true,reported_tokens:44,
    decisions:[{stage:'initial',accepted:true,source:'LLM proposal',request:{calls:1,inference_seconds:.75}}]
  }});
  return [conventional,adaptive];
}

test('matched adaptive comparison separates route quality, operations, provider and elapsed time',()=>{
  const html=quietComparison(matchedRuns());
  for(const pattern of [/longer route/,/2.00 map units difference/,/2.00%/,/25 fewer solver operations/,/25.00%/,/Total job time was higher/,/0.750 s/,/1.000 s/,/1.500 s/]) assert.match(html,pattern);
  assert.match(quietComparison(matchedRuns(98,110)),/shorter route/);
  assert.match(quietComparison(matchedRuns(98,110)),/10 more solver operations/);
  assert.match(quietComparison(matchedRuns(100,100)),/the same fleet distance/);
  const zero=matchedRuns(0,0); zero[0]={...zero[1],method:'vnd',execution:{...zero[1].execution,controller:null,optimization_job_id:'job-vnd'}};
  assert.match(quietComparison(zero),/percentage unavailable with zero baseline/);
});
test('efficiency comparisons require verified matching identity, budgets, provider and completed schedules',()=>{
  for(const patch of [{instance_id:'other'},{matrix_fingerprint:'wrong'},{problem_fingerprint:'wrong'},{distance_units:'meters'},{server_verified:false}]) {
    const [v,a]=matchedRuns();assert.match(quietComparison([v,{...a,...patch}]),/Comparison unavailable/);
  }
  for(const patch of [{status:'incomplete'},{schedule_completed:undefined},{independently_validated:undefined},{search_status:'incomplete'},{termination:'controller_stop'},{schedule_completed:false},{search_seed:1},{time_limit_seconds:undefined},{time_limit_seconds:11},{operation_limit:600},{controller:null},{controller:{mode:'offline fixture',decisions:[]}}]) {
    const [v,a]=matchedRuns();Object.assign(a.execution,patch);assert.match(quietComparison([v,a]),/Comparison unavailable/);
  }
  const [v,a]=matchedRuns(); delete a.execution.controller.decisions[0].request.inference_seconds;
  assert.match(quietComparison([v,a]),/prompt and generation\)<\/dt><dd>Unavailable/);
});
test('optimization choices explain bounded adaptive allocation and show only recorded activity',()=>{
  const {OptimizationControls,defaultBudget}=require('../src/components/OptimizationControls.tsx');
  const props={budget:defaultBudget,busy:false,job:null};
  const html=el(OptimizationControls,props);
  assert.match(html,/Hybrid VND . Conventional search/);assert.match(html,/Adaptive VND . LLM-guided search/);
  assert.match(html,/sequence of local-search neighbourhood operators/);assert.match(html,/substantially reduces solver work/);
  assert.doesNotMatch(html,/Adaptive search activity/);
  const {AdaptiveActivity}=require('../src/components/AdaptiveActivity.tsx');
  const telemetry={operator_order:['swap'],best_distance:20,improvement_since_checkpoint:2,remaining_operations:80,operator_statistics:{swap:{attempts:4,accepted_improvements:1,rejected_moves:3,operations:20,improvement_per_operation:.1}}};
  const evidence={decisions:[],pending_checkpoint:telemetry,problem:{distance_units:'meters'}};
  assert.match(el(AdaptiveActivity,{evidence}),/Requesting a search decision/);
  assert.doesNotMatch(el(AdaptiveActivity,{evidence}),/Strategy selected/);
  const decision={stage:'checkpoint',source:'deterministic fallback',request:{error:'timeout'},execution:{action:'continue',status:'applied'},telemetry};
  const actual=el(AdaptiveActivity,{evidence:{decisions:[decision],problem:evidence.problem}});
  for(const pattern of [/timeout/,/deterministic fallback/,/continue \/ applied/,/20.00 m/,/80 operations remaining/,/4 attempts/])assert.match(actual,pattern);
});


test('portfolio remains historical evidence only, with no standalone choice',()=>{
 const {OptimizationControls,defaultBudget}=require('../src/components/OptimizationControls.tsx');
 assert.doesNotMatch(el(OptimizationControls,{budget:defaultBudget}),/portfolio/i);
 const html=quietComparison([quietRow('portfolio',1),quietRow('2opt',100)]);
 assert.doesNotMatch(html.split('<details')[0],/portfolio/i);
 assert.match(html,/Constructor portfolio/);
 assert.doesNotMatch(html,/Calculate Constructor portfolio|View Constructor portfolio/);
});

test('efficiency guidance distinguishes an absent pair from either missing method',()=>{
 const [v,a]=matchedRuns();
 assert.doesNotMatch(quietComparison([quietRow('2opt',10)]),/Search efficiency vs route quality|Missing result:/);
 for(const [row,missing] of [[v,'Adaptive VND'],[a,'Hybrid VND']]){
   const html=quietComparison([row]);
   assert.match(html,/Run both Hybrid VND and Adaptive VND on the same plan to compare search efficiency/);
   assert.ok(html.includes(missing+' has not been run on this plan'));assert.doesNotMatch(html,/Missing result:/);assert.doesNotMatch(html,/Comparison unavailable\./);
 }
});
test('all mismatched budgets and missing historical settings identify the affected runs',()=>{
 const [v,a]=matchedRuns();Object.assign(a.execution,{search_seed:7,operation_limit:250,time_limit_seconds:20});
 const html=quietComparison([v,a]);
 for(const text of ['Different search seeds (Hybrid VND 0 vs Adaptive VND 7)',
   'Different operation limits (Hybrid VND 500 vs Adaptive VND 250)',
   'Different configured time limits (Hybrid VND 10 s vs Adaptive VND 20 s)']) assert.ok(html.includes(text));
 delete v.execution.time_limit_seconds;
 assert.match(quietComparison([v,a]),/Hybrid VND has no valid saved configured time limit/);
});
test('identity, status, validation and provider exclusions are explained individually',()=>{
 const [v,a]=matchedRuns();
 Object.assign(v,{problem_fingerprint:'old',matrix_fingerprint:'old',distance_units:'meters',server_verified:false});
 Object.assign(a.execution,{status:'incomplete',termination:'deadline',controller:null});
 const html=quietComparison([v,a]);
 for(const pattern of [/problem fingerprint/,/matrix fingerprint/,/different distance units/,/lacks independent route verification/,
   /did not complete its search schedule \(incomplete, deadline\)/,/lacks a recorded accepted Ollama initial selection/])assert.match(html,pattern);
 assert.doesNotMatch(html,/Compared with Hybrid VND, adaptive search produced/);
});


test('both methods report their own latest attempt even without a saved row',()=>{
 const rows=matchedRuns(), done=rows.map(r=>completedAttempt(r.method));
 assert.doesNotMatch(quietComparison([],[]),/has not been run|Search efficiency vs route quality/);
 for (const attempts of [[done[0]],[done[1]],done]) {
   const running=quietComparison([],attempts.map(a=>({...a,status:'running'})));
   for(const a of attempts) assert.ok(running.includes((a.method==='vnd'?'Hybrid':'Adaptive')+' VND is running.'));
 }
 for(const status of ['failed','cancelled','incomplete']) {
   const html=quietComparison([],done.map(a=>({...a,status,termination:status==='incomplete'?'operation_budget':status})));
   for(const name of ['Hybrid VND','Adaptive VND'])assert.ok(html.includes(name+({failed:' failed',cancelled:' was cancelled',incomplete:' search was incomplete'}[status])));
   assert.doesNotMatch(html,/has not been run/);
 }
 const {fromJob,launchFailure}=require('../src/services/optimizationAttempts.ts');
 for(const method of ['vnd','adaptive']){
   const start={...completedAttempt(method),job_id:undefined,status:'pending',verified:false,published:false};
   const other=done.find(a=>a.method!==method);
   const render=(patch,records=[])=>quietComparison(records,[other,{...start,...patch}]);
   const unavailable=Object.assign(new Error('private provider payload'),{status:503});
   assert.match(render({status:'failed',termination:'launch_failed',failure:launchFailure(unavailable,method)}),
     method==='vnd'?/backend could not confirm/:/Ollama availability check failed/);
   const failed=render({status:'failed',termination:'request_failure',job_id:'latest'},rows);
   assert.match(failed,/previous completed .* route was retained/);assert.doesNotMatch(failed,/private provider payload|has not been run|Compared with Hybrid VND, adaptive search produced/);
   assert.match(render({status:'cancelled'}),/was cancelled/);
   assert.match(render({status:'unavailable',job_id:'gone'}),/no longer available/);
   const incomplete=fromJob(start,{...start,status:'incomplete',job_id:'latest',termination:'operation_budget',
     result:{...planKey,method,feasible:true,total_distance:12,execution:{independently_validated:true,optimization_job_id:'latest'}}});
   assert.match(render(incomplete),/operation budget reached.*Validated incumbent at 12.00 map units.*Excluded/);
   const admitted=completedAttempt(method);
   assert.match(render(admitted),/has not synchronized/);
   assert.match(render({...admitted,job_id:'new'},rows),/has not synchronized/);
   for(const field of ['instance_id','matrix_fingerprint','problem_fingerprint'])
     assert.match(render({...admitted,[field]:'different'}),/has not been run/);
   for(const field of ['published','verified'])assert.match(render({...admitted,[field]:false},rows),/lacks confirmation/);
 }
 for(const [kind,pattern] of [['timeout',/timed out/],['invalid_model_response',/invalid strategy response/],['inapplicable_construction',/unsupported/]]){
   const job={...done[1],status:'failed',termination:'controller_unavailable',controller:{decisions:[{stage:'initial',accepted:false,request:{failure_kind:kind}}]}};
   assert.match(quietComparison(rows,[done[0],fromJob(done[1],job)]),pattern);
 }
 assert.match(quietComparison(rows,done),/Compared with Hybrid VND, adaptive search produced/);
 assert.doesNotMatch(quietComparison(rows,[]),/Compared with Hybrid VND, adaptive search produced/);
 delete rows[1].execution.optimization_job_id;
 assert.match(quietComparison(rows,done),/has not synchronized/);
});

test('storage round-trips sanitized bounded attempts and safely handles corruption or denied writes',()=>{
 const {saveAttempt,readAttempts}=require('../src/services/optimizationAttempts.ts');
 let value=null;
 const original=global.localStorage;
 try{
   global.localStorage={getItem:()=>value,setItem:(_,v)=>{value=v;}};
   let rows=[];
   for(let i=0;i<60;i++)rows=saveAttempt(rows,{...completedAttempt('adaptive'),instance_id:'plan-'+i,prompt:'sensitive',error:'sensitive'});
   assert.equal(rows.length,40);assert.equal(readAttempts().length,40);assert.doesNotMatch(value,/sensitive/);
   rows=saveAttempt(rows,{...rows[0],status:'failed',failure:'timeout'});assert.equal(rows.length,40);assert.deepEqual(readAttempts()[0].failure,'timeout');
   saveAttempt(rows,{...rows[0],status:'failed',failure:'invalid_settings',operation_limit:-1});
   assert.equal(readAttempts()[0].operation_limit,null);assert.equal(readAttempts()[0].failure,'invalid_settings');
   value='broken';assert.deepEqual(readAttempts(),[]);value='[{},null]';assert.deepEqual(readAttempts(),[]);
   global.localStorage={getItem(){throw Error()},setItem(){throw Error()}};assert.deepEqual(readAttempts(),[]);assert.equal(saveAttempt([],rows[0]).length,1);
 }finally{if(original===undefined)delete global.localStorage;else global.localStorage=original;}
});
