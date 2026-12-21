export type ReviewFile = {file:string;label:string;description?:string;generated?:boolean;picked?:boolean};
export type ReviewPlan = {
 files:ReviewFile[]; excluded:string[]; destination:string; visibility:'public'|'private';
 branch:string; existing:boolean; deploy:boolean; update:boolean; commitMessage:string;
};
export type ReviewChoice='approve'|'files'|'message'|'cancel';
export interface ReviewUI {
 confirm(title:string,detail:string,primary:string,hasProjectFiles:boolean,hasCommit:boolean):Promise<ReviewChoice>;
 pick(files:ReviewFile[]):Promise<readonly string[]|undefined>;
 edit(message:string):Promise<string|undefined>;
}
function label(file:string){return file.replace(/[\r\n\t\x00-\x1f]/g,' ');}
function fileList(files:string[],limit=9,more="more (choose Review files)"){if(!files.length)return '';const head=files.slice(0,limit).map(f=>'• '+label(f)).join('\n');return files.length>limit?head+'\n• '+(files.length-limit)+ ' '+more:head;}
function count(n:number,one:string,many:string){return n+' '+(n===1?one:many);}
export function describeReview(plan:ReviewPlan,chosen:ReviewFile[],message:string){
 const normal=chosen.filter(f=>!f.generated),support=chosen.filter(f=>f.generated);
 const primary=plan.update?'Update website':plan.deploy?'Publish & deploy':'Publish to GitHub';
 const detail=[
  'Destination: '+plan.destination+' ('+plan.visibility+' repository) · '+plan.branch,
  plan.existing?'Use the existing GitHub repository.':'Create a new GitHub repository.',
  '',
  chosen.length?count(normal.length,'project file','project files')+' ready to publish.':'No new files to commit; use the current committed project.',
  fileList(normal.map(f=>f.file)),
  support.length?'Setup handled automatically: '+support.map(f=>f.file==='.gitignore'?'ignore rules (keep local-only files out of GitHub)':f.file.endsWith('kiiideploy-pages.yml')?'GitHub Pages deployment setup':label(f.file)).join('; ')+'.':'',
  plan.excluded.length?count(plan.excluded.length,'local-only or sensitive file','local-only or sensitive files')+' excluded from publishing.':'',
  fileList(plan.excluded,4,"more kept local"),
  'Files ignored by Git stay on this computer.',
  chosen.length?'Commit message: '+label(message):'',
  '',
  plan.deploy?'The website may be public even if the repository is private. GitHub Actions will run the reviewed build.':'Existing Git history is included when pushing, and configured GitHub Actions may run.',
  'Nothing is sent until you confirm.'
 ].filter(x=>x!=='').join('\n');
 return {title:plan.update?'Ready to update your website?':plan.deploy?'Ready to publish and deploy?':'Ready to publish to GitHub?',detail,primary};
}
export async function reviewPublication(plan:ReviewPlan,ui:ReviewUI):Promise<{files:ReviewFile[];commitMessage:string}|undefined>{
 // All entries in this plan have already passed the scanner. Generated
 // setup files are mandatory for the chosen task and are never selectable.
 const normal=plan.files.filter(f=>!f.generated),required=plan.files.filter(f=>f.generated);
 let selected=[...normal],message=plan.commitMessage;
 for(;;){
  const chosen=[...selected,...required];
  const {title,detail,primary}=describeReview(plan,chosen,message);
  const answer=await ui.confirm(title,detail,primary,normal.length>0,chosen.length>0);
  if(answer==='cancel')return undefined;
  if(answer==='approve')return {files:chosen,commitMessage:message};
  if(answer==='files'){
   const current=new Set(selected.map(f=>f.file));
   const paths=await ui.pick(normal.map(f=>({...f,picked:current.has(f.file)})));
   if(paths!==undefined){const selectedPaths=new Set(paths);selected=normal.filter(f=>selectedPaths.has(f.file));}
  }else if(answer==='message'){
   const edited=await ui.edit(message);if(edited?.trim())message=edited.trim();
  }
 }
}
