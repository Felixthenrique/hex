import React, { useEffect, useMemo, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, ArrowLeft, ArrowRight, ArrowUpRight, ChevronDown, ChevronRight, Cloud, Code2, Globe, ShieldCheck, LayoutDashboard, Menu, Monitor as MonitorIcon, Pause, Play, Plus, RefreshCw, Search, Settings2, TriangleAlert, X } from 'lucide-react';
import './styles.css';
import {version} from '../package.json';
const releaseLabel=`Beta v${version}`;
const ownerTokenKey='hex.owner.session';
const localInstance=['127.0.0.1','localhost'].includes(location.hostname);
const localRuntime=localInstance;
const installUrl='https://github.com/Felixthenrique/hex#instalação-local';
const intervalOptions=[300,600,900,1800,3600];
const isNumber=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const ownerToken=()=>{try{return sessionStorage.getItem(ownerTokenKey)}catch{return null}};
const clearOwnerToken=()=>{try{sessionStorage.removeItem(ownerTokenKey)}catch{/* unavailable storage */}};

type State = 'PENDING'|'UP'|'SLOW'|'DOWN'|'BACKOFF'|'RESTRICTED'|'REDIRECT'|'BLOCKED'|'PAUSED';
type Monitor={id:string;name:string;url:string;host:string;intervalSeconds:number;slowMs:number;enabled:boolean;publicVisible:boolean;createdAt:string;nextCheckAt:string|null;state:State|null;lastCheckedAt?:string|null;latencyMs?:number|null;httpStatus?:number|null};
type Check={checkedAt:string;state:State|null;latencyMs?:number|null;httpStatus?:number|null;reason?:string|null};
type Summary={monitor:Monitor;checks:Check[];uptime?:number|null;measuredChecks:number;totalChecks?:number|null};
type Incident={id:string;monitorId:string;monitorName:string;kind:'SLOW'|'DOWN';openedAt:string;resolvedAt?:string|null;resolution?:string|null};
type Overview={monitors:Summary[];incidents:Incident[];total:number;online:number;slow:number;down:number;unknown:number;uptime?:number|null;averageLatency?:number|null;totalChecks?:number|null;asOf:string};
type LocalVerification={required:true;verified:boolean;verificationUrl:string;challenge?:string;expiresAt?:string};
type Detail={summary:Summary;history:Check[];incidents:Incident[];verification?:LocalVerification|null};
type PublicMonitor={name:string;state:State|null;lastCheckedAt?:string|null;uptime?:number|null;measuredChecks:number;checks:Check[]};
type PublicStatus={monitors:PublicMonitor[];incidents:Omit<Incident,'id'|'monitorId'|'resolution'>[];asOf:string};
type Route={page:'overview'|'monitors'|'detail'|'new'|'edit'|'incidents'|'status';id?:string};
const stateLabels:Record<State,string>={PENDING:'Aguardando',UP:'Online',SLOW:'Instável',DOWN:'Offline',BACKOFF:'Limite da fonte',RESTRICTED:'Restrito',REDIRECT:'Redireciona',BLOCKED:'Bloqueado',PAUSED:'Pausado'};
const labelState=(s:State|null|undefined)=>s&&Object.hasOwn(stateLabels,s)?stateLabels[s]:stateLabels.PENDING;
const color=(s:State|null|undefined)=>s==='UP'?'good':s==='SLOW'?'warn':s==='DOWN'?'bad':s==='BACKOFF'?'warn':'muted';
const pose=(s:State|null|undefined)=>s==='UP'?'online':s==='DOWN'?'offline':s==='PAUSED'?'sleep':'slow';
const pct=(v?:number|null)=>!isNumber(v)?'—':new Intl.NumberFormat('pt-BR',{maximumFractionDigits:2,minimumFractionDigits:0}).format(v)+'%';
const count=(v:number)=>String(v).padStart(2,'0');
const timestamp=(v?:string|null)=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const date=(v?:string|null)=>timestamp(v)?new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short'}).format(new Date(v!)):'—';
const time=(v?:string|null)=>timestamp(v)?new Intl.DateTimeFormat('pt-BR',{hour:'2-digit',minute:'2-digit'}).format(new Date(v!)):'—';
const ms=(v?:number|null)=>isNumber(v)?`${Math.round(v)} ms`:'—';
function route():Route{const p=location.hash.replace(/^#\/?/,'').split('/');if(p[0]==='status')return{page:'status'};if(p[0]==='incidentes')return{page:'incidents'};if(p[0]==='novo')return{page:'new'};if(p[0]==='monitores'&&p[1])return{page:p[2]==='editar'?'edit':'detail',id:p[1]};if(p[0]==='monitores')return{page:'monitors'};return{page:'overview'};}
function useRoute(){const[value,setValue]=useState(route);useEffect(()=>{const update=()=>{setValue(route());window.scrollTo({top:0,behavior:'instant'});};window.addEventListener('hashchange',update);return()=>window.removeEventListener('hashchange',update);},[]);return value;}
async function api<T>(path:string,options:RequestInit={},candidate?:string):Promise<T>{
 const privateRequest=path!=='/status';const offered=privateRequest?(candidate??ownerToken()):null;
 const headers=new Headers(options.headers);headers.set('Content-Type','application/json');headers.set('X-Hex-Client','local');if(offered)headers.set('Authorization','Bearer '+offered);
 const r=await fetch('/api'+path,{...options,headers,cache:'no-store'});
 if(!r.ok){
   if(privateRequest&&r.status===401){if(candidate===undefined&&ownerToken()===offered){clearOwnerToken();window.dispatchEvent(new Event('hex:unauthorized'));}throw new Error('Credencial inválida ou ausente.');}
   let message='Não foi possível carregar os dados.';try{const p=await r.json();message=p.message||message;}catch{}throw new Error(message);
 }
 return r.json();
}
function useData<T>(path:string,refresh=true){
 const [data,setData]=useState<T>();const[error,setError]=useState('');const[revision,setRevision]=useState(0);
 useEffect(()=>{const controller=new AbortController();let busy=false;let active=true;setData(undefined);setError('');
 const fetchData=async()=>{if(busy||!active)return;busy=true;try{const next=await api<T>(path,{signal:controller.signal});if(active){setData(next);setError('');}}catch(e){if(active&&!controller.signal.aborted)setError(e instanceof Error?e.message:'Sem conexão');}finally{busy=false;}};
 void fetchData();const id=refresh?window.setInterval(()=>{if(!document.hidden)void fetchData();},60000):undefined;
 const visible=()=>{if(!document.hidden)void fetchData();};document.addEventListener('visibilitychange',visible);
 return()=>{active=false;controller.abort();if(id!==undefined)clearInterval(id);document.removeEventListener('visibilitychange',visible);};
 },[path,revision,refresh]);
 return {data,error,refresh:()=>setRevision(n=>n+1)};
}
function Cat({state='UP',art=false}:{state?:State|null;art?:boolean}){return <img alt="" aria-hidden="true" src={'/brand/cat-'+pose(state)+'.svg'} className={'cat'+(art?' art':'')} />;}
function Brand({compact=false}:{compact?:boolean}){return <a className={"brand"+(compact?" brand-compact":" brand-integrated")} href="#/" aria-label="Hex — início"><img className={compact?"hex-wordmark":"hex-logo"} src={compact?"/brand/hex-wordmark.svg":"/brand/hex-logo-dark.svg"} alt=""/></a>}
function StateLabel({state}:{state:State|null|undefined}){return <span className={'state '+color(state)}><i className="dot"/>{labelState(state)}</span>}
const samples=(n:number)=>n+' '+(n===1?'amostra':'amostras');
const validSamples=(n:number)=>samples(n)+(n===1?' válida':' válidas');
function Bars({checks}:{checks:Check[]}){const recent=checks.slice(-42);const blanks=Array.from({length:42-recent.length},()=>null);return <div className="bars" aria-label={recent.length+' checagens, '+(42-recent.length)+' espaços sem dados'}>{[...blanks,...recent].map((c,i)=><i key={i} className={c?color(c.state):'unknown'} title={c?date(c.checkedAt)+' · '+labelState(c.state):'Sem checagem'}/>)}</div>}
function Loading({error}:{error?:string}){return <div className="empty"><Cat state="PENDING" art/><p>{error||'Buscando os dados do monitoramento…'}</p></div>}
function PageTitle({title,subtitle,action}:{title:string;subtitle?:string;action?:React.ReactNode}){return <header className="title-row"><div><h1>{title}</h1>{subtitle&&<p>{subtitle}</p>}</div>{action}</header>}
function Metrics({items}:{items:{label:string;value:string;foot?:string;className?:string}[]}){return <div className="metrics">{items.map(i=><div className="metric" key={i.label}><label>{i.label}</label><div className={'num '+(i.className||'')}>{i.value}</div>{i.foot&&<small>{i.foot}</small>}</div>)}</div>}
function Footer({publicPage=false,landing=false}:{publicPage?:boolean;landing?:boolean}){
 if(landing)return <footer className="landing-footer"><div className="landing-footer-inner"><div className="landing-footer-brand"><Brand compact/><p>Monitoramento de disponibilidade e incidentes dos seus projetos.</p></div><div><h3>Hex</h3><a href="#/">Visão geral</a>{localInstance||ownerToken()?<><a href="#/monitores">Monitores</a><a href="#/incidentes">Incidentes</a></>:<><a href={installUrl}>Instalar a Hex</a><a href="#/monitores">Painel do proprietário</a></>}<a href="#/status">Página de status</a></div><div><h3>Projeto</h3><a href="https://github.com/Felixthenrique/hex" target="_blank" rel="noreferrer noopener">Código-fonte <ArrowUpRight size={13}/></a><span>{releaseLabel}</span></div></div><div className="landing-footer-bottom">© HEX {new Date().getFullYear()} <span>Todos os direitos reservados.</span></div></footer>;
 return <footer className={publicPage?'public-footer':'hex-footer'}><span>© HEX {new Date().getFullYear()} <span className="version-label">· {releaseLabel}</span></span><a href={publicPage?(localInstance||ownerToken()?'#/monitores':'#/'):'#/status'}>{publicPage?(localInstance||ownerToken()?'Voltar ao painel':'Voltar ao início'):'Página de status'} <ArrowUpRight size={13}/></a></footer>}
function Shell({route,children,onSignOut}:{route:Route;children:React.ReactNode;onSignOut:()=>void}){
 const [open,setOpen]=useState(false),[compact,setCompact]=useState(false);useEffect(()=>setOpen(false),[route.page,route.id]);
 useEffect(()=>{const update=()=>setCompact(previous=>previous?window.scrollY>22:window.scrollY>82);update();window.addEventListener('scroll',update,{passive:true});window.addEventListener('resize',update,{passive:true});return()=>{window.removeEventListener('scroll',update);window.removeEventListener('resize',update)}},[]);
 const active=route.page==='detail'||route.page==='edit'||route.page==='new'?'monitors':route.page;
 const ownerNav=localInstance||!!ownerToken();
 const nav=ownerNav?[{page:'overview',url:'#/',label:'Visão geral',Icon:LayoutDashboard},{page:'monitors',url:'#/monitores',label:'Monitores',Icon:Activity},{page:'incidents',url:'#/incidentes',label:'Incidentes',Icon:TriangleAlert},{page:'status',url:'#/status',label:'Página de status',Icon:Globe}]:[{page:'overview',url:'#/',label:'Visão geral',Icon:LayoutDashboard},{page:'status',url:'#/status',label:'Status ao vivo',Icon:Activity},{page:'install',url:installUrl,label:'Instalar a Hex',Icon:Code2},{page:'monitors',url:'#/monitores',label:'Painel privado',Icon:ShieldCheck}];
 return <div className={route.page==='overview'?'shell':'shell operational'}><header className={'hex-topbar'+(compact?' is-compact':'')+(open?' menu-open':'')} onKeyDown={e=>{if(e.key==='Escape')setOpen(false)}}>
   <div className="hex-topbar-inner"><Brand/><div className="hex-meta"><span className="hex-release" aria-label={releaseLabel}>{releaseLabel}</span>{ownerToken()&&<button type="button" className="owner-signout" onClick={onSignOut}>Sair</button>}</div>
   <button type="button" className="icon-btn hex-menu-toggle" aria-label={open?'Fechar menu':'Menu'} aria-expanded={open} aria-controls="hex-main-nav" onClick={()=>setOpen(v=>!v)}>{open?<X size={22}/>:<Menu size={22}/>}</button>
   <nav id="hex-main-nav" className={'hex-main-nav'+(open?' open':'')} aria-label="Navegação principal">{nav.map(({page,url,label,Icon})=><a key={page} href={url} className={active===page?'active':''} aria-current={active===page?'page':undefined} onClick={()=>setOpen(false)}><Icon size={17}/><span>{label}</span>{(page==='status'||page==='install')&&<ArrowUpRight size={13}/>}</a>)}</nav></div>
 </header><div className="content">{children}</div><Footer landing={route.page==='overview'}/></div>
}
function OwnerAccess({onGranted}:{onGranted:()=>void}){
 const [token,setToken]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function enter(e:FormEvent){e.preventDefault();setBusy(true);setError('');try{const value=token.trim();await api<Overview>('/overview',{},value);sessionStorage.setItem(ownerTokenKey,value);setToken('');onGranted();}catch(e){clearOwnerToken();setToken('');setError(e instanceof Error?e.message:'Não foi possível acessar o painel.');}finally{setBusy(false)}}
 return <div className="shell owner-shell operational"><header className="owner-header"><Brand/><div className="owner-header-links"><a href="#/" className="text-link">Visão geral</a><a href="#/status" className="text-link">Status ao vivo <ArrowUpRight size={13}/></a></div></header><main className="main owner-access owner-entry"><section className="owner-install-scene"><div><span className="watch-label">OPEN SOURCE · SELF-HOSTED</span><h1>Sua própria Hex</h1><p>Quer acompanhar seus projetos? Instale a Hex gratuitamente no seu computador. A sua instância tem seus próprios monitores e não precisa de conta ou token.</p><a href={installUrl} className="btn owner-install-button">Instalar a Hex <ArrowUpRight size={17}/></a><a href="#/status" className="owner-demo-link">Ver demonstração ao vivo <ArrowRight size={14}/></a></div><Cat state="UP" art/></section><section className="owner-entry-form"><span className="watch-label">ACESSO RESTRITO</span><PageTitle title="Painel do proprietário" subtitle="Este painel pertence ao responsável por esta instância online. Visitantes não precisam entrar aqui."/><form className="form" onSubmit={enter}><label>Token de acesso<input type="password" autoComplete="off" required minLength={1} maxLength={505} value={token} onChange={e=>setToken(e.target.value)} placeholder="Credencial do proprietário"/></label>{error&&<p className="error" role="alert">{error}</p>}<button type="submit" disabled={busy} className="btn">{busy?'Verificando…':'Acessar painel'}</button></form><p className="mini">A credencial fica apenas nesta aba e não aparece na URL.</p></section></main><Footer/></div>
}
function MonitorIconFor({name}:{name:string}){return name.toLowerCase()==='nimbo'?<Cloud size={19}/>:name.toLowerCase().includes('api')?<Code2 size={19}/>:name.toLowerCase().includes('portf')?<Globe size={19}/>:<MonitorIcon size={19}/>;}
function MonitorList({summaries}:{summaries:Summary[]}){
 const [filter,setFilter]=useState('all'),[term,setTerm]=useState('');
 const filtered=useMemo(()=>summaries.filter(x=>(filter==='all'||x.monitor.state===filter||(filter==='other'&&!['UP','SLOW','DOWN'].includes(x.monitor.state||'')))&& (x.monitor.name+' '+x.monitor.host).toLowerCase().includes(term.trim().toLowerCase())),[summaries,filter,term]);
 return <section className="monitor-directory watch-directory"><div className="watch-section-title"><div><span className="watch-label">SEUS PROJETOS</span><h2>Em monitoramento <em>{summaries.length}</em></h2></div><div className="watch-search"><Search size={17}/><input value={term} onChange={e=>setTerm(e.target.value)} placeholder="Buscar monitor" aria-label="Buscar monitor"/></div></div>
 <div className="watch-filters">{[['all','Todos'],['UP','Online'],['SLOW','Instáveis'],['DOWN','Offline'],['other','Outros']].map(([v,label])=><button key={v} className={filter===v?'selected':''} aria-pressed={filter===v} onClick={()=>setFilter(v)}>{label}<span>{v==='all'?summaries.length:summaries.filter(s=>v==='other'?!['UP','SLOW','DOWN'].includes(s.monitor.state||''):s.monitor.state===v).length}</span></button>)}</div>
 <div className="watch-cards">{filtered.map(({monitor:m,checks,uptime,measuredChecks})=><article className={'watch-card watch-card-'+color(m.state)} key={m.id}><a href={'#/monitores/'+m.id} className="watch-card-top"><div className="watch-service-icon"><MonitorIconFor name={m.name}/></div><div><h3>{m.name}</h3><span>{m.host}</span></div><ChevronRight size={20}/></a><div className="watch-card-state"><StateLabel state={m.state}/><span>{m.publicVisible?'Público':'Privado'} · HTTPS</span></div><div className="watch-card-numbers"><div><span>Disponibilidade · 24h</span><strong>{pct(uptime)}</strong></div><div><span>Última resposta</span><strong>{ms(m.latencyMs)}</strong></div></div><div className="watch-card-history"><Bars checks={checks}/><p><span>{samples(measuredChecks)} válidas</span><span>Última: {time(m.lastCheckedAt)}</span></p></div><div className="watch-card-foot"><span>Próxima: {m.enabled?time(m.nextCheckAt):'Pausado'}</span><a aria-label={'Ver '+m.name} href={'#/monitores/'+m.id}>Ver detalhes <ArrowRight size={15}/></a></div></article>)}
 {filter==='all'&&!term.trim()&&<a className="watch-add-card" href="#/novo"><Plus size={28}/><strong>Novo monitor</strong><span>Coloque mais um projeto sob os olhos da Hex.</span></a>}</div>{filtered.length===0&&<p className="empty-text">Nenhum monitor nessa seleção.</p>}</section>
}
function Guardian({state,subtitle}:{state:State|null;subtitle:string}){return <div className="watch"><Cat state={state}/><div><b>{state==='DOWN'?'Um serviço está offline.':state==='SLOW'?'A Hex está de olho.':state==='UP'?'Tudo em ordem.':'A Hex está verificando.'}</b><span>{subtitle}</span></div></div>}
function Chart({checks,large=false}:{checks:Check[];large?:boolean}){
 const data=checks.filter(c=>isNumber(c.latencyMs)&&timestamp(c.checkedAt));
 if(!data.length)return <div className={'chart-empty '+(large?'large':'')}><Activity size={24}/><span>As medições aparecerão após a primeira checagem.</span></div>;
 const W=large?1000:620,H=large?230:158,left=48,bottom=H-22,top=8,end=W-8;const times=data.map(c=>Date.parse(c.checkedAt));const t0=times[0],t1=times.at(-1)!;const maxM=Math.max(100,Math.ceil(Math.max(...data.map(c=>c.latencyMs!))/100)*100);
 const points=data.map((c,i)=>({x:t1===t0?left+(end-left)*0.5:left+(end-left)*(times[i]-t0)/(t1-t0),y:bottom-(bottom-top)*c.latencyMs!/maxM}));
 const path=points.map((v,i)=>(i?'L':'M')+v.x+','+v.y).join(' ');
 return <svg className={'chart '+(large?'large':'')} viewBox={'0 0 '+W+' '+H} role="img" aria-label="Histórico real de latência em milissegundos">{[0,1,2,3,4].map(i=>{const y=top+(bottom-top)*i/4;return <g key={i}><line x1={left} x2={end} y1={y} y2={y} stroke="#363634" strokeDasharray="2 4"/><text x="1" y={y+4}>{Math.round(maxM*(1-i/4))} ms</text></g>})}{data.length>1&&<path d={path} fill="none" stroke="var(--red)" strokeWidth="1.8" strokeLinejoin="round"/>}{points.map((v,i)=><circle key={i} cx={v.x} cy={v.y} r={data.length<5?3:1.5} fill="var(--red)"><title>{date(data[i].checkedAt)} · {data[i].latencyMs} ms</title></circle>)}<text x={left} y={H-3}>{time(data[0].checkedAt)}</text>{data.length>1&&<text x={end} y={H-3} textAnchor="end">{time(data.at(-1)!.checkedAt)}</text>}</svg>
}
function Events({events}:{events:(Incident|Omit<Incident,'id'|'monitorId'|'resolution'>)[]}){
 return events.length===0?<p className="empty-text">Nenhum incidente confirmado. São necessárias duas checagens anormais consecutivas.</p>:<div className="events">{events.map((e,i)=><div className="event" key={i}><i className={'dot '+(e.resolvedAt?'good':e.kind==='DOWN'?'bad':'warn')}/><div><strong>{e.monitorName} · {e.kind==='DOWN'?'Indisponibilidade':'Latência elevada'}</strong><small>{e.resolvedAt?(('resolution' in e&&e.resolution==='PAUSED')?'Monitor pausado':'Normalizado · '+date(e.resolvedAt)):'Incidente em aberto'}</small></div><time>{date(e.openedAt)}</time></div>)}</div>
}
function ActivityDetails({monitors}:{monitors:Summary[]}){
 const recent=monitors.flatMap(({monitor,checks})=>checks.filter(c=>timestamp(c.checkedAt)).map(c=>({...c,monitor}))).sort((a,b)=>Date.parse(b.checkedAt)-Date.parse(a.checkedAt)).slice(0,8);
 const scheduled=monitors.filter(s=>s.monitor.enabled&&timestamp(s.monitor.nextCheckAt)).sort((a,b)=>Date.parse(a.monitor.nextCheckAt!)-Date.parse(b.monitor.nextCheckAt!));
 return <div className="overview-detail-grid"><section><div className="section-line"><h2>Últimas checagens</h2><span className="mini">{recent.length} registros recentes</span></div>{recent.length?<div className="check-log">{recent.map((c,i)=><a className="check-log-row" href={'#/monitores/'+c.monitor.id} key={c.monitor.id+c.checkedAt+i}><span><strong>{c.monitor.name}</strong><small>{date(c.checkedAt)}{isNumber(c.httpStatus)?' · HTTP '+c.httpStatus:''}</small></span><StateLabel state={c.state}/><span className="latency">{ms(c.latencyMs)}</span></a>)}</div>:<p className="empty-text">Ainda não há checagens registradas.</p>}</section><section><div className="section-line"><h2>Agenda de verificação</h2><span className="mini">{scheduled.length} ativos com horário</span></div>{scheduled.length?<div className="check-log">{scheduled.map(({monitor:m})=><a className="check-log-row schedule-row" href={'#/monitores/'+m.id} key={m.id}><span><strong>{m.name}</strong><small>A cada {m.intervalSeconds/60} min · última {time(m.lastCheckedAt)}</small></span><span className="latency"><strong>{time(m.nextCheckAt)}</strong><small>{date(m.nextCheckAt)}</small></span><ChevronRight size={15}/></a>)}</div>:<p className="empty-text">Nenhuma checagem futura agendada.</p>}<div className="health-summary"><h3>Estado detalhado</h3>{(['UP','SLOW','DOWN','PENDING','BACKOFF','RESTRICTED','REDIRECT','BLOCKED','PAUSED'] as State[]).map(state=>({state,value:monitors.filter(m=>(m.monitor.state||'PENDING')===state).length})).filter(s=>s.value>0).map(({state,value})=><div key={state}><StateLabel state={state}/><strong>{value}</strong></div>)}{!monitors.length&&<p className="mini">Sem monitores cadastrados.</p>}</div></section></div>
}
function OverviewPage(){
 const isLocal=localRuntime;
 const github='https://github.com/Felixthenrique/hex#instalação-local';
 const {data,error}=useData<PublicStatus>('/status');
 const monitors=data?.monitors??[];
 const online=monitors.filter(m=>m.state==='UP').length;
 const confirmed=!!data&&!error&&monitors.length>0;
 const incidentCount=data?.incidents.filter(e=>!e.resolvedAt).length??0;
 const weighted=monitors.filter(m=>isNumber(m.uptime)&&m.measuredChecks>0);
 const samplesCount=weighted.reduce((n,m)=>n+m.measuredChecks,0);
 const uptime=samplesCount?weighted.reduce((n,m)=>n+m.uptime!*m.measuredChecks,0)/samplesCount:null;
 const [thought,setThought]=useState<'UP'|'SLOW'|'DOWN'|null>(null);
 useEffect(()=>{
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches||!('IntersectionObserver' in window))return;
  const items=Array.from(document.querySelectorAll<HTMLElement>('.hex-story [data-reveal]'));
  const observer=new IntersectionObserver(entries=>entries.forEach(({target,isIntersecting,intersectionRatio})=>{if(intersectionRatio>=.12)target.classList.add('revealed');else if(!isIntersecting)target.classList.remove('revealed')}),{threshold:[0,.12],rootMargin:'0px 0px 24px 0px'});
  for(const item of items){item.classList.add('reveal-ready');observer.observe(item)}
  const moving=Array.from(document.querySelectorAll<HTMLElement>('.hex-story .character-image,.hex-story .radar-sweep,.hex-story .showcase-mascot img,.hex-story .end-character img,.hex-story .story-marquee'));
  const motionObserver=new IntersectionObserver(entries=>entries.forEach(({target,isIntersecting})=>target.classList.toggle('motion-visible',isIntersecting)),{threshold:0});
  for(const item of moving){item.classList.add('motion-ready');motionObserver.observe(item)}
  return()=>{observer.disconnect();motionObserver.disconnect()};

 },[]);
 return <main className="hex-story">
  <section className="story-hero story-container">
   <div className="story-character" aria-label="Radar do mascote Hex com demonstração interativa">
    <div className="guardian-radar">
     <div className="radar-ring" aria-hidden="true"/><div className="radar-sweep" aria-hidden="true"/><div className="radar-crosshair" aria-hidden="true"/>
     <div className="character-image">
      <img src="/brand/cat-guardian.svg" className={'character-pose '+(!thought?'pose-visible':'')} alt="Hex, gatinho com asas, chifres e tridente vermelhos"/>
      {(['UP','SLOW','DOWN'] as State[]).map(state=><img key={state} src={'/brand/cat-'+pose(state)+'.svg'} alt="" aria-hidden="true" className={'character-pose '+(thought===state?'pose-visible':'')}/>)}
     </div>
     <span className="radar-marker radar-north" aria-hidden="true">+</span><span className="radar-marker radar-south" aria-hidden="true">+</span>
     <span className="radar-marker radar-east" aria-hidden="true">+</span><span className="radar-marker radar-west" aria-hidden="true">+</span>
    </div>
    <div className="radar-indicators" aria-label="Explorar o que a Hex monitora">
     <button type="button" className={'radar-indicator '+(thought==='UP'?'radar-active':'')} aria-pressed={thought==='UP'} onPointerEnter={()=>setThought('UP')} onPointerLeave={()=>setThought(null)} onClick={()=>setThought('UP')}><Globe size={17}/> Online</button>
     <button type="button" className={'radar-indicator '+(thought==='SLOW'?'radar-active':'')} aria-pressed={thought==='SLOW'} onPointerEnter={()=>setThought('SLOW')} onPointerLeave={()=>setThought(null)} onClick={()=>setThought('SLOW')}><Activity size={17}/> Latência</button>
     <button type="button" className={'radar-indicator '+(thought==='DOWN'?'radar-active':'')} aria-pressed={thought==='DOWN'} onPointerEnter={()=>setThought('DOWN')} onPointerLeave={()=>setThought(null)} onClick={()=>setThought('DOWN')}><TriangleAlert size={17}/> Incidentes</button>
    </div>
    <p className="radar-question" aria-live="polite">{thought==='UP'?'Meu site está no ar?':thought==='SLOW'?'A resposta está ficando lenta?':thought==='DOWN'?'Quando aconteceu a última falha?':'O que acontece com meus sites quando estou longe?'}</p>
   </div>
   <div className="story-intro">
    <h1>A <span>Hex</span> fica de olho nos seus sites.</h1>
    <p>Acompanhe a disponibilidade, o tempo de resposta e o histórico de falhas dos seus projetos. Sem precisar abrir cada site para saber se está tudo bem.</p>
    <div className="story-actions"><a href={isLocal?"#/monitores":github} className="story-primary">{isLocal?"Acessar monitores":"Instalar a Hex"} <ArrowRight size={17}/></a><a href="#conheca" className="story-secondary" onClick={e=>{e.preventDefault();document.getElementById('conheca')?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})}}>Conhecer a Hex <ChevronDown size={17}/></a></div>
   </div>
  </section>
  <section id="conheca" className="story-showcase story-container">
   <div className="section-intro" data-reveal><h2>Conheça a <span>Hex.</span></h2><p>Um lugar para acompanhar a saúde dos seus projetos. Veja o que está acontecendo agora, e também o que aconteceu enquanto você estava longe.</p></div>
   <div className="showcase-stage" data-reveal>
    <div className="showcase-preview">
     <div className="showcase-top"><span><img src="/brand/hex-wordmark.svg" alt="Hex"/> <span className="showcase-label">Status ao vivo</span></span><span className={'showcase-live '+(confirmed&&online===monitors.length?'good':'muted')}><i className="dot"/> {confirmed?'Dados reais':'Aguardando dados'}</span></div>
     <div className="showcase-heading"><strong>{confirmed?(online===monitors.length?'Tudo em ordem.':online+' de '+monitors.length+' online'):'Monitoramento dos serviços'}</strong><small>{data&&!error?'Atualizado às '+time(data.asOf):'Conectando à Hex'}</small></div>
     <div className="showcase-metrics"><div><span>Disponibilidade · 24h</span><strong>{pct(!error?uptime:null)}</strong></div><div><span>Serviços online</span><strong className={confirmed&&online===monitors.length?'good':''}>{confirmed?online:'—'}<small>{confirmed?' / '+monitors.length:''}</small></strong></div><div><span>Incidentes ativos</span><strong>{data&&!error?incidentCount:'—'}</strong></div></div>
     {error?<p className="empty-text">Não foi possível atualizar os dados agora.</p>:!data?<p className="empty-text">Carregando serviços…</p>:!monitors.length?<p className="empty-text">Nenhum serviço compartilhado.</p>:monitors.slice(0,3).map((m,i)=><div className="showcase-service" key={i}><div><MonitorIconFor name={m.name}/><strong>{m.name}</strong><StateLabel state={m.state}/></div><Bars checks={m.checks}/><div className="showcase-caption"><small>Histórico das últimas checagens</small><small>{pct(m.uptime)}</small></div></div>)}
     <a className="showcase-link" href="#/status">Abrir página de status <ArrowUpRight size={14}/></a>
    </div>
    <div className="showcase-mascot"><Cat state={confirmed&&online===monitors.length?'UP':'SLOW'} art/><span>{confirmed&&online===monitors.length?'Tudo sob controle!':'De olho nos serviços.'}</span></div>
   </div>
  </section>
  <div className="story-paper-band"><div className="story-marquee" aria-hidden="true"><div>{Array.from({length:8},(_,i)=><span key={i}><img src="/brand/hex-wordmark-outline.svg" alt=""/><b>✦</b></span>)}</div></div>
  <section className="story-process story-container">
   <div className="section-intro" data-reveal><h2>Enquanto você cria,<br/><span>a Hex monitora.</span></h2><p>Uma rotina de verificação que continua mesmo quando você não está conferindo o painel.</p><a href={isLocal?"#/novo":github} className="feature-link">{isLocal?"Adicionar um monitor":"Código e instalação"} <ArrowRight size={15}/></a></div>
   <div className="process-steps" data-reveal>
    <article><span className="process-number">01</span><div className="process-pose"><img src="/brand/cat-guardian.svg" alt="" aria-hidden="true"/></div><div><h3>Configure o monitor</h3><p>Adicione um endereço HTTPS autorizado e escolha a frequência das verificações.</p></div></article>
    <article><span className="process-number">02</span><div className="process-pose"><Cat state="SLOW" art/></div><div><h3>A Hex checa</h3><p>Ela consulta a resposta do serviço e registra os resultados de cada checagem.</p></div></article>
    <article><span className="process-number">03</span><div className="process-pose"><Cat state="UP" art/></div><div><h3>Entenda cada mudança</h3><p>Veja períodos de instabilidade, indisponibilidade e recuperação no histórico.</p></div></article>
   </div>
  </section>
  </div>
  <section className="story-features story-container">
   <article className="feature-row" data-reveal>
    <div className="feature-description"><h3>Seu site caiu?<br/><span>Entenda quando e por quanto tempo.</span></h3><p>Não dependa da memória para entender uma falha. A Hex confirma incidentes após duas checagens anormais consecutivas e registra o momento em que o serviço volta ao normal.</p></div>
    <div className="feature-incident"><Cat state="DOWN" art/><div className="incident-diagram" aria-label="Exemplo ilustrativo do fluxo de incidentes"><div className="diagram-label">COMO UM INCIDENTE É CONFIRMADO</div><div><i className="signal good"/><span>Serviço normal</span><small>Online</small></div><div><i className="signal warn"/><span>Primeira falha</span><small>Verificando</small></div><div><i className="signal bad"/><span>Segunda falha seguida</span><small>Incidente aberto</small></div><div><i className="signal good"/><span>Resposta normal</span><small>Recuperado</small></div></div></div>
   </article>
   <article className="feature-row feature-reverse" data-reveal>
    <div className="feature-description"><h3>Disponibilidade.<br/><span>Um histórico de verdade.</span></h3><p>Veja a disponibilidade dos serviços durante o dia e o estado de cada checagem. Os intervalos sem informação não são tratados como sucesso.</p></div>
    <div className="feature-history"><div className="history-top"><Activity size={20}/><span>Últimas 24 horas</span><span className="history-evidence">Amostras reais</span></div>{data&&!error&&monitors.length?monitors.slice(0,3).map((m,i)=><div className="history-row" key={i}><div><strong>{m.name}</strong><strong className={m.state==='UP'?'good':color(m.state)}>{pct(m.uptime)}</strong></div><Bars checks={m.checks}/><small>{validSamples(m.measuredChecks)}</small></div>):<p className="empty-text">{error?'Dados indisponíveis agora.':'Aguardando checagens.'}</p>}<a className="showcase-link" href="#/monitores">Ver histórico completo <ArrowUpRight size={14}/></a></div>
   </article>
   <article className="feature-row" data-reveal>
    <div className="feature-description"><h3>Transparência.<br/><span>Sem expor seus dados.</span></h3><p>Compartilhe a página de status dos serviços que você escolher. Os endereços monitorados e as informações privadas ficam protegidos no painel.</p><a className="feature-link" href="#/status">Ver página de status <ArrowUpRight size={15}/></a></div>
    <div className="feature-share"><div className="share-route"><Globe size={27}/><strong>Público</strong><small>Estado dos serviços</small></div><span className="share-divider"/><Cat state="UP" art/><span className="share-divider"/><div className="share-route private"><ShieldCheck size={28}/><strong>Privado</strong><small>Detalhes do painel</small></div></div>
   </article>
  </section>
  <section className="story-end story-container" data-reveal>
   <div><h2>Seu próximo projeto.<br/><span>Sob os olhos da Hex.</span></h2><p>Comece cadastrando um domínio autorizado. A Hex acompanha as verificações enquanto você dedica seu tempo ao que constrói.</p><div className="end-actions"><a href={isLocal?"#/novo":github} className="story-primary">{isLocal?"Novo monitor":"Instalar a Hex"} {isLocal?<Plus size={17}/>:<ArrowUpRight size={17}/>}</a><a href={isLocal?"#/monitores":"#/status"} className="story-secondary">{isLocal?"Meus monitores":"Ver status ao vivo"} <ArrowRight size={17}/></a></div></div>
   <div className="end-character"><img src="/brand/cat-offline.svg" alt="A Hex de quatro patas, com as asas abertas"/><span>Seus sites estão em boas patas.</span></div>
  </section>
 </main>
}
function MonitorsPage(){
 const {data,error,refresh}=useData<Overview>('/overview');if(!data)return <main className="main"><Loading error={error}/></main>;
 const active=data.incidents.filter(x=>!x.resolvedAt);const aggregate:State=data.down?'DOWN':data.slow?'SLOW':data.unknown||!data.total?'PENDING':'UP';
 const measured=data.monitors.reduce((sum,m)=>sum+(isNumber(m.measuredChecks)?m.measuredChecks:0),0);
 const totals=data.monitors.every(m=>isNumber(m.totalChecks))?data.monitors.reduce((sum,m)=>sum+m.totalChecks!,0):null;
 const totalChecks=isNumber(data.totalChecks)?data.totalChecks:totals;
 const next=data.monitors.filter(m=>m.monitor.enabled&&timestamp(m.monitor.nextCheckAt)).map(m=>m.monitor.nextCheckAt!).sort()[0];
 // Group real successful samples into minute buckets instead of joining unrelated services as one raw series.
 const buckets=new Map<number,{sum:number,count:number}>();
 for(const c of data.monitors.flatMap(m=>m.checks))if(isNumber(c.latencyMs)&&timestamp(c.checkedAt)&&(c.state==='UP'||c.state==='SLOW')){
   const key=Math.floor(Date.parse(c.checkedAt)/60000)*60000;const b=buckets.get(key)||{sum:0,count:0};b.sum+=c.latencyMs;b.count++;buckets.set(key,b);
 }
 const checks:Check[]=[...buckets.entries()].sort(([a],[b])=>a-b).map(([k,b])=>({checkedAt:new Date(k).toISOString(),state:'UP',latencyMs:Math.round(b.sum/b.count)}));
 return <main className="main monitors-page watch-page"><header className="watch-heading"><div><span className="watch-label">PAINEL DE MONITORAMENTO</span><h1>Meus monitores</h1><p>Todos os seus projetos, em boas patas.</p></div><div className="actions"><button className="icon-btn ops-refresh" aria-label="Atualizar monitores" onClick={refresh}><RefreshCw size={18}/></button><a href="#/novo" className="btn"><Plus size={17}/> Novo monitor</a></div></header>
 {error&&<p className="error" role="status">{error} · Últimos dados preservados. <button onClick={refresh}>Tentar novamente</button></p>}
 <div className="watch-overview"><section className="watch-scene"><div className="watch-scene-art"><Cat state={aggregate} art/></div><div className="watch-scene-copy"><span className="watch-scene-kicker"><i className="dot"/>{data.total} {data.total===1?'serviço':'serviços'} cadastrados</span><h2>{aggregate==='UP'?'Tudo em ordem!':aggregate==='DOWN'?'Algo caiu.':aggregate==='SLOW'?'De olho na lentidão.':'A Hex está verificando.'}</h2><p>{active.length?active.length+' incidente(s) confirmado(s)':data.down||data.slow?'Verificando alterações de estado':'Nenhum incidente em aberto'} · atualizado às {time(data.asOf)}</p><div className="watch-state-row"><span>{count(data.online)} <small>online</small></span><span>{count(data.slow)} <small>instáveis</small></span><span>{count(data.down)} <small>offline</small></span>{data.unknown>0&&<span>{count(data.unknown)} <small>outros</small></span>}</div></div></section><section className="watch-overview-metrics"><div><span>Disponibilidade · 24h</span><strong>{pct(data.uptime)}</strong><small>{validSamples(measured)}</small></div><div><span>Latência média · 24h</span><strong>{ms(data.averageLatency)}</strong><small>Respostas bem-sucedidas</small></div><div className="watch-next"><Activity size={17}/><span>Próxima checagem <b>{time(next)}</b></span><small>{totalChecks!==null?totalChecks+' checagens':measured+' amostras'} · 24h</small></div></section></div>
 <MonitorList summaries={data.monitors}/>
 <section className="watch-analysis"><div className="watch-section-title"><div><span className="watch-label">HISTÓRICO REAL</span><h2>Acompanhe as mudanças</h2></div><a href="#/status" className="text-link">Página de status <ArrowUpRight size={15}/></a></div><div className="watch-analysis-grid"><section className="watch-panel"><div className="panel-title"><h2>Latência média por minuto</h2><span>{isNumber(data.averageLatency)?'Média 24h: '+ms(data.averageLatency):'Sem medições'}</span></div><Chart checks={checks}/></section><section className="watch-panel watch-incidents-preview"><div className="panel-title"><h2>Incidentes recentes</h2><a href="#/incidentes">Ver todos <ArrowUpRight size={13}/></a></div>{data.incidents.length?<Events events={data.incidents.slice(0,4)}/>:<div className="watch-calm"><Cat state="PAUSED" art/><div><strong>Nenhuma ocorrência.</strong><p>As falhas confirmadas aparecerão aqui.</p></div></div>}</section></div><ActivityDetails monitors={data.monitors}/></section></main>
}
function DetailPage({id}:{id:string}){const{data,error,refresh}=useData<Detail>('/monitors/'+id);const[busy,setBusy]=useState(false),[problem,setProblem]=useState('');if(!data)return <main className="main"><Loading error={error}/></main>;const{summary,history,incidents,verification}=data;const m=summary.monitor;
 const verify=async()=>{setBusy(true);setProblem('');try{await api<LocalVerification>('/monitors/'+m.id+'/verify',{method:'POST'});}catch(e){setProblem(e instanceof Error?e.message:'Não foi possível verificar.');}finally{setBusy(false);refresh();}};
 const toggle=async()=>{setBusy(true);setProblem('');try{await api('/monitors/'+m.id,{method:'PATCH',body:JSON.stringify({name:m.name,intervalSeconds:m.intervalSeconds,slowMs:m.slowMs,enabled:!m.enabled,publicVisible:m.publicVisible})});refresh();}catch(e){setProblem(String(e));}finally{setBusy(false);}};
 return <main className="main monitor-detail watch-page"><a className="back" href="#/monitores"><ArrowLeft size={16}/> Monitores</a><PageTitle title={m.name} subtitle={m.url} action={<div className="actions"><button className="btn subtle" disabled={busy} onClick={toggle}>{m.enabled?<Pause size={16}/>:<Play size={16}/>} {m.enabled?'Pausar':'Retomar'}</button><a className="btn" href={'#/monitores/'+m.id+'/editar'}><Settings2 size={16}/> Editar</a></div>}/>
 {(error||problem)&&<p role="alert" className="error">{error||problem}</p>}
 {verification&&<section className="verification-panel"><div><ShieldCheck size={24}/><h2>{verification.verified?'Controle do destino verificado':'Verifique o controle do serviço'}</h2></div>{verification.verified?<p>As checagens estão autorizadas enquanto o endereço e o conjunto DNS permanecerem iguais. Mudanças exigem uma nova verificação.</p>:<><p>Por segurança, a Hex não monitora endpoints privados até que você prove o controle do serviço. Publique este código exato em um arquivo de texto neste endereço HTTPS, sem redirecionamento:</p><label>Endereço do arquivo<input readOnly value={verification.verificationUrl} onFocus={e=>e.currentTarget.select()}/></label><label>Conteúdo do arquivo<input readOnly value={verification.challenge||''} onFocus={e=>e.currentTarget.select()}/></label><small>O certificado HTTPS precisa ser válido. Código válido até {date(verification.expiresAt)}. Se expirar ou o DNS mudar, a Hex gera um novo código.</small><button className="btn" disabled={busy} onClick={verify}><ShieldCheck size={16}/> {busy?'Verificando…':'Verificar controle'}</button></>}</section>}
 <div className="incident-banner"><div><strong><StateLabel state={m.state}/></strong><p>{m.lastCheckedAt?'Última checagem '+date(m.lastCheckedAt):'Aguardando a primeira verificação'} · {isNumber(m.httpStatus)?'HTTP '+m.httpStatus:'HTTPS'}</p></div><Guardian state={m.state} subtitle={'Intervalo: '+m.intervalSeconds+' s'}/></div>
 <Metrics items={[{label:'Resposta',value:ms(m.latencyMs),foot:'Limite '+m.slowMs+' ms',className:color(m.state)},{label:'Disponibilidade',value:pct(summary.uptime),foot:validSamples(summary.measuredChecks)+' · 24h'},{label:'Estado',value:labelState(m.state),className:color(m.state)},{label:'Próxima checagem',value:m.enabled?time(m.nextCheckAt):'Pausado',foot:m.enabled?'Agendada pelo worker':''}]}/>
 <div className="section-line"><h2>Tempo de resposta</h2><span className="mini">Até 240 últimas medições · 24h</span></div><Chart checks={history} large/>
 <div className="section-line"><h2>Histórico de checagens</h2><span className="mini">{history.length} registros recentes</span></div>
 {history.length===0?<p className="empty-text">Ainda não há checagens.</p>:<div className="table-wrap" tabIndex={0} aria-label="Histórico de checagens, rolagem horizontal"><table><thead><tr><th>Data / hora</th><th>Status</th><th>HTTP</th><th>Resposta</th><th>Resultado</th></tr></thead><tbody>{history.slice(-20).reverse().map((c,i)=><tr key={i}><td className="latency">{date(c.checkedAt)}</td><td><StateLabel state={c.state}/></td><td>{c.httpStatus??'—'}</td><td className="latency">{ms(c.latencyMs)}</td><td>{c.reason}</td></tr>)}</tbody></table></div>}
 <div className="section-line"><h2>Incidentes</h2></div><Events events={incidents}/></main>;
}
function MonitorForm({monitor}:{monitor?:Monitor}){
 const[name,setName]=useState(monitor?.name||''),[url,setUrl]=useState(monitor?.url||''),[interval,setIntervalSeconds]=useState(intervalOptions.includes(monitor?.intervalSeconds??0)?monitor!.intervalSeconds:300),[slow,setSlow]=useState(monitor?.slowMs||1000),[pub,setPub]=useState(monitor?.publicVisible||false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function submit(e:FormEvent){e.preventDefault();setError('');if(!monitor){try{const parsed=new URL(url);if(!url.startsWith('https://')||/[\s\\?#]/.test(url)||parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.hash||parsed.search||(!localRuntime&&(parsed.port||!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(parsed.hostname)||/^\d+(?:\.\d+){3}$/.test(parsed.hostname)||parsed.hostname.endsWith('.local'))))throw new Error()}catch{setError(localRuntime?'Informe uma URL HTTPS, sem credenciais, parâmetros ou fragmentos.':'Informe uma URL HTTPS de domínio autorizado, sem IP, credenciais, portas, parâmetros ou fragmentos.');return}}setBusy(true);try{const data=await api<Monitor>(monitor?'/monitors/'+monitor.id:'/monitors',{method:monitor?'PATCH':'POST',body:JSON.stringify({name,url,intervalSeconds:interval,slowMs:slow,enabled:monitor?.enabled??true,publicVisible:pub})});location.hash='#/monitores/'+data.id;}catch(e){setError(e instanceof Error?e.message:'Não foi possível salvar.');}finally{setBusy(false);}}
 return <main className="main monitor-form-page watch-page"><a className="back" href={monitor?'#/monitores/'+monitor.id:'#/monitores'}><ArrowLeft size={16}/> Voltar</a><PageTitle title={monitor?'Editar monitor':'Novo monitor'} subtitle="A Hex verifica a resposta HTTPS do endereço no intervalo escolhido."/><div className="monitor-form-layout"><form className="form" onSubmit={submit}><label>Nome<input value={name} required maxLength={80} placeholder="Ex.: Meu portfólio" onChange={e=>setName(e.target.value)}/></label><label>URL HTTPS<input value={url} type="url" required maxLength={500} placeholder="https://meusite.dev/" disabled={!!monitor} onChange={e=>setUrl(e.target.value)}/><small>{localRuntime?'Cadastre qualquer URL HTTPS pública válida. Destinos IPv4 privados exigem prova de controle antes das checagens. Sem credenciais, parâmetros ou fragmentos.':'Somente domínios HTTPS previamente autorizados na configuração do proprietário. A API valida a lista. Sem IP, credenciais, portas ou parâmetros.'}</small></label><div className="form-row"><label>Intervalo da checagem<select value={interval} onChange={e=>setIntervalSeconds(Number(e.target.value))}><option value={300}>5 minutos</option><option value={600}>10 minutos</option><option value={900}>15 minutos</option><option value={1800}>30 minutos</option><option value={3600}>1 hora</option></select></label><label>Limite de latência (ms)<input type="number" required min={100} max={10000} value={slow} onChange={e=>setSlow(Number(e.target.value))}/></label></div>
 <label className="check-line"><input type="checkbox" checked={pub} onChange={e=>setPub(e.target.checked)}/><span>Exibir na página de status<small>Somente nome, disponibilidade, estado e histórico. A URL não é publicada.</small></span></label>{error&&<p className="error" role="alert">{error}</p>}<div className="actions"><button className="btn" disabled={busy}>{busy?'Salvando…':monitor?'Salvar alterações':'Criar monitor'}</button><a className="text-link" href={monitor?'#/monitores/'+monitor.id:'#/monitores'}>Cancelar</a></div></form><aside className="form-guide hex-form-scene"><img className="form-guide-cat" src="/brand/cat-guardian.svg" alt=""/><h2>Em boas patas.</h2><p>Ao salvar, a Hex agenda as verificações do serviço. Você poderá acompanhar disponibilidade, latência e incidentes no painel.</p><div><ShieldCheck size={18}/> {localRuntime?'Rede privada exige verificação.':'Apenas domínios autorizados.'}</div><div><Globe size={18}/> Compartilhamento opcional.</div></aside></div></main>
}
function EditPage({id}:{id:string}){const{data,error}=useData<Detail>('/monitors/'+id,false);return data?<MonitorForm monitor={data.summary.monitor}/>:<main className="main"><Loading error={error}/></main>}
function IncidentsPage(){
 const{data,error,refresh}=useData<Incident[]>('/incidents');const[filter,setFilter]=useState<'all'|'active'|'closed'>('all');
 const active=data?.filter(e=>!e.resolvedAt).length??0,resolved=data?.filter(e=>!!e.resolvedAt).length??0;
 const filtered=data?.filter(e=>filter==='all'||(filter==='active'?!e.resolvedAt:!!e.resolvedAt))??[];
 return <main className="main incidents-page watch-page"><header className="watch-heading"><div><span className="watch-label">HISTÓRICO DE FALHAS</span><h1>Incidentes</h1><p>O que aconteceu, quando começou e quando voltou ao normal.</p></div><button className="icon-btn ops-refresh" onClick={refresh} aria-label="Atualizar incidentes"><RefreshCw size={18}/></button></header>
 {!data?<Loading error={error}/>:<>{error&&<p role="status" className="error">{error} · Últimos dados preservados.</p>}
 <div className="incident-scene"><div className="incident-scene-art"><Cat state={active?'DOWN':'PAUSED'} art/></div><div className="incident-scene-copy"><span className="watch-label">{active?'ATENÇÃO NECESSÁRIA':'TUDO TRANQUILO'}</span><h2>{active?'A Hex detectou uma falha.':'Por aqui, tudo em paz.'}</h2><p>As ocorrências são confirmadas depois de duas checagens anormais consecutivas.</p><div className="incident-scene-counts"><div><strong>{count(active)}</strong><span>Em aberto</span></div><div><strong>{count(resolved)}</strong><span>Encerrados</span></div><div><strong>{count(data.length)}</strong><span>Total registrado</span></div></div></div></div>
 <section className="incident-history"><div className="watch-section-title"><div><span className="watch-label">LINHA DO TEMPO</span><h2>Histórico de ocorrências</h2></div><div className="watch-filters">{([['all','Todos'],['active','Em aberto'],['closed','Encerrados']] as const).map(([value,label])=><button key={value} aria-pressed={filter===value} className={filter===value?'selected':''} onClick={()=>setFilter(value)}>{label}</button>)}</div></div>
 {filtered.length?<div className="incident-timeline">{filtered.map(e=><article key={e.id}><div className={'timeline-marker '+(e.resolvedAt?'good':'bad')}><TriangleAlert size={20}/></div><div><span className="watch-label">{date(e.openedAt)}</span><h3>{e.monitorName} · {e.kind==='DOWN'?'Indisponibilidade':'Latência elevada'}</h3><p>{e.resolvedAt?e.resolution==='PAUSED'?'Monitor pausado':'Normalizado · '+date(e.resolvedAt):'Incidente ainda em aberto'}</p></div><span className={e.resolvedAt?'good':'bad'}>{e.resolvedAt?'Encerrado':'Em aberto'}</span></article>)}</div>:<div className="incident-empty"><ShieldCheck size={28}/><h3>{data.length===0?'Nenhuma ocorrência registrada.':'Nada nessa seleção.'}</h3><p>{data.length===0?'Quando houver uma falha confirmada, você verá aqui o histórico e a recuperação.':'Altere o filtro para consultar os outros incidentes.'}</p><a href="#/monitores" className="text-link">Voltar aos monitores <ArrowRight size={15}/></a></div>}</section></>}
 </main>
}
function PublicStatusPage(){
 const {data,error,refresh}=useData<PublicStatus>('/status');const monitors=data?.monitors??[];
 const state:State=!monitors.length?'PENDING':monitors.some(m=>m.state==='DOWN')?'DOWN':monitors.some(m=>m.state==='SLOW')?'SLOW':monitors.every(m=>m.state==='UP')?'UP':'PENDING';
 const online=monitors.filter(m=>m.state==='UP').length,measured=monitors.reduce((sum,m)=>sum+(isNumber(m.measuredChecks)?m.measuredChecks:0),0);
 const reported=monitors.filter(m=>isNumber(m.uptime)&&isNumber(m.measuredChecks)&&m.measuredChecks>0);
 const weightedSamples=reported.reduce((sum,m)=>sum+m.measuredChecks,0);
 const availability=weightedSamples?reported.reduce((sum,m)=>sum+m.uptime!*m.measuredChecks,0)/weightedSamples:null;
 const latest=monitors.map(m=>m.lastCheckedAt).filter((v):v is string=>timestamp(v)).sort().at(-1);
 const headline=state==='UP'?'Tudo funcionando':state==='DOWN'?'Há serviços offline':state==='SLOW'?'Serviços instáveis':'Aguardando verificações';
 return <div className="public status-wallboard"><header className="publichead"><Brand/><span className="public-live"><i className={'dot '+color(state)}/> Página de status</span><button className="icon-btn" onClick={refresh} aria-label="Atualizar status"><RefreshCw size={19}/></button></header><main>
 <section className={'status-hero wallboard-scene '+(state==='UP'?'healthy':'')} aria-label="Status geral dos serviços"><div className="status-hero-copy"><span className={'status-kicker '+color(state)}><i className="dot"/>{state==='UP'?'TODOS OS SERVIÇOS OPERACIONAIS':state==='DOWN'?'INDISPONIBILIDADE DETECTADA':state==='SLOW'?'LATÊNCIA ELEVADA':'AGUARDANDO CONFIRMAÇÃO'}</span><h1>{headline}</h1><p>{state==='UP'?'A Hex está de olho. Seus serviços compartilhados estão respondendo normalmente.':state==='DOWN'?'Um ou mais serviços compartilhados não estão respondendo normalmente.':state==='SLOW'?'Há respostas que ultrapassam o limite de latência definido.':'A Hex está esperando as próximas medições para confirmar a saúde dos serviços.'}</p><div className="hero-timestamp">{data?'Atualizado às '+time(data.asOf):'Buscando o estado dos serviços…'}</div></div><div className="status-guardian"><Cat state={state} art/></div></section>
 {error&&<p className="error" role="status">{error}{data?' · Últimos dados preservados.':''}</p>}
 {!data?<p className="empty-text" role="status">{error?'Não foi possível carregar o status.':'Carregando os monitores…'}</p>:<><div className="status-facts wallboard-metrics" aria-label="Resumo das últimas 24 horas"><div><span>Serviços online</span><strong className={online===monitors.length&&monitors.length?'good':''}>{count(online)}<small> / {count(monitors.length)}</small></strong></div><div><span>Disponibilidade ponderada · 24h</span><strong>{pct(availability)}</strong><small>{samples(weightedSamples)} com percentual</small></div><div><span>Amostras válidas · 24h</span><strong>{measured}</strong><small>Estados confirmados</small></div><div><span>Última checagem</span><strong>{time(latest)}</strong><small>{date(latest)}</small></div></div>
 <section className="status-services"><div className="status-section-title"><div><span className="eyebrow">ACOMPANHAMENTO</span><h2>Seus serviços</h2></div><span className="mini">Últimas 24 horas · histórico de checagens</span></div>{!monitors.length?<p className="empty-text">Nenhum monitor compartilhado.</p>:<div className="wallboard-services">{monitors.map((m,i)=><section className="service status-service" key={i}><div className="status-service-top"><div><h3>{m.name}</h3><small>Última checagem: {date(m.lastCheckedAt)}</small></div><div className="status-service-right"><StateLabel state={m.state}/><strong>{pct(m.uptime)}</strong></div></div><Bars checks={m.checks}/><div className="service-caption"><span>{m.checks.length} {m.checks.length===1?'checagem exibida':'checagens exibidas'} · até 42 · 24h</span><span>{validSamples(m.measuredChecks)}</span></div></section>)}</div>}</section>
 <section className="status-incidents"><div className="status-section-title"><div><span className="eyebrow">HISTÓRICO</span><h2>Incidentes</h2></div><span className="mini">{data.incidents.filter(i=>!i.resolvedAt).length} em aberto</span></div><Events events={data.incidents}/></section></>}
 </main><Footer publicPage/></div>
}
function App(){const r=useRoute(),[accessRequired,setAccessRequired]=useState(false);useEffect(()=>{const required=()=>setAccessRequired(true);window.addEventListener('hex:unauthorized',required);return()=>window.removeEventListener('hex:unauthorized',required)},[]);if(r.page==='status')return <PublicStatusPage/>;if(r.page!=='overview'&&(accessRequired||(!localInstance&&!ownerToken())))return <OwnerAccess onGranted={()=>setAccessRequired(false)}/>;return <Shell route={r} onSignOut={()=>{clearOwnerToken();setAccessRequired(true)}}>{r.page==='overview'?<OverviewPage/>:r.page==='monitors'?<MonitorsPage/>:r.page==='detail'&&r.id?<DetailPage key={r.id} id={r.id}/>:r.page==='edit'&&r.id?<EditPage key={r.id} id={r.id}/>:r.page==='new'?<MonitorForm/>:<IncidentsPage/>}</Shell>}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App/></React.StrictMode>);
