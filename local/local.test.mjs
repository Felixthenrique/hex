import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { openLocalDatabase } from './database.mjs';
import { startLocalRuntime, validateHosts } from './server.mjs';
const headers={'X-Hex-Client':'local','Content-Type':'application/json'};
test('local hosts accept only approved HTTPS domain names',()=>{
  assert.deepEqual(validateHosts(' Example.com, example.com,api.example.com '),['example.com','api.example.com']);
  for(const h of ['','127.0.0.1','localhost','host.local','https://example.com','example.com:443','example.com/path','example.com?test=1'])assert.throws(()=>validateHosts(h));
});
test('SQLite disk database starts empty, persists monitors and refuses foreign databases',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'hex-local-test-'));
  try{
    const file=join(dir,'hex.sqlite');let db=openLocalDatabase(file);
    assert.equal((await db.prepare('SELECT COUNT(*) n FROM monitors').first()).n,0);
    await db.prepare("INSERT INTO monitors(id,name,url,host,interval_seconds,slow_ms,created_at,next_check_at) VALUES (?,?,?,?,?,?,?,?)").bind('test-id','Test','https://example.com/','example.com',300,1000,1,0).run();
    db.close();db=openLocalDatabase(file);assert.equal((await db.prepare('SELECT COUNT(*) n FROM monitors').first()).n,1);db.close();
    const other=join(dir,'other.sqlite'),foreign=new DatabaseSync(other);foreign.exec('CREATE TABLE important (value text)');foreign.close();assert.throws(()=>openLocalDatabase(other));
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('native loopback server shares real monitor API and scheduler without Cloudflare, keeps public data private',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'hex-static-test-'));await writeFile(join(dir,'index.html'),'<html>Hex test</html>');
  const db=openLocalDatabase(':memory:');let probes=0;
  const runtime=await startLocalRuntime({db,hosts:['example.com'],port:0,assetRoot:dir,schedule:false,fetcher:async(url,opts)=>{assert.equal(url,'https://example.com/');assert.equal(opts.method,'HEAD');probes++;return new Response(null,{status:200});}});
  const get=async(path,options)=>fetch(runtime.url+path,options);
  try{
    assert.match(await(await get('/')).text(),/Hex test/);
    assert.equal((await(await get('/api/health')).json()).runtime,'node-sqlite');
    assert.equal((await get('/api/overview')).status,401);
    assert.equal((await(await get('/api/overview',{headers})).json()).total,0);
    const body={name:'Meu serviço',url:'https://example.com/',intervalSeconds:300,slowMs:1000,publicVisible:true};
    assert.equal((await get('/api/monitors',{method:'POST',headers:{...headers,Origin:'https://evil.example'},body:JSON.stringify(body)})).status,403);
    assert.equal((await get('/api/monitors',{method:'POST',headers,body:JSON.stringify({...body,url:'https://other.example/'})})).status,400);
    const created=await get('/api/monitors',{method:'POST',headers,body:JSON.stringify(body)});assert.equal(created.status,201);
    await runtime.tick();await runtime.tick();assert.equal(probes,1);
    const publicData=await(await get('/api/status')).json();assert.equal(publicData.monitors[0].state,'UP');assert.equal(publicData.monitors[0].measuredChecks,1);assert.ok(!('url' in publicData.monitors[0]));
    const rebinding=await new Promise((resolve,reject)=>{const req=request(runtime.url+'/api/overview',{headers:{...headers,Host:'evil.example'}},res=>{res.resume();resolve(res.statusCode);});req.on('error',reject);req.end();});assert.equal(rebinding,403);
  }finally{await runtime.close();db.close();await rm(dir,{recursive:true,force:true});}
});
