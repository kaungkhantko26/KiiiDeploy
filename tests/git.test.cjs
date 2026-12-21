const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs/promises');const os=require('node:os');const path=require('node:path');
const {Git}=require('../dist/test/git.cjs');
async function fx(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'Kiii Deploy မြန်မာ '));const git=await Git.create(root);try{await run(root,git);}finally{await git.dispose();await fs.rm(root,{recursive:true,force:true})}}
test('initial review excludes sensitive files and commits only approved files',()=>fx(async(root,g)=>{
 await fs.writeFile(path.join(root,'index.html'),'<h1>Hello</h1>');await fs.writeFile(path.join(root,'.env'),'PASSWORD=secret-not-for-publish');await fs.writeFile(path.join(root,'မြန်မာ file.txt'),'hello');
 let snap=await g.snapshot(100);assert.equal(snap.repo,false);assert(snap.findings.some(f=>f.path==='.env'&&!f.tracked));assert(snap.changes.some(c=>c.path==='မြန်မာ file.txt'));
 await g.init('main');await g.addIgnore();await g.stage(['index.html','.gitignore','မြန်မာ file.txt']);
 const approved=new Set(['index.html','.gitignore','မြန်မာ file.txt']);assert.equal((await g.verifyStaged(approved)).length,3);
 const sha=await g.commit('Initial website',{name:'Fixture',email:'fixture@example.test'});await g.verifyCommit(sha,approved,100);
 const tracked=(await g.run(['ls-files','-z'])).toString().split('\0');assert(!tracked.includes('.env'));
 snap=await g.snapshot(100);assert(snap.repo);assert.equal(snap.branch,'main');assert.equal(snap.head,sha);
}));
test('rejects pre-existing staged files; history includes deleted keys',()=>fx(async(root,g)=>{
 await g.init('main');await fs.writeFile(path.join(root,'secret.txt'),'-----BEGIN PRIVATE KEY-----');
 await g.stage(['secret.txt']);await assert.rejects(g.snapshot(100),/staged changes/);
 await assert.rejects(g.verifyStaged(new Set(['secret.txt'])),/credentials/);
 await g.commit('Fixture only',{name:'Fixture',email:'fixture@example.test'});await fs.rm(path.join(root,'secret.txt'));await g.stage(['secret.txt']);await g.commit('Delete fixture key',{name:'Fixture',email:'fixture@example.test'});
 const s=await g.snapshot(100);assert(s.historyFindings.some(f=>f.path==='secret.txt'));assert.equal(s.findings.length,0);
}));
test('approved paths and remote configuration safety',()=>fx(async(root,g)=>{
 await g.init('main');await fs.writeFile(path.join(root,'a.txt'),'ok');await g.stage(['a.txt']);await assert.rejects(g.verifyStaged(new Set(['b.txt'])),/Unexpected staged/);
 await g.commit('Fixture',{name:'Fixture',email:'fixture@example.test'});
 await g.ensureOrigin('https://github.com/owner/repo.git');await g.ensureOrigin('https://github.com/other/repo.git');assert.equal(await g.text(['remote','get-url','origin']),'https://github.com/owner/repo.git');
 await g.text(['config','url.https://example.test/.insteadOf','https://github.com/']);await assert.rejects(g.noRewrite('https://github.com/owner/repo.git'),/rewriting/);
}));
test('honors Git ignore rules and pushes only the approved commit to an isolated local remote',()=>fx(async(root,g)=>{
 const remote=await fs.mkdtemp(path.join(os.tmpdir(),'kiiideploy-bare-'));
 try{
  const {execFileSync}=require('node:child_process');execFileSync('git',['init','--bare',remote],{stdio:'ignore'});
  await g.init('main');await g.addIgnore();await fs.writeFile(path.join(root,'.env'),'no');await fs.writeFile(path.join(root,'index.html'),'hello');
  assert.deepEqual(await g.ignored(['.env','index.html']),['.env']);
  await g.stage(['.gitignore','index.html']);const sha=await g.commit('Website',{name:'Fixture',email:'fixture@example.test'});
  await g.prepareRemote(remote,'main','fixture-token',sha);assert.equal(await g.push(remote,'main','fixture-token',sha),sha);
  const remoteHead=execFileSync('git',['--git-dir',remote,'rev-parse','refs/heads/main'],{encoding:'utf8'}).trim();assert.equal(remoteHead,sha);
 }finally{await fs.rm(remote,{recursive:true,force:true})}
}));
