const test=require('node:test');const assert=require('node:assert/strict');const {reviewPublication,describeReview}=require('../dist/test/review.cjs');
const files=[{file:'index.html',label:'index.html',description:'New file'},{file:'style.css',label:'style.css',description:'New file'},{file:'.gitignore',label:'.gitignore',generated:true},{file:'.github/workflows/kiiideploy-pages.yml',label:'Pages workflow',generated:true}];
const plan={files,excluded:['.env','private.pem'],destination:'student/test-site',visibility:'public',branch:'main',existing:false,deploy:true,update:false,commitMessage:'Add project files'};
test('beginner confirms with one step and setup files are included automatically',async()=>{
 let calls=0;
 const result=await reviewPublication(plan,{confirm:async(title,detail,primary)=>{calls++;assert.equal(title,'Ready to publish and deploy?');assert.equal(primary,'Publish & deploy');assert(detail.includes('student/test-site (public repository)'));assert(detail.includes('2 project files'));assert(detail.includes('index.html'));assert(detail.includes('style.css'));assert(detail.includes('ignore rules'));assert(detail.includes('GitHub Pages deployment setup'));assert(detail.includes('2 local-only or sensitive files excluded'));assert(detail.includes('.env'));return 'approve';},pick:async()=>{throw Error('beginner must not see file picker');},edit:async()=>{throw Error('beginner must not see commit editor');}});
 assert.equal(calls,1);assert.equal(result.files.length,4);assert(!result.files.some(f=>f.file==='.env'));
});
test('optional advanced file review cannot remove required setup or inject an excluded file',async()=>{
 let n=0;
 const result=await reviewPublication(plan,{confirm:async()=>++n===1?'files':'approve',pick:async options=>{assert.equal(options.length,2);assert(options.every(x=>x.picked));return ['style.css','.env'];},edit:async()=>undefined});
 assert.deepEqual(result.files.map(x=>x.file),['style.css','.gitignore','.github/workflows/kiiideploy-pages.yml']);
});
test('optional commit edit and cancel retain clear approval boundary',async()=>{
 let n=0;const result=await reviewPublication(plan,{confirm:async()=>++n===1?'message':'approve',pick:async()=>undefined,edit:async()=> 'Publish lesson'});
 assert.equal(result.commitMessage,'Publish lesson');assert.equal(await reviewPublication(plan,{confirm:async()=> 'cancel',pick:async()=>undefined,edit:async()=>undefined}),undefined);
});
test('update confirmation explicitly names branch and visibility; handles no new changes',()=>{
 const r=describeReview({...plan,update:true,existing:true,visibility:'private'},[],'Update project');assert.equal(r.primary,'Update website');assert(r.detail.includes('private repository'));assert(r.detail.includes('No new files to commit'));assert(r.detail.includes('website may be public'));
});
