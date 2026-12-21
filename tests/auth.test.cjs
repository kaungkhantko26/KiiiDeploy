const test=require('node:test');const assert=require('node:assert/strict');
const {GitHubSessionCache,PUBLISH_SCOPES,ORG_SCOPES}=require('../dist/test/auth.cjs');
const account={id:'1',label:'demo-user'};const other={id:'2',label:'other-user'};
function fixture(){
 let requests=[],stored,available=new Map(),seq=0;
 const key=scopes=>[...scopes].sort().join(' ');
 const put=(scopes,a=account,token='test-'+(++seq))=>{const s={id:'id-'+seq,scopes:[...scopes],accessToken:token,account:a};available.set(key(scopes),s);return s;};
 const get=async(scopes,mode,a)=>{requests.push({scopes:[...scopes],mode,account:a?.id});if(mode==='silent'){const s=available.get(key(scopes));return s&&(!a||a.id===s.account.id)?s:undefined;}return put(scopes,a??account);};
 const cache=()=>new GitHubSessionCache(get,async v=>{stored=v;},stored);
 return {requests,put,available,cache,preference:()=>stored};
}
test('connect authorizes repo + workflow once for publish, deploy and repeated update actions',async()=>{
 const f=fixture();const manager=f.cache();const first=await manager.access();for(let i=0;i<10;i++)assert.equal((await manager.access()).id,first.id);
 assert.equal(f.requests.filter(r=>r.mode==='connect').length,1);assert.deepEqual(f.requests.find(r=>r.mode==='connect').scopes,PUBLISH_SCOPES);
 assert(!JSON.stringify(f.preference()).includes(first.accessToken));
});
test('extension reload silently restores exact scope set and account without login',async()=>{
 const f=fixture();const first=await f.cache().access();f.requests.length=0;
 const reloaded=f.cache();assert.equal((await reloaded.access()).id,first.id);assert.equal(f.requests.length,1);assert.equal(f.requests[0].mode,'silent');assert.equal(f.requests[0].account,'1');
});
test('organization permission requested only once, then superset reused for personal and org operations',async()=>{
 const f=fixture();const manager=f.cache();await manager.access();const org=await manager.access(true);assert.deepEqual(org.scopes,ORG_SCOPES);
 for(let n=0;n<4;n++){assert.equal((await manager.access(false)).id,org.id);assert.equal((await manager.access(true)).id,org.id);}
 assert.equal(f.requests.filter(r=>r.mode==='connect').length,2);const reloaded=f.cache();f.requests.length=0;assert.equal((await reloaded.access()).id,org.id);assert(f.requests.every(r=>r.mode==='silent'));
});
test('provider event invalidates cached session and silent restore never opens consent',async()=>{
 const f=fixture();const manager=f.cache();await manager.access();manager.invalidate();f.requests.length=0;await manager.restore();assert(f.requests.every(r=>r.mode==='silent'));
 f.available.clear();manager.invalidate();assert.equal(await manager.restore(),undefined);assert(f.requests.every(r=>r.mode==='silent'));
});
test('confirmed revoked session forces one new login and then reuses replacement',async()=>{
 const f=fixture();const manager=f.cache();let first=await manager.access();manager.reject(first);f.requests.length=0;
 const second=await manager.access();assert.notEqual(first.accessToken,second.accessToken);assert.equal((await manager.access()).accessToken,second.accessToken);
 assert.equal(f.requests.filter(r=>r.mode==='reconnect').length,1);
});
test('does not silently change account; explicit switch and disconnect are separate',async()=>{
 const f=fixture();await f.cache().access();f.put(PUBLISH_SCOPES,other);
 const manager=f.cache();assert.equal(await manager.restore(),undefined);
 const switched=new GitHubSessionCache(async(scopes,mode,a)=>({id:'new',accessToken:'new-fixture',scopes,account:other}),async()=>{},f.preference());
 await assert.rejects(switched.access(),/different account/);
 assert.equal((await switched.access(false,true)).account.id,'2');
 await switched.disconnect();assert.equal(switched.account,undefined);
});
