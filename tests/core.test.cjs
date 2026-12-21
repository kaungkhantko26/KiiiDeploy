const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs/promises');const os=require('node:os');const path=require('node:path');
const core=require('../dist/test/core.cjs');const wf=require('../dist/test/workflow.cjs');
async function fixture(files,run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'kiiideploy-test-'));try{for(const [name,body] of Object.entries(files)){const p=path.join(root,name);await fs.mkdir(path.dirname(p),{recursive:true});await fs.writeFile(p,body);}return await run(root);}finally{await fs.rm(root,{recursive:true,force:true})}}
test('detects supported frameworks and rejects backend',async()=>{
 const cases=[
 [{'index.html':'<h1>Hello</h1>'},'HTML / CSS / JS',true,'.'],
 [{'package.json':JSON.stringify({dependencies:{react:'1',vite:'1'},scripts:{build:'vite build'}})},'React',true,'dist'],
 [{'package.json':JSON.stringify({dependencies:{vue:'1',vite:'1'},scripts:{build:'vite build'}})},'Vue',true,'dist'],
 [{'package.json':JSON.stringify({dependencies:{'@angular/core':'1'},scripts:{build:'ng build'}}),'angular.json':JSON.stringify({projects:{myapp:{architect:{build:{builder:'@angular-devkit/build-angular:application',options:{outputPath:'dist/myapp'}}}}}})},'Angular',true,'dist/myapp/browser'],
 [{'package.json':JSON.stringify({dependencies:{next:'1'},scripts:{build:'next build'}}),'next.config.mjs':"export default { output: 'export' }"},'Next.js',true,'out'],
 [{'package.json':JSON.stringify({dependencies:{next:'1'},scripts:{build:'next build'}})},'Next.js',false,'out'],
 [{'package.json':JSON.stringify({dependencies:{astro:'1'},scripts:{build:'astro build'}})},'Astro',true,'dist'],
 [{'requirements.txt':'flask==3.0.0','app.py':'from flask import Flask'},'Flask',false,'.'],
 [{'requirements.txt':'fastapi','app.py':'x=1'},'FastAPI',false,'.'],
 [{'manage.py':'# django'},'Django',false,'.'],
 [{'index.php':'<?php ?>'},'PHP',false,'.'],
 [{'package.json':'{"dependencies":{"express":"1"}}'},'Node.js',false,'.'],
 ];
 for(const [files,framework,staticValue,output] of cases)await fixture(files,async root=>{const p=await core.detect(root);assert.equal(p.framework,framework);assert.equal(p.static,staticValue);assert.equal(p.output,output);});
});
test('secret scan detects tracked credentials, filenames and binary size; redacts contents',async()=>{
 assert(core.pathFinding('.env'));assert(core.pathFinding('src/secret.pem'));assert.equal(core.pathFinding('.env.example'),null);
 assert(core.contentFinding(Buffer.from('-----BEGIN PRIVATE KEY-----')));
 assert(core.contentFinding(Buffer.from('DATABASE_URL=postgres://user:password@localhost/db')));
 assert(core.contentFinding(Buffer.from('token=ghp_'+'a'.repeat(36))));
 assert.equal(core.contentFinding(Buffer.from('let message = "hello website"')),null);
 await fixture({'foo.txt':'password = "secretvalue123"','index.html':'hello','folder/မြန်မာ.txt':'works'},async root=>{
  assert(await core.inspectFile(root,'foo.txt'));assert.equal(await core.inspectFile(root,'index.html'),null);assert(await core.inspectFile(root,'../private'));
  assert((await core.walk(root,100)).includes('folder/မြန်မာ.txt'));
 });
});
test('validates remote and output paths; generates meaningful commit messages',()=>{
 assert.deepEqual(core.normalizeRemote('git@github.com:kaungkhantko26/Test.git'),{owner:'kaungkhantko26',repo:'Test'});
 assert.equal(core.normalizeRemote('https://github.com.evil.test/name/repo'),null);
 assert.equal(core.normalizeRemote('https://user:secret@github.com/name/repo'),null);
 assert(!core.validOutput('../../etc'));assert(!core.validOutput('dist;echo bad'));assert(core.validOutput('dist/site/browser'));
 assert.equal(core.suggestCommit([{code:'??',path:'index.html'}]),'Add project files');
});
test('Pages workflow safe static outputs, checks index, base path, least permissions',async()=>{
 await fixture({'index.html':'hi'},async root=>{const p=await core.detect(root);const y=wf.generateWorkflow({project:p,branch:'main',auto:true,build:'',output:'.',customConfirmed:false});
 assert(y.includes('git archive HEAD'));assert(y.includes('workflow_dispatch'));assert(y.includes('contents: read'));assert(y.includes('pages: write'));assert(y.includes('persist-credentials: false'));assert(!y.includes('npm run'));
 });
 await fixture({'package.json':'{"dependencies":{"vite":"1"},"scripts":{"build":"vite build"}}','package-lock.json':'{}'},async root=>{const p=await core.detect(root);let y=wf.generateWorkflow({project:p,branch:'main',auto:false,build:'build',output:'dist',customConfirmed:false});
 assert(y.includes('npm ci'));assert(y.includes('--base="${BASE_PATH%/}/"'));assert(!y.includes('  push:'));assert(y.includes('test -f "dist/index.html"'));
 assert.throws(()=>wf.generateWorkflow({project:p,branch:'main',auto:true,build:'build; curl evil',output:'dist',customConfirmed:false}));
 assert.throws(()=>wf.generateWorkflow({project:p,branch:'main',auto:true,build:'build',output:'../etc',customConfirmed:false}));
 });
});
