import test from 'node:test'; import assert from 'node:assert/strict'; import { createServer } from 'node:http'; import { SnapshotStore, fixture } from './bridge-core.mjs';
const OWNER_COOKIE='test-owner-session-only'; const WRITER_TOKEN='test-machine-token-only';
function start() {
  const store=new SnapshotStore();
  const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store'); res.setHeader('X-Content-Type-Options','nosniff');
    const cookie=req.headers.cookie||''; const principal=cookie.includes(OWNER_COOKIE)?{id:'owner-fixture',role:'owner'}:null;
    if(req.method==='GET'&&req.url==='/api/prototype-snapshot/latest'){
      const result=await store.read(principal); res.writeHead(result.status,{'content-type':'application/json'}); res.end(JSON.stringify(result.body??{error:result.status===401?'unauthorized':'forbidden'})); return;
    }
    if(req.method==='POST'&&req.url==='/functions/v1/snapshot-ingest'){
      if(req.headers.authorization!==`Bearer ${WRITER_TOKEN}`){res.writeHead(401,{'content-type':'application/json'});res.end('{"error":"unauthorized"}');return;}
      let raw=''; for await(const chunk of req) raw+=chunk; let body; try{body=JSON.parse(raw)}catch{res.writeHead(400);res.end();return;}
      const result=await store.write({id:'machine-fixture',role:'writer'},body); res.writeHead(result.status,{'content-type':'application/json'});res.end(JSON.stringify(result));return;
    }
    res.writeHead(404);res.end();
  });
  return new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve({server,url:`http://127.0.0.1:${server.address().port}`,store})));
}
test('local HTTP path: protected owner GET, machine POST, denial boundaries and refresh re-read',async t=>{
  const {server,url,store}=await start(); t.after(()=>server.close());
  let r=await fetch(`${url}/api/prototype-snapshot/latest`); assert.equal(r.status,401);
  r=await fetch(`${url}/api/prototype-snapshot/latest`,{headers:{cookie:`session=${OWNER_COOKIE}`}}); assert.equal(r.status,200); assert.equal((await r.json()).error,'forbidden');
  const payload=fixture('http-s1','2026-12-18T15:00:00.000Z');
  r=await fetch(`${url}/functions/v1/snapshot-ingest`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)}); assert.equal(r.status,401);
  r=await fetch(`${url}/functions/v1/snapshot-ingest`,{method:'POST',headers:{authorization:`Bearer ${WRITER_TOKEN}`,'content-type':'application/json'},body:JSON.stringify(payload)}); assert.equal(r.status,201);
  r=await fetch(`${url}/api/prototype-snapshot/latest`,{headers:{cookie:`session=${OWNER_COOKIE}`}}); assert.equal(r.status,200); assert.equal((await r.json()).source_checked_at,payload.source_checked_at);
  assert.equal((await store.read({id:'machine-fixture',role:'writer'})).status,403);
  assert.equal((await store.write({id:'owner-fixture',role:'owner'},fixture('owner-write','2026-12-18T16:00:00.000Z'))).status,403);
  assert.equal((await store.read({id:'other-fixture',role:'owner'})).status,403);
});
