import packageInfo from '../../frontend/package.json' with {type:'json'};
const {version}=packageInfo;
import { availability, probe, target, type CheckResult, type State } from './probe.ts';
import { cleanAlerts, discordDestination, dispatchAlerts, enqueueAlert, type Destination } from './alerts.ts';

interface Env {
  DB:D1Database;
  ASSETS:Fetcher;
  HEX_ALLOWED_HOSTS:string;
  HEX_ORIGIN:string;
  HEX_OWNER_TOKEN?:string;
  HEX_DEVELOPMENT?:string;
  HEX_RUNTIME?:'node-sqlite';
  HEX_LOCAL_POLICY?:LocalPolicy;
  HEX_DISCORD_WEBHOOK?:string;
}
type MonitorRow={id:string;name:string;url:string;host:string;interval_seconds:number;slow_ms:number;enabled:number;public_visible:number;revision:number;created_at:number;next_check_at:number;lease_token:string|null;current_state:State;last_checked_at:number|null;last_latency_ms:number|null;last_http_status:number|null};
// The native launcher injects these functions. A hosted Worker cannot opt into
// local network monitoring using request parameters or secret strings.
type LocalPolicy={
  prepare(input:unknown):Promise<{url:URL;metadata?:(id:string)=>D1PreparedStatement}>;
  probe(monitor:MonitorRow):Promise<CheckResult>;
  verification(id:string):Promise<unknown>;
  verify(monitor:MonitorRow):Promise<{status:number;message?:string;verification?:unknown}>;
};
const localPolicy=(env:Env)=>env.HEX_RUNTIME==='node-sqlite'&&typeof env.HEX_LOCAL_POLICY?.prepare==='function'?env.HEX_LOCAL_POLICY:undefined;
type CheckRow={monitor_id:string;checked_at:number;state:State;latency_ms:number|null;http_status:number|null;reason:string};
type IncidentRow={id:string;monitor_id:string;monitor_name:string;kind:'SLOW'|'DOWN';opened_at:number;resolved_at:number|null;resolution:string|null};
type CountRow={monitor_id:string;total_checks:number;up:number;down:number;total_latency:number;latency_count:number};
type SnapshotRow={generated_at:number;payload:string};
const DAY=86_400_000;
const iso=(n:number|null)=>n===null?null:new Date(n).toISOString();
const abnormal=(s:State)=>s==='SLOW'||s==='DOWN';
function effective(m:MonitorRow,now:number):State{
  if(!m.enabled)return 'PAUSED';
  if(m.last_checked_at===null||now-m.last_checked_at>Math.max(3*m.interval_seconds*1000,900_000))return 'PENDING';
  return m.current_state;
}
function monitor(m:MonitorRow,now:number){
  return {id:m.id,name:m.name,url:m.url,host:m.host,intervalSeconds:m.interval_seconds,slowMs:m.slow_ms,enabled:!!m.enabled,
    publicVisible:!!m.public_visible,createdAt:iso(m.created_at),nextCheckAt:iso(m.next_check_at),state:effective(m,now),
    lastCheckedAt:iso(m.last_checked_at),latencyMs:m.last_latency_ms,httpStatus:m.last_http_status};
}
const check=(c:CheckRow)=>({checkedAt:iso(c.checked_at),state:c.state,latencyMs:c.latency_ms,httpStatus:c.http_status,reason:c.reason});
const incident=(i:IncidentRow)=>({id:i.id,monitorId:i.monitor_id,monitorName:i.monitor_name,kind:i.kind,openedAt:iso(i.opened_at),resolvedAt:iso(i.resolved_at),resolution:i.resolution});
function json(data:unknown,status=200){return Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});}
function error(message:string,status=400){return json({message},status);}
class ApiError extends Error{readonly status:number;constructor(message:string,status=400){super(message);this.status=status;}}
async function rows<T>(st:D1PreparedStatement){return (await st.all<T>()).results;}
async function get(db:D1Database,id:string){const m=await db.prepare('SELECT * FROM monitors WHERE id=?').bind(id).first<MonitorRow>(); if(!m)throw new ApiError('Monitor não encontrado.',404);return m;}

function formatInput(v:unknown){
  if(!v||typeof v!=='object'||Array.isArray(v))throw new ApiError('Dados inválidos.');
  const f=v as Record<string,unknown>;
  if(typeof f.name!=='string'||!f.name.trim()||f.name.trim().length>80)throw new ApiError('Nome deve ter entre 1 e 80 caracteres.');
  if(typeof f.intervalSeconds!=='number'||!Number.isInteger(f.intervalSeconds)||f.intervalSeconds<300||f.intervalSeconds>3600||f.intervalSeconds%300)
    throw new ApiError('Intervalo deve ser de 5 a 60 minutos, em múltiplos de 5.');
  if(typeof f.slowMs!=='number'||!Number.isInteger(f.slowMs)||f.slowMs<100||f.slowMs>10000)throw new ApiError('Latência deve ficar entre 100 e 10000 ms.');
  if(typeof f.publicVisible!=='boolean')throw new ApiError('Visibilidade inválida.');
  return {name:f.name.trim(),interval:f.intervalSeconds,slow:f.slowMs,pub:Number(f.publicVisible),url:f.url,enabled:f.enabled};
}
async function body(req:Request){
  if(!req.headers.get('Content-Type')?.startsWith('application/json'))throw new ApiError('Envie dados JSON.',415);
  const text=await req.text();if(text.length>4096)throw new ApiError('Dados muito grandes.',413);
  try{return JSON.parse(text) as unknown;}catch{throw new ApiError('JSON inválido.');}
}

// Development bypass is never set in production. The hosted dashboard stays private;
// the public status API exposes only the deliberate projection defined below.
async function authorized(req:Request,env:Env){
  const url=new URL(req.url);
  if(env.HEX_DEVELOPMENT==='1'&&['127.0.0.1','localhost'].includes(url.hostname)&&req.headers.get('X-Hex-Client')==='local')return true;
  const token=env.HEX_OWNER_TOKEN;
  const offered=req.headers.get('Authorization');
  if(!token||token.length<32||!offered?.startsWith('Bearer ')||offered.length>512)return false;
  const enc=new TextEncoder();
  const a=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(offered.slice(7))));
  const b=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(token)));
  let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];
  return diff===0;
}
function mutationAllowed(req:Request,env:Env){
  const from=req.headers.get('Origin');
  const here=new URL(req.url).origin;
  if(req.headers.get('X-Hex-Client')!=='local'||(from!==null&&from!==here&&from!==env.HEX_ORIGIN))throw new ApiError('Operação não autorizada.',403);
}

async function snapshots(db:D1Database){
  const now=Date.now();
  const queries=await db.batch([
    db.prepare('SELECT * FROM monitors ORDER BY created_at,id'),
    db.prepare("SELECT monitor_id,COUNT(*) AS total_checks,SUM(CASE WHEN state IN ('UP','SLOW') THEN 1 ELSE 0 END) AS up,SUM(CASE WHEN state='DOWN' THEN 1 ELSE 0 END) AS down,COALESCE(SUM(CASE WHEN state IN ('UP','SLOW') THEN latency_ms ELSE 0 END),0) AS total_latency,SUM(CASE WHEN state IN ('UP','SLOW') AND latency_ms IS NOT NULL THEN 1 ELSE 0 END) AS latency_count FROM checks WHERE checked_at>=? GROUP BY monitor_id").bind(now-DAY),
    db.prepare('SELECT * FROM (SELECT c.*,ROW_NUMBER() OVER(PARTITION BY monitor_id ORDER BY checked_at DESC,id DESC) AS rn FROM checks c WHERE checked_at>=?) WHERE rn<=42 ORDER BY checked_at,id').bind(now-DAY),
    db.prepare('SELECT i.*,m.name AS monitor_name FROM incidents i JOIN monitors m ON m.id=i.monitor_id ORDER BY i.opened_at DESC LIMIT 100')
  ]);
  const ms=queries[0].results as MonitorRow[],counts=queries[1].results as CountRow[],cs=queries[2].results as CheckRow[],inc=queries[3].results as IncidentRow[];
  const cc=new Map(counts.map(c=>[c.monitor_id,c]));
  const summaries=ms.map(m=>{const c=cc.get(m.id);const up=c?.up??0,down=c?.down??0;return {monitor:monitor(m,now),checks:cs.filter(x=>x.monitor_id===m.id).map(check),uptime:availability(up,down),measuredChecks:up+down,totalChecks:c?.total_checks??0};});
  const up=counts.reduce((a,c)=>a+c.up,0),down=counts.reduce((a,c)=>a+c.down,0),lc=counts.reduce((a,c)=>a+c.latency_count,0);
  const online=summaries.filter(s=>s.monitor.state==='UP').length,slow=summaries.filter(s=>s.monitor.state==='SLOW').length,offline=summaries.filter(s=>s.monitor.state==='DOWN').length;
  const overview={monitors:summaries,incidents:inc.slice(0,20).map(incident),total:ms.length,totalChecks:counts.reduce((a,c)=>a+c.total_checks,0),online,slow,down:offline,unknown:ms.length-online-slow-offline,uptime:availability(up,down),averageLatency:lc?counts.reduce((a,c)=>a+c.total_latency,0)/lc:null,asOf:iso(now)};
  const visible=new Set(ms.filter(m=>m.public_visible).map(m=>m.id));
  const status={monitors:summaries.filter(s=>visible.has(s.monitor.id)).map(s=>({monitorId:s.monitor.id,name:s.monitor.name,state:s.monitor.state,lastCheckedAt:s.monitor.lastCheckedAt,uptime:s.uptime,measuredChecks:s.measuredChecks,totalChecks:s.totalChecks,checks:s.checks.map(c=>({checkedAt:c.checkedAt,state:c.state}))})),
    incidents:inc.filter(i=>visible.has(i.monitor_id)).slice(0,30).map(i=>({monitorId:i.monitor_id,monitorName:i.monitor_name,kind:i.kind,openedAt:iso(i.opened_at),resolvedAt:iso(i.resolved_at)})),asOf:iso(now)};
  const save=db.prepare('INSERT INTO snapshots(name,generated_at,payload) VALUES(?,?,?) ON CONFLICT(name) DO UPDATE SET generated_at=excluded.generated_at,payload=excluded.payload WHERE snapshots.generated_at<=excluded.generated_at');
  await db.batch([save.bind('overview',now,JSON.stringify(overview)),save.bind('status',now,JSON.stringify(status))]);
}
async function snapshot(db:D1Database,name:'overview'|'status'){
  let s=await db.prepare('SELECT generated_at,payload FROM snapshots WHERE name=?').bind(name).first<SnapshotRow>();
  if(!s){await snapshots(db);s=await db.prepare('SELECT generated_at,payload FROM snapshots WHERE name=?').bind(name).first<SnapshotRow>();}
  if(!s)throw new Error('Snapshot unavailable');
  const data=JSON.parse(s.payload);
  // A dead scheduler is not an availability success. Keep the last measured history, not stale green states.
  if(Date.now()-s.generated_at>900_000){
    if(name==='overview'){
      for(const x of data.monitors){if(x.monitor.enabled)x.monitor.state='PENDING';}
      data.online=0;data.slow=0;data.down=0;data.unknown=data.total;
    }else for(const m of data.monitors)if(m.state!=='PAUSED')m.state='PENDING';
  }
  return data;
}
async function detail(db:D1Database,id:string,policy?:LocalPolicy){
  const m=await get(db,id),now=Date.now();
  const res=await db.batch([
    db.prepare("SELECT COUNT(*) AS total_checks,SUM(CASE WHEN state IN ('UP','SLOW') THEN 1 ELSE 0 END) up,SUM(CASE WHEN state='DOWN' THEN 1 ELSE 0 END) down FROM checks WHERE monitor_id=? AND checked_at>=?").bind(id,now-DAY),
    db.prepare('SELECT * FROM (SELECT * FROM checks WHERE monitor_id=? AND checked_at>=? ORDER BY checked_at DESC,id DESC LIMIT 240) ORDER BY checked_at,id').bind(id,now-DAY),
    db.prepare('SELECT i.*,m.name AS monitor_name FROM incidents i JOIN monitors m ON m.id=i.monitor_id WHERE i.monitor_id=? ORDER BY i.opened_at DESC LIMIT 50').bind(id)
  ]);
  const c=res[0].results[0] as {up:number|null;down:number|null;total_checks:number};const up=c.up??0,down=c.down??0;
  const history=(res[1].results as CheckRow[]).map(check);
  return {summary:{monitor:monitor(m,now),checks:history.slice(-42),uptime:availability(up,down),measuredChecks:up+down,totalChecks:c.total_checks},history,incidents:(res[2].results as IncidentRow[]).map(incident),...(policy?{verification:await policy.verification(id)}:{})};
}
async function create(env:Env,req:Request){
  const f=formatInput(await body(req));
  let registration:{url:URL;metadata?:(id:string)=>D1PreparedStatement};
  const policy=localPolicy(env);
  try{registration=policy?await policy.prepare(f.url):{url:target(f.url,env.HEX_ALLOWED_HOSTS)};}catch(e){throw new ApiError((e as Error).message);}
  const {url,metadata}=registration,id=crypto.randomUUID(),now=Date.now();
  try{
    const insert=env.DB.prepare('INSERT INTO monitors(id,name,url,host,interval_seconds,slow_ms,public_visible,created_at,next_check_at) SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM monitors)<10 RETURNING id').bind(id,f.name,url.toString(),url.hostname,f.interval,f.slow,f.pub,now,now);
    const inserted=metadata?(await env.DB.batch([insert,metadata(id)]))[0].results[0]:await insert.first<{id:string}>();
    if(!inserted)throw new ApiError('Limite de 10 monitores nesta versão.');
  }catch(e){if(e instanceof ApiError)throw e;if(String(e).includes('UNIQUE constraint failed'))throw new ApiError('Já existe um monitor para esse domínio.',409);throw e;}
  await snapshots(env.DB);return json(monitor(await get(env.DB,id),Date.now()),201);
}
async function update(env:Env,id:string,req:Request){
  const f=formatInput(await body(req));if(typeof f.enabled!=='boolean')throw new ApiError('Estado inválido.');
  const value=Number(f.enabled),now=Date.now();
  await get(env.DB,id);
  await env.DB.batch([
    env.DB.prepare("UPDATE monitors SET name=?,interval_seconds=?,slow_ms=?,enabled=?,public_visible=?,revision=revision+1,lease_token=NULL,current_state=CASE WHEN ?=0 THEN 'PAUSED' WHEN enabled=0 THEN 'PENDING' ELSE current_state END WHERE id=?").bind(f.name,f.interval,f.slow,value,f.pub,value,id),
    env.DB.prepare("UPDATE incidents SET resolved_at=?,resolution='PAUSED' WHERE monitor_id=? AND resolved_at IS NULL AND ?=0").bind(now,id,value)
  ]);
  await snapshots(env.DB);return json(monitor(await get(env.DB,id),now));
}
async function record(db:D1Database,m:MonitorRow,result:CheckResult,lease:string,destination:Destination|null){
  const now=Date.now();
  const guard='id=? AND enabled=1 AND revision=? AND lease_token=?';
  const g=[m.id,m.revision,lease];
  const statements=[db.prepare("INSERT INTO checks(monitor_id,checked_at,state,latency_ms,http_status,reason) SELECT id,?,?,?,?,? FROM monitors WHERE "+guard).bind(now,result.state,result.latencyMs,result.httpStatus,result.reason,...g)];
  if(result.state==='UP'){
    if(destination)statements.push(enqueueAlert(db,destination,'RECOVERED',m.id,m.revision,lease,now));
    statements.push(db.prepare("UPDATE incidents SET resolved_at=?,resolution='RECOVERED' WHERE monitor_id=? AND resolved_at IS NULL AND EXISTS(SELECT 1 FROM monitors WHERE "+guard+")").bind(now,m.id,...g));
  }else if(abnormal(result.state)&&abnormal(m.current_state)){
    const incidentId=crypto.randomUUID();
    statements.push(db.prepare("INSERT OR IGNORE INTO incidents(id,monitor_id,kind,opened_at) SELECT ?,id,?,? FROM monitors WHERE "+guard).bind(incidentId,result.state,now,...g));
    if(destination)statements.push(enqueueAlert(db,destination,'OPENED',m.id,m.revision,lease,now,incidentId));
  }
  statements.push(db.prepare("UPDATE monitors SET current_state=?,last_checked_at=?,last_latency_ms=?,last_http_status=?,next_check_at=MAX(next_check_at,?),lease_token=NULL WHERE "+guard).bind(result.state,now,result.latencyMs,result.httpStatus,result.retryAt??0,...g));
  await db.batch(statements);
}
export async function runChecks(env:Env,scheduledTime=Date.now(),fetcher:typeof fetch=fetch){
  const now=Number.isFinite(scheduledTime)&&scheduledTime>0?Math.min(Date.now(),scheduledTime):Date.now(),lease=crypto.randomUUID();
  const destination=await discordDestination(env.HEX_DISCORD_WEBHOOK);
  const due=await rows<MonitorRow>(env.DB.prepare('UPDATE monitors SET lease_token=?,next_check_at=?+interval_seconds*1000 WHERE id IN(SELECT id FROM monitors WHERE enabled=1 AND next_check_at<=? ORDER BY next_check_at LIMIT 10) RETURNING *').bind(lease,now,now));
  const policy=localPolicy(env);
  await Promise.all(due.map(async m=>record(env.DB,m,policy?await policy.probe(m):await probe(m.url,env.HEX_ALLOWED_HOSTS,m.slow_ms,fetcher),lease,destination)));
  await env.DB.prepare('DELETE FROM checks WHERE checked_at<?').bind(Date.now()-30*DAY).run();
  await snapshots(env.DB);
  // Monitoring results and snapshots remain independent of Discord delivery.
  // Always clean retained records, including after a webhook is disabled.
  try{
    await cleanAlerts(env.DB,Date.now());
    if(destination)await dispatchAlerts(env.DB,destination,fetcher);
  }catch{console.error('Hex alert queue processing failed');}
}
export default {
  async fetch(req,env):Promise<Response>{
    const path=new URL(req.url).pathname;
    if(!path.startsWith('/api/'))return env.ASSETS.fetch(req);
    try{
      if(req.method==='GET'&&path==='/api/health')return json({status:'ok',version,runtime:env.HEX_RUNTIME==='node-sqlite'?'node-sqlite':'cloudflare-worker'});
      if(req.method==='GET'&&path==='/api/status'){
        const data=await snapshot(env.DB,'status');
        // Check current visibility even if a previous snapshot regeneration failed.
        const visible=new Set((await rows<{id:string}>(env.DB.prepare('SELECT id FROM monitors WHERE public_visible=1'))).map(x=>x.id));
        const projected=<T extends {monitorId:string}>(items:T[])=>items.filter(x=>visible.has(x.monitorId)).map(({monitorId:_,...rest})=>rest);
        return json({monitors:projected(data.monitors),incidents:projected(data.incidents),asOf:data.asOf});
      }
      if(!await authorized(req,env))return error('Acesso privado. Entre com a credencial do proprietário.',401);
      if(req.method==='GET'&&path==='/api/overview')return json(await snapshot(env.DB,'overview'));
      if(req.method==='GET'&&path==='/api/incidents')return json((await rows<IncidentRow>(env.DB.prepare('SELECT i.*,m.name AS monitor_name FROM incidents i JOIN monitors m ON m.id=i.monitor_id ORDER BY i.opened_at DESC LIMIT 100'))).map(incident));
      if(req.method==='POST'&&path==='/api/monitors'){mutationAllowed(req,env);return await create(env,req);}
      const verification=path.match(/^\/api\/monitors\/([0-9a-f-]{36})\/verify$/);
      if(verification&&req.method==='POST'){
        const policy=localPolicy(env);if(!policy)return error('Verificação de rede privada indisponível neste ambiente.',404);
        mutationAllowed(req,env);
        const result=await policy.verify(await get(env.DB,verification[1]));
        if(result.status===200)await snapshots(env.DB);
        return json(result.status===200?result.verification:{message:result.message},result.status);
      }
      const match=path.match(/^\/api\/monitors\/([0-9a-f-]{36})$/);
      if(match){if(req.method==='GET')return json(await detail(env.DB,match[1],localPolicy(env)));if(req.method==='PATCH'){mutationAllowed(req,env);return await update(env,match[1],req);}}
      return error('Rota não encontrada.',404);
    }catch(e){if(e instanceof ApiError)return error(e.message,e.status);console.error('Hex request failed',e);return error('Não foi possível concluir a operação.',500);}
  },
  async scheduled(controller,env){await runChecks(env,controller.scheduledTime);}
} satisfies ExportedHandler<Env>;
