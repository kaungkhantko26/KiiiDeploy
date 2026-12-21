import * as vscode from 'vscode';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { randomBytes } from 'node:crypto';
import { detect, Framework, Project, validOwner, validRepo, normalizeRemote, validOutput, suggestCommit, Finding, pathFinding } from './core';
import { Git, GitFailure, Snapshot } from './git';
import { GitHub, Repo, Account, Run, ApiFailure } from './github';
import { GitHubPagesProvider, WORKFLOW, MARKER } from './workflow';
import { GitHubSessionCache, Preference } from './auth';
import { reviewPublication } from './review';

type Mode='publish'|'deploy'|'publishDeploy'|'update';
type Form={owner:string;repo:string;description:string;visibility:'private'|'public';branch:string;connect:boolean;build:string;output:string;custom:boolean;auto:boolean};
type History={status:string;sha:string;at:string;url?:string};
type ViewState={type:'state';projectKey:string;project:string;framework:string;reason:string;trusted:boolean;account:Account|null;defaults:Partial<Form>;status:string;detail:string;technical:string;repoUrl:string;liveUrl:string;logsUrl:string;runInfo:string;history:History[];busy:boolean;retry:boolean};
type FileOption=vscode.QuickPickItem&{file:string;generated?:boolean};
const MODES:Mode[]=['publish','deploy','publishDeploy','update'];
const validAction=new Set(['ready','login','logout','switch','chooseProject','settings','orgs','publish','deploy','publishDeploy','update','openRepo','openSite','copyUrl','openLogs','retry','cancel']);
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const generatedLocal=/^(?:node_modules|dist|build|out|\.next|\.astro|\.venv|venv|__pycache__)(?:\/|$)/;
function str(value:unknown,max=300){return typeof value==='string'?value.trim().slice(0,max):'';}
function parseForm(value:unknown):Form{if(!value||typeof value!=='object')throw Error('Complete the repository form first.');const f=value as Record<string,unknown>;return {owner:str(f.owner,39),repo:str(f.repo,100),description:str(f.description,350),visibility:f.visibility==='public'?'public':'private',branch:str(f.branch,180),connect:f.connect===true,build:str(f.build,64),output:str(f.output,260)||'.',custom:f.custom===true,auto:f.auto===true};}
function isHttp(url:string){try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}}
function config(){return vscode.workspace.getConfiguration('kiiideploy');}
class KiiiDeploy implements vscode.WebviewViewProvider {
 private view?:vscode.WebviewView;
 private root?:vscode.WorkspaceFolder;
 private project?:Project;
 private readonly sessions:GitHubSessionCache<vscode.AuthenticationSession>;
 private account:Account|null=null;
 private currentRepo:Repo|null=null;
 private repoUrl='';private liveUrl='';private logsUrl='';
 private status='Not published';private detail='';private technical='';private runInfo='';
 private busy=false;private cancelled=false;private retry=false;private defaults:Partial<Form>={};
 private history:History[]=[];private lastMode?:Mode;private lastForm?:Form;
 private readonly provider=new GitHubPagesProvider();
 constructor(private readonly context:vscode.ExtensionContext){
  this.sessions=new GitHubSessionCache(async(scopes,mode,account)=>{
   const options=mode==='silent'?{silent:true,...(account?{account}:{})}:mode==='switch'?{forceNewSession:true}:mode==='reconnect'?{forceNewSession:true,...(account?{account}:{})}:{createIfNone:true,...(account?{account}:{})};
   return await vscode.authentication.getSession('github',scopes,options);
  },async preference=>{await this.context.globalState.update('kiiideploy.authPreference',preference);},this.context.globalState.get<Preference>('kiiideploy.authPreference'));
 }
 async resolveWebviewView(view:vscode.WebviewView){
  this.view=view;view.webview.options={enableScripts:true,localResourceRoots:[vscode.Uri.joinPath(this.context.extensionUri,'media')]};
  view.webview.html=this.html(view.webview);
  view.webview.onDidReceiveMessage((m:unknown)=>void this.message(m),undefined,this.context.subscriptions);
  view.onDidChangeVisibility(()=>{if(view.visible&&!this.busy)void this.refresh();},undefined,this.context.subscriptions);
  if(!this.root)await this.chooseRoot(false);
 }
 private html(web:vscode.Webview){const nonce=randomBytes(18).toString('base64');const script=web.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri,'media','main.js'));const css=web.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri,'media','main.css'));
 return `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${web.cspSource}; script-src 'nonce-${nonce}'; img-src https://avatars.githubusercontent.com;"><link rel="stylesheet" href="${css}"><title>KiiiDeploy</title></head><body>
<header><h1>KiiiDeploy</h1><small>From code to live website.</small></header>
<section aria-label="GitHub account"><h2>Account</h2><div class="row"><img id="avatar" alt="" hidden><span id="account">Not connected</span></div><small>Authorize publishing and deployments once.</small><div class="grid"><button id="login" data-action="login" class="primary">Connect GitHub</button><button id="switch" data-action="switch" hidden>Switch account</button><button id="logout" data-action="logout" hidden>Disconnect</button></div><button class="wide" data-action="orgs">Choose organization</button></section>
<section aria-label="Workspace"><h2>Project</h2><p class="project" id="project">Open a local project</p><p id="framework"></p><p class="muted" id="compatibility"></p><p id="trust" role="status"></p><button class="wide" id="projectSelect">Choose project</button></section>
<section aria-label="Repository"><h2>Repository</h2><label for="owner">GitHub owner</label><input id="owner" autocomplete="off" placeholder="Your GitHub username"><label for="repo">Repository name</label><input id="repo" autocomplete="off" placeholder="my-website"><label for="description">Description</label><textarea id="description" rows="2" placeholder="Optional"></textarea><label for="visibility">Visibility</label><select id="visibility"><option value="private">Private</option><option value="public">Public</option></select><label for="branch">Branch</label><input id="branch" value="main"><label><input type="checkbox" id="connect">Connect an existing repository</label></section>
<section aria-label="Deployment"><h2>Deployment</h2><label for="provider">Provider</label><select id="provider"><option>GitHub Pages</option></select>
<details><summary>Advanced settings</summary><label for="build">Build script (package.json name only)</label><input id="build" placeholder="build, or blank for static HTML"><label for="output">Static output folder</label><input id="output" placeholder="dist"><label><input type="checkbox" id="custom">I confirmed this can be built as a static website, including its base path</label><label><input type="checkbox" id="auto" checked>Deploy when this branch is pushed</label><p class="muted" id="autoHint">Deploy approved pushes. Never commits local work automatically.</p><button data-action="settings" class="wide">Extension settings</button></details>
<button id="publishDeploy" data-action="publishDeploy" class="primary wide">Publish &amp; Deploy</button><div class="grid"><button id="publish" data-action="publish">Publish to GitHub</button><button id="deploy" data-action="deploy">Deploy Website</button></div><button id="update" data-action="update" class="wide">Update Website</button></section>
<section aria-label="Deployment status"><h2>Status</h2><div aria-live="polite"><p class="status" id="status">Not published</p><p class="muted" id="detail"></p><p class="muted" id="runInfo"></p><p class="url" id="repoUrl"></p><p class="url" id="liveUrl"></p></div><div class="grid"><button id="openRepo" disabled>Open Repository</button><button id="openSite" disabled>Open Live Website</button><button id="copy" disabled>Copy Website URL</button><button id="logs" disabled>Workflow logs</button></div><button id="retry" data-action="retry" class="wide" hidden>Retry / review again</button><button id="cancel" data-action="cancel" class="wide" hidden>Stop monitoring</button><details id="technicalBox" hidden><summary>Technical details</summary><p id="technical"></p></details></section>
<section><h2>Deployment history</h2><p class="muted" id="historyLabel">No deployments yet</p><ul id="history"></ul><button data-action="settings" class="wide">Settings · About</button><p class="muted">Kaung Khant Ko · KiiiDev · MIT</p></section>
<script nonce="${nonce}" src="${script}"></script></body></html>`;
 }
 private async emit(){const data:ViewState={type:'state',projectKey:this.root?.uri.toString()??'',project:this.root?.name??'',framework:this.project?.framework??'',reason:this.project?.reason??'',trusted:vscode.workspace.isTrusted,account:this.account,defaults:this.defaults,status:this.status,detail:this.detail,technical:this.technical,repoUrl:this.repoUrl,liveUrl:this.liveUrl,logsUrl:this.logsUrl,runInfo:this.runInfo,history:this.history,busy:this.busy,retry:this.retry};await this.view?.webview.postMessage(data);}
 private async setStatus(status:string,detail=''){this.status=status;this.detail=detail;await this.emit();}
 private fail(e:unknown){if(e instanceof ApiFailure&&e.status===401){this.sessions.reject();this.account=null;}this.status='Failed';this.detail=e instanceof Error?e.message:'The operation failed. Retry after checking your workspace.';this.technical=e instanceof GitFailure?e.technical:e instanceof ApiFailure?'GitHub HTTP '+(e.status||'network error'):'See the project and repository settings; no force push or destructive recovery was performed.';this.retry=true;void this.emit();void vscode.window.showErrorMessage('KiiiDeploy: '+this.detail);}
 async chooseRoot(ask=true){
  if(this.busy)return;
  const folders=vscode.workspace.workspaceFolders?.filter(f=>f.uri.scheme==='file')??[];
  if(!folders.length){this.root=undefined;this.project=undefined;await this.refresh();return;}
  const chosen=(folders.length>1&&ask)?await vscode.window.showQuickPick(folders.map(f=>({label:f.name,description:f.uri.fsPath,folder:f})),{placeHolder:'Choose the project you want to publish'}):{folder:folders[0]};
  if(!chosen)return;
  this.root=chosen.folder;this.currentRepo=null;this.repoUrl='';this.liveUrl='';this.logsUrl='';this.status='Not published';this.detail='';this.retry=false;this.runInfo='';
  this.history=this.context.workspaceState.get<History[]>('kiiideploy.history:'+this.root.uri.toString(),[]);this.liveUrl=this.history.find(h=>h.status==='Successfully deployed'&&isHttp(h.url??''))?.url??'';await this.refresh();
 }
 async refresh(){
  if(this.busy)return;
  if(!this.root&&vscode.workspace.workspaceFolders?.length)return this.chooseRoot(false);
  if(!this.account&&this.context.globalState.get<boolean>('kiiideploy.connected',false)){
   const silent=await this.sessions.restore();
   if(silent){try{this.account=await new GitHub(silent.accessToken).account();}catch(e){if(e instanceof ApiFailure&&e.status===401)this.sessions.reject(silent);this.account=null;}}
  }
  if(this.root){
   this.project=await detect(this.root.uri.fsPath).catch(()=>undefined);
   let branch=config().get<string>('defaultBranch','main'),repo=this.root.name.replace(/[^A-Za-z0-9_.-]/g,'-').slice(0,100),owner=this.account?.login??'';
   const git=await Git.create(this.root.uri.fsPath);try {if(await git.isRepo()&&await git.sameRoot()){branch=await git.maybe(['symbolic-ref','--short','HEAD'])??branch;const r=normalizeRemote(await git.maybe(['remote','get-url','origin'])??'');if(r){owner=r.owner;repo=r.repo;this.repoUrl='https://github.com/'+owner+'/'+repo;this.status=this.status==='Not published'?'Ready to deploy':this.status;}}}catch{}finally{await git.dispose();}
   this.defaults={owner,repo,branch,visibility:config().get<'private'|'public'>('defaultVisibility','private'),build:this.project?.build??'',output:this.project?.output??'.',auto:config().get<boolean>('autoDeploy',true)};
  }
  await this.emit();
 }
 private async connect(switchAccount=false){
  const session=await this.sessions.access(false,switchAccount);
  try{this.account=await new GitHub(session.accessToken).account();}catch(e){if(e instanceof ApiFailure&&e.status===401){this.sessions.reject(session);this.account=null;}throw e;}
  await this.context.globalState.update('kiiideploy.connected',true);
  this.defaults.owner=this.account.login;
  await this.refresh();
 }
 private async auth(_deploy:boolean,organization:boolean,_privateRepo=true){
  const session=await this.sessions.access(organization);
  const api=new GitHub(session.accessToken);
  let account:Account;
  try{account=await api.account();}catch(e){if(e instanceof ApiFailure&&e.status===401){this.sessions.reject(session);this.account=null;await this.emit();throw Error('GitHub authorization expired or was revoked. Connect GitHub again, then retry.');}throw e;}
  if(this.account&&account.login.toLowerCase()!==this.account.login.toLowerCase())throw Error('The GitHub account changed. Switch accounts explicitly and review the destination before publishing.');
  this.account=account;await this.context.globalState.update('kiiideploy.connected',true);
  return {api,account,token:session.accessToken};
 }
 private async disconnect(){this.account=null;await this.sessions.disconnect();await this.context.globalState.update('kiiideploy.connected',false);this.defaults.owner='';await this.emit();void vscode.window.showInformationMessage('KiiiDeploy disconnected. To sign out of GitHub for VS Code itself, use the Accounts menu.');}
 async authenticationChanged(){this.sessions.invalidate();if(this.busy)return;this.account=null;await this.refresh();}
 private async chooseOrg(){
  const {api,account}=await this.auth(false,true);const orgs=await api.orgs();
  const chosen=await vscode.window.showQuickPick([account.login,...orgs],{placeHolder:'Personal account or organization'});if(chosen){this.defaults.owner=chosen;await this.emit();await this.view?.webview.postMessage({type:'owner',value:chosen});}
 }
 private assertWorkspace(){if(!this.root)throw Error('Open a local workspace folder first.');if(!vscode.workspace.isTrusted)throw Error('Trust the workspace before publishing. KiiiDeploy will not run Git or deploy from Restricted Mode.');return this.root.uri.fsPath;}
 private settings(){void vscode.commands.executeCommand('workbench.action.openSettings',`@ext:${this.context.extension.id}`);}
 async message(value:unknown){if(!value||typeof value!=='object')return;const m=value as {action?:string;form?:unknown};if(!m.action||!validAction.has(m.action))return;
  if(m.action==='cancel'){this.cancelled=true;this.detail='Stopping monitoring at the next safe checkpoint.';await this.emit();return;}
  if(this.busy&& !['ready','openLogs','openRepo','openSite','copyUrl'].includes(m.action))return;
  try{switch(m.action){
   case 'ready': await this.refresh();break;
   case 'login': await this.connect();break;
   case 'logout': await this.disconnect();break;
   case 'switch': await this.connect(true);break;
   case 'chooseProject': await this.chooseRoot();break;
   case 'orgs': await this.chooseOrg();break;
   case 'settings': this.settings();break;
   case 'openRepo': if(isHttp(this.repoUrl))await vscode.env.openExternal(vscode.Uri.parse(this.repoUrl));break;
   case 'openSite': if(isHttp(this.liveUrl))await vscode.env.openExternal(vscode.Uri.parse(this.liveUrl));break;
   case 'copyUrl': if(isHttp(this.liveUrl)){await vscode.env.clipboard.writeText(this.liveUrl);void vscode.window.showInformationMessage('Website URL copied.');}break;
   case 'openLogs': if(isHttp(this.logsUrl))await vscode.env.openExternal(vscode.Uri.parse(this.logsUrl));break;
   case 'retry': if(this.lastMode&&this.lastForm)await this.operation(this.lastMode,parseForm(m.form??this.lastForm));break;
   default: if(MODES.includes(m.action as Mode))await this.operation(m.action as Mode,parseForm(m.form));
  }}catch(e){this.fail(e);}
 }
 async palette(mode:Mode){await vscode.commands.executeCommand('kiiideploy.home.focus');if(!this.root)await this.chooseRoot();if(!this.root)return;const name=await vscode.window.showInputBox({prompt:'Repository name',value:this.defaults.repo??this.root.name,validateInput:v=>validRepo(v)?undefined:'Enter a valid repository name'});if(!name)return;const owner=await vscode.window.showInputBox({prompt:'GitHub owner (your username or organization)',value:this.defaults.owner,validateInput:v=>validOwner(v)?undefined:'Enter a GitHub username'});if(!owner)return;const vis=await vscode.window.showQuickPick(['private','public'],{placeHolder:'Repository visibility if created'});if(!vis)return;await this.operation(mode,parseForm({...this.defaults,owner,repo:name,visibility:vis,connect:mode==='update'||mode==='deploy'}));}
 private async showFindings(items:Finding[],headline:string){const picks=items.map(x=>({label:x.path,description:x.reason,detail:x.tracked?'Tracked or committed: publication blocked':'Excluded from publication'}));await vscode.window.showQuickPick(picks,{placeHolder:headline,matchOnDescription:true,matchOnDetail:true});}
 private async recording(status:string,sha:string,url?:string){this.history=[{status,sha,at:new Date().toISOString(),url},...this.history].slice(0,12);if(this.root)await this.context.workspaceState.update('kiiideploy.history:'+this.root.uri.toString(),this.history);await this.emit();}
 private async operation(mode:Mode,form:Form){
  if(this.busy)return;
  this.busy=true;this.cancelled=false;this.retry=false;this.technical='';this.lastMode=mode;this.lastForm=form;this.runInfo='';await this.setStatus('Preparing','Inspecting workspace and Git history…');
  let git:Git|undefined;
  try{
   const root=this.assertWorkspace();
   const dirty=vscode.workspace.textDocuments.filter(doc=>{if(!doc.isDirty||doc.uri.scheme!=='file')return false;const rel=path.relative(root,doc.uri.fsPath);return rel!==''&&!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep);});
   if(dirty.length){const save=await vscode.window.showWarningMessage(dirty.length+' file(s) in this project have unsaved edits. Save them before reviewing the publish/update?',{modal:true},'Save project files');if(save!=='Save project files'){await this.setStatus('Cancelled','Unsaved project files were not published.');return;}for(const doc of dirty)if(!await doc.save())throw Error('A project file could not be saved. Review the editor before updating.');}
   if(!validOwner(form.owner)||!validRepo(form.repo))throw Error('Enter a valid GitHub owner and repository name.');
   const deploy=mode!=='publish';git=await Git.create(root);const maximum=config().get<number>('scanMaxFiles',5000);
   const snapshot=await git.snapshot(maximum);const branch=snapshot.repo?snapshot.branch:form.branch||config().get('defaultBranch','main');
   if(!branch||branch!==form.branch&&snapshot.repo)throw Error('Branch does not match the current Git checkout. Review the branch in Source Control and try again.');
   if(branch.startsWith('-'))throw Error('Invalid branch.');await git.text(['check-ref-format','--branch',branch]);
   const blocked=[...snapshot.findings.filter(f=>f.tracked),...snapshot.historyFindings];
   if(blocked.length){await this.showFindings(blocked,'Tracked/history security findings: resolve before publishing');throw Error('The tracked files or reachable Git history contain possible secrets or unscannable content. No files were published. Remove/rotate exposed credentials and review history before retrying.');}
   const excluded=snapshot.findings.filter(f=>!f.tracked);
   const {api,account,token}=await this.auth(deploy,!!this.account&&form.owner.toLowerCase()!==this.account.login.toLowerCase(),form.visibility==='private'||form.connect);
   const existing=await api.lookup(form.owner,form.repo);
   const remote=snapshot.origin?normalizeRemote(snapshot.origin):null;
   if(snapshot.origin&&!remote)throw Error('The existing origin is not a supported GitHub URL. KiiiDeploy will not overwrite it.');
   if(remote&&(remote.owner.toLowerCase()!==form.owner.toLowerCase()||remote.repo.toLowerCase()!==form.repo.toLowerCase()))throw Error('The selected destination differs from your existing origin. KiiiDeploy will not overwrite an existing remote.');
   if(existing&&!remote&&!form.connect)throw Error('That repository already exists. Enable Connect an existing repository and review the destination.');
   if(!existing&&(mode==='deploy'||mode==='update'))throw Error('Publish to GitHub first or choose Publish & Deploy.');
   if(!existing&&remote)throw Error('The origin repository is missing or inaccessible. KiiiDeploy will not recreate or redirect it.');
   if(existing&&(existing.archived||!existing.canPush))throw Error('You do not have push permission or this repository is archived.');
   if(deploy&&existing&&existing.branch&&existing.branch!==branch)throw Error('GitHub Pages workflow dispatch must be configured on the repository default branch. Select that branch and review again.');
   let workflowText:string|null=null;let oldWorkflow:string|null=null;let switchPages=false;
   if(deploy){
    const project=this.project??await detect(root);
    if(!project.static&&!form.custom)throw Error(project.reason+' Choose a backend hosting provider instead, or confirm a compatible static export in Advanced settings.');
    if(!validOutput(form.output))throw Error('Enter a safe relative output directory.');
    workflowText=this.provider.workflow({project,branch,auto:form.auto,build:form.build,output:form.output,customConfirmed:form.custom});
    if(project.base==='custom'&&!form.custom)throw Error('Confirm the relative asset/base-path configuration for the GitHub Pages project URL in Advanced settings.');
    const wfDir=path.join(root,'.github','workflows');
    for(const name of await fs.readdir(wfDir).catch(()=>[] as string[])){
     if(!/\.ya?ml$/i.test(name)||name==='kiiideploy-pages.yml')continue;
     const text=await fs.readFile(path.join(wfDir,name),'utf8').catch(()=>'');
     if(/actions\/deploy-pages|gh-pages|github-pages/i.test(text))throw Error('A different Pages workflow already exists. KiiiDeploy will not overwrite or compete with it. Review the existing workflow.');
    }
    oldWorkflow=await fs.readFile(path.join(root,WORKFLOW),'utf8').catch(()=>null);
    if(oldWorkflow!==null&&!oldWorkflow.startsWith(MARKER))throw Error('A manually managed workflow uses the KiiiDeploy filename. Rename or review it yourself; KiiiDeploy will not overwrite it.');
    if(mode==='update'&&!oldWorkflow)throw Error('Deploy this project once before using Update Website.');
    if(oldWorkflow&&oldWorkflow!==workflowText){
     const ok=await vscode.window.showWarningMessage('The existing KiiiDeploy workflow differs from your selected settings. Replace only this managed workflow?',{modal:true},'Replace managed workflow');if(ok!=='Replace managed workflow')throw Error('Workflow replacement cancelled.');
    }
    if(existing){const pages=await api.pages(existing);if(pages&&pages.buildType!=='workflow'){
     const ok=await vscode.window.showWarningMessage('This repository already uses a different Pages publishing source. Switch it to GitHub Actions?',{modal:true},'Switch Pages source');if(ok!=='Switch Pages source')throw Error('Pages source unchanged.');switchPages=true;
    }}
   }
   const generateIgnore=snapshot.needsIgnore;
   const exclusion=new Set(excluded.map(x=>x.path));
   const options:FileOption[]=snapshot.changes.filter(c=>!exclusion.has(c.path)&&!(generateIgnore&&c.code==='??'&&generatedLocal.test(c.path))&&c.path!==WORKFLOW).map(c=>({label:c.path,description:c.code==='??'?'New file':c.code.includes('D')?'Deleted file':'Modified file',file:c.path,picked:true}));
   if(generateIgnore)options.push({label:'.gitignore',description:'Generate local-only exclusions',file:'.gitignore',generated:true,picked:true});
   const workflowChanged=workflowText!==null&&workflowText!==oldWorkflow;
   const workflowNeedsCommit=workflowChanged||(deploy&&snapshot.changes.some(c=>c.path===WORKFLOW));
   if(workflowNeedsCommit)options.push({label:WORKFLOW,description:'Generate or update managed Pages workflow',file:WORKFLOW,generated:true,picked:true});
   else if(!deploy&&snapshot.changes.some(c=>c.path===WORKFLOW))options.push({label:WORKFLOW,description:'Existing workflow change',file:WORKFLOW,picked:true});
   let commitMessage=config().get<string>('defaultCommitMessage','')||suggestCommit(snapshot.changes);
   if(options.length&&!config().get<boolean>('autoCommitMessage',true)){
    const edited=await vscode.window.showInputBox({prompt:'Enter a commit message (automatic messages are turned off)',value:commitMessage,ignoreFocusOut:true,validateInput:v=>v.trim()&&v.length<=180?undefined:'Enter a commit message (1–180 characters)'});
    if(edited===undefined){await this.setStatus('Cancelled','No changes published.');return;}
    commitMessage=edited.trim();
   }
   const destination=existing?existing.owner+'/'+existing.name:form.owner+'/'+form.repo;
   const visibility=existing?(existing.private?'private':'public'):form.visibility;
   const skipped=[...exclusion,...snapshot.changes.filter(c=>generateIgnore&&c.code==='??'&&generatedLocal.test(c.path)).map(c=>c.path)];
   const review=await reviewPublication({files:options,excluded:[...new Set(skipped)],destination,visibility,branch,existing:!!existing,deploy,update:mode==='update',commitMessage},{
    confirm:async(title,detail,primary,hasProjectFiles,hasCommit)=>{
     const buttons=[primary,...(hasProjectFiles?['Review files']:[]),...(hasCommit?['Edit message']:[])];
     const answer=await vscode.window.showWarningMessage(title,{modal:true,detail},...buttons);
     return answer===primary?'approve':answer==='Review files'?'files':answer==='Edit message'?'message':'cancel';
    },
    pick:async files=>{const picks=await vscode.window.showQuickPick(files,{canPickMany:true,ignoreFocusOut:true,matchOnDescription:true,placeHolder:'Optional: uncheck project files you want to keep local. Required setup is handled automatically.'});return picks?.map(f=>f.file);},
    edit:async message=>await vscode.window.showInputBox({prompt:'Optional commit message',value:message,ignoreFocusOut:true,validateInput:v=>v.trim()&&v.length<=180?undefined:'Enter a commit message (1–180 characters)'})
   });
   if(!review||this.cancelled){await this.setStatus('Cancelled','No changes published.');return;}
   const chosen=review.files;const approved=new Set(chosen.map(x=>x.file));commitMessage=review.commitMessage;
   if(workflowNeedsCommit&&!approved.has(WORKFLOW))throw Error('Deployment requires the reviewed Pages workflow.');
   if(!snapshot.repo&&!chosen.some(f=>!f.generated))throw Error('Choose at least one project file to publish.');
   const latest=await git.snapshot(maximum);if(latest.digest!==snapshot.digest)throw Error('The project changed while you were reviewing. Review the new file list before publishing.');
   let repo=existing;
   if(!repo){await this.setStatus('Preparing','Creating the approved GitHub repository…');repo=await api.create(form.owner,form.repo,form.description,form.visibility==='private',account.login);}
   this.currentRepo=repo;this.repoUrl=repo.url;this.liveUrl='';this.logsUrl='';await this.emit();
   if(snapshot.repo)await git.prepareRemote(repo.cloneUrl,branch,token,snapshot.head);
   else{await git.init(branch);await git.prepareRemote(repo.cloneUrl,branch,token,null);}
   if(generateIgnore&&approved.has('.gitignore'))await git.addIgnore();
   if(workflowChanged&&workflowText!==null){await fs.mkdir(path.dirname(path.join(root,WORKFLOW)),{recursive:true});if(oldWorkflow===null)await fs.writeFile(path.join(root,WORKFLOW),workflowText,{flag:'wx'});else{const now=await fs.readFile(path.join(root,WORKFLOW),'utf8');if(now!==oldWorkflow)throw Error('The workflow changed after approval. Review before replacing it.');await fs.writeFile(path.join(root,WORKFLOW),workflowText);}}
   const ignored=await git.ignored(chosen.filter(x=>!snapshot.tracked.includes(x.file)).map(x=>x.file));
   if(ignored.length){if(ignored.includes(WORKFLOW)&&deploy)throw Error('Git ignore rules exclude the required deployment setup. Adjust the ignore rules before deploying.');for(const f of ignored)approved.delete(f);await this.setStatus('Preparing','Git kept '+ignored.length+' ignored files local, as shown in the review.');}
   let sha=snapshot.head;
   if(approved.size){await git.stage([...approved]);const staged=await git.verifyStaged(approved);if(staged.length){sha=await git.commit(commitMessage,{name:account.name,email:account.id+'+'+account.login+'@users.noreply.github.com'});await git.verifyCommit(sha,approved,maximum);}}
   if(!sha)throw Error('There are no approved files to commit. Review ignored files and try again.');
   await this.setStatus('Uploading','Pushing the approved commit to GitHub…');const pushed=await git.push(repo.cloneUrl,branch,token,sha);if(pushed!==sha)throw Error('Local HEAD changed before pushing. Review the repository before continuing.');await api.confirmHead(repo,branch,sha);await git.ensureOrigin(repo.cloneUrl);
   this.repoUrl=repo.url;this.defaults.owner=repo.owner;this.defaults.repo=repo.name;
   if(!deploy){await this.setStatus('Ready to deploy','GitHub confirmed commit '+sha.slice(0,8)+'.');await this.recording('Published',sha);return;}
   await this.setStatus('Preparing','Enabling workflow-based GitHub Pages…');
   const publishedRepo=await api.lookup(repo.owner,repo.name);if(!publishedRepo||publishedRepo.branch!==branch)throw Error('Project published, but the selected branch is not GitHub’s default branch. Review the default branch in GitHub before dispatching Pages.');
   await api.enablePages(repo,switchPages);
   const previous=await api.latestRun(repo,branch,sha,'workflow_dispatch');
   // The first push may have triggered before Pages was enabled. Dispatch explicitly
   // and monitor only the new workflow_dispatch run of the exact approved commit.
   await api.dispatch(repo,branch);await this.setStatus('Queued','GitHub accepted the deployment request. Waiting for the workflow…');
   await this.monitor(api,repo,branch,sha,previous?.id);
  }catch(e){this.fail(e);}
  finally{await git?.dispose();this.busy=false;await this.emit();}
 }
 private async monitor(api:GitHub,repo:Repo,branch:string,sha:string,previousId?:number){
  for(let i=0;i<90;i++){
   if(this.cancelled){await this.setStatus('Monitoring stopped','The GitHub workflow may still run. Open the repository or logs to check it.');await this.recording('Monitoring stopped',sha);return;}
   const run=await api.latestRun(repo,branch,sha,'workflow_dispatch');
   if(run&&run.id!==previousId){
    this.logsUrl=run.url;this.runInfo='Commit '+sha.slice(0,8)+' · '+Math.round(run.duration)+'s · '+new Date(run.started).toLocaleString();
    if(run.status==='completed'){
     if(run.conclusion==='success'){
      const pages=await api.pages(repo);if(!pages?.url||!isHttp(pages.url))throw Error('The workflow succeeded, but GitHub did not return a live Pages URL. Check Pages settings.');
      this.liveUrl=pages.url;let httpOk=false;try{const response=await fetch(pages.url,{method:'HEAD',redirect:'follow',signal:AbortSignal.timeout(8000)});httpOk=response.ok;}catch{}await this.setStatus('Successfully deployed',httpOk?'GitHub confirmed deployment and the live website responded.':'GitHub confirmed deployment and returned its Pages URL. Website reachability could not be verified yet.');await this.recording('Successfully deployed',sha,pages.url);if(config().get('deploymentNotifications',true))void vscode.window.showInformationMessage('KiiiDeploy: website deployed.');return;
     }
     await this.setStatus(run.conclusion==='cancelled'?'Cancelled':'Failed','GitHub workflow '+(run.conclusion??'did not succeed')+'. Open Workflow logs, fix the build and retry.');this.retry=true;await this.recording(run.conclusion==='cancelled'?'Cancelled':'Failed',sha);return;
    }
    const stage=await api.runJobs(repo,run);await this.setStatus(run.status==='queued'?'Queued':stage.toLowerCase().includes('deploy')?'Deploying':'Building','GitHub Actions: '+stage);
   }
   await sleep(8000);
  }
  await this.setStatus('Queued','Monitoring timed out. The workflow may still be running; open GitHub Actions for the latest status.');this.retry=true;await this.recording('Monitoring timed out',sha);
 }
}
export function activate(context:vscode.ExtensionContext){const ctl=new KiiiDeploy(context);context.subscriptions.push(vscode.window.registerWebviewViewProvider('kiiideploy.home',ctl),vscode.commands.registerCommand('kiiideploy.open',()=>vscode.commands.executeCommand('kiiideploy.home.focus')),vscode.commands.registerCommand('kiiideploy.settings',()=>vscode.commands.executeCommand('workbench.action.openSettings',`@ext:${context.extension.id}`)),vscode.workspace.onDidChangeWorkspaceFolders(()=>void ctl.chooseRoot(false)),vscode.workspace.onDidGrantWorkspaceTrust(()=>void ctl.refresh()),vscode.authentication.onDidChangeSessions(e=>{if(e.provider.id==='github')void ctl.authenticationChanged();}));for(const mode of MODES)context.subscriptions.push(vscode.commands.registerCommand('kiiideploy.'+mode,()=>ctl.palette(mode)));}
export function deactivate(){}
