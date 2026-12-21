import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { contentFinding, pathFinding, inspectFile, walk, MAX_SCAN_BYTES, fingerprint, Finding, DEFAULT_IGNORE } from './core';

export type Change={code:string;path:string};
export type Snapshot={repo:boolean;branch:string;head:string|null;origin:string|null;changes:Change[];tracked:string[];findings:Finding[];historyFindings:Finding[];digest:string;needsIgnore:boolean};
const exec=promisify(execFile);
export class GitFailure extends Error{ constructor(public readonly category:string,public readonly technical:string){super(category);}}
const redact=(s:string)=>s.replace(/https?:\/\/[^\s/@]+:[^\s/@]+@/g,'https://[redacted]@').replace(/\b(?:gh[pousr]_[\w]+|github_pat_[\w]+|sk-[\w-]+)\b/g,'[redacted]').replace(/Authorization:\s*[^\r\n]+/gi,'Authorization: [redacted]').slice(0,1000);
export class Git {
 constructor(public readonly root:string,private readonly hooksPath:string){}
 static async create(root:string){return new Git(root,await fs.mkdtemp(path.join(os.tmpdir(),'kiiideploy-hooks-')));}
 async dispose(){await fs.rm(this.hooksPath,{recursive:true,force:true}).catch(()=>{});}
 async run(args:string[],token?:string,limit=16*1024*1024):Promise<Buffer>{
  const env={...process.env,GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'Never',LC_ALL:'C'};
  for(const k of Object.keys(env))if(/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|CONFIG(?:_COUNT|_KEY_\d+|_VALUE_\d+|_PARAMETERS)|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|COMMON_DIR|TRACE.*|CURL_VERBOSE|ASKPASS)$/i.test(k))delete (env as Record<string,string|undefined>)[k];
  const options=[...(args[0]==='check-ignore'?[]:['--literal-pathspecs']),'-c','core.hooksPath='+this.hooksPath,'-c','protocol.ext.allow=never','-c','credential.helper=','-c','core.quotepath=false','-c','color.ui=false'];
  if(token){Object.assign(env,{GIT_CONFIG_COUNT:'2',GIT_CONFIG_KEY_0:'http.https://github.com/.extraheader',GIT_CONFIG_VALUE_0:'',GIT_CONFIG_KEY_1:'http.https://github.com/.extraheader',GIT_CONFIG_VALUE_1:'Authorization: Basic '+Buffer.from('x-access-token:'+token).toString('base64')});}
  try {const r=await exec('git',[...options,...args],{cwd:this.root,env,encoding:'buffer',maxBuffer:limit,timeout:120000,windowsHide:true});return r.stdout as Buffer;}
  catch(e){const err=e as NodeJS.ErrnoException & {stderr?:Buffer;code?:string|number};const msg=redact(String(err.stderr??''));const category=err.code==='ENOENT'?'Git is not installed. Install Git and reopen VS Code.':/non-fast-forward|fetch first|rejected/i.test(msg)?'Push rejected: the remote has changes. Review them in Source Control and merge safely. No force push was attempted.':/conflict|unmerged/i.test(msg)?'Merge conflict: resolve conflicts in Source Control first.':/authentication|permission denied|403/i.test(msg)?'GitHub denied access. Reconnect the GitHub account and check repository permissions.':/timed out|could not resolve host|failed to connect/i.test(msg)?'Network or connection problem. Check your connection and retry.':'Git could not complete the operation. Review your local repository and retry.';
   // Do not echo stderr containing unexpected remote responses, file content or secrets.
   throw new GitFailure(category,'Git '+args[0]+' failed'+(typeof err.code==='number'?' (exit '+err.code+')':'')+(err.code==='ENOENT'?' — executable not found':'')+'.');
  }
 }
 async text(args:string[],token?:string){return (await this.run(args,token)).toString('utf8').trim();}
 async maybe(args:string[]){try{return await this.text(args);}catch{return null;}}
 async verifyGit(){await this.text(['--version']);}
 async isRepo(){return (await this.maybe(['rev-parse','--is-inside-work-tree']))==='true';}
 async sameRoot(){const found=await this.text(['rev-parse','--show-toplevel']);const a=await fs.realpath(this.root),b=await fs.realpath(found);return process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;}
 async noRewrite(remote:string){const raw=await this.maybe(['config','--get-regexp','^url\\..*\\.(insteadof|pushinsteadof)$']);if(raw&&raw.split('\n').some(x=>{const i=x.indexOf(' ');return i>=0&&remote.toLowerCase().startsWith(x.slice(i+1).trim().toLowerCase());}))throw Error('Git URL rewriting is configured for this destination. Review your Git configuration before publishing.');}
 async history(head:string|null,max:number):Promise<Finding[]>{
  if(!head)return [];
  const commits=(await this.text(['rev-list','--max-count=201',head])).split('\n').filter(Boolean);
  if(commits.length>200)throw Error('More than 200 reachable commits: history scan cannot safely finish. Review history with your security tools before using KiiiDeploy.');
  const seen=new Set<string>();const found:Finding[]=[];
  for(const commit of commits){
   const raw=(await this.run(['ls-tree','-r','-l','-z',commit])).toString('utf8').split('\0').filter(Boolean);
   for(const row of raw){
    const tab=row.indexOf('\t');const [mode,type,oid,size]=row.slice(0,tab).trim().split(/\s+/);const rel=row.slice(tab+1);
    const key=oid+'\0'+rel;if(seen.has(key))continue;seen.add(key);
    if(seen.size>max*4)throw Error('History scan limit exceeded. Review the repository manually before publishing.');
    const named=pathFinding(rel);
    if(named||mode==='120000'||type!=='blob'||Number(size)>MAX_SCAN_BYTES){found.push({path:rel,reason:named??'Historical unscannable large file, submodule or link',tracked:true});continue;}
    const data=await this.run(['cat-file','blob',oid],undefined,MAX_SCAN_BYTES+1024);
    const reason=contentFinding(data);if(reason)found.push({path:rel,reason:'Committed history: '+reason,tracked:true});
   }
  }
  return found;
 }
 async snapshot(max:number):Promise<Snapshot>{
  await this.verifyGit();
  const repo=await this.isRepo();
  let branch='',head:string|null=null,origin:string|null=null,changes:Change[]=[],tracked:string[]=[];
  if(repo){
   if(!await this.sameRoot())throw Error('The selected folder is inside a larger Git repository. Open its root folder instead.');
   for(const ref of ['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD'])if(await this.maybe(['rev-parse','--verify',ref]))throw Error('A Git merge, cherry-pick or revert is in progress. Finish it in Source Control first.');
   for(const dir of ['rebase-merge','rebase-apply']){const gitpath=await this.text(['rev-parse','--git-path',dir]);if(await fs.stat(path.resolve(this.root,gitpath)).then(()=>true,()=>false))throw Error('A rebase is in progress. Finish it in Source Control first.');}
   branch=(await this.maybe(['symbolic-ref','--short','HEAD']))??'';
   if(!branch)throw Error('Detached HEAD: select a branch in Source Control before publishing.');
   head=await this.maybe(['rev-parse','--verify','HEAD']);
   origin=await this.maybe(['remote','get-url','origin']);
   const raw=(await this.run(['status','--porcelain=v1','-z','--untracked-files=all','--no-renames'])).toString('utf8').split('\0').filter(Boolean);
   changes=raw.map(r=>({code:r.slice(0,2),path:r.slice(3)}));
   if(changes.some(c=>c.code.includes('U')||['AA','DD'].includes(c.code)))throw Error('Unresolved merge conflict. Resolve it in Source Control.');
   if(changes.some(c=>c.code[0]!==' '&&c.code!=='??'))throw Error('Existing staged changes detected. Commit or unstage them in the Source Control panel before using KiiiDeploy; nothing was changed.');
   tracked=(await this.run(['ls-files','-z','--cached'])).toString('utf8').split('\0').filter(Boolean);
  }else changes=(await walk(this.root,max)).map(p=>({code:'??',path:p}));
  const candidates=[...new Set([...tracked,...changes.map(c=>c.path)])];if(candidates.length>max)throw Error('Too many files to scan safely. Narrow the workspace or adjust the scan limit.');
  const set=new Set(tracked);const findings:Finding[]=[];
  const contentHashes: string[]=[];
  for(const p of candidates){const reason=await inspectFile(this.root,p);if(reason)findings.push({path:p,reason,tracked:set.has(p)});
    try {const stat=await fs.lstat(path.join(this.root,p));if(stat.isFile()&&stat.size<=MAX_SCAN_BYTES)contentHashes.push(p+'\0'+fingerprint(await fs.readFile(path.join(this.root,p))));else contentHashes.push(p+'\0'+stat.size+'\0'+stat.mtimeMs);}catch{contentHashes.push(p+'\0missing');}
  }
  const historyFindings=await this.history(head,max);
  let needsIgnore=false;try{await fs.access(path.join(this.root,'.gitignore'));}catch{needsIgnore=true;}
  return {repo,branch,head,origin,changes,tracked,findings,historyFindings,needsIgnore,digest:fingerprint(JSON.stringify({head,origin,branch,changes,contentHashes,findings,historyFindings}))};
 }
 async init(branch:string){await this.text(['check-ref-format','--branch',branch]);await this.text(['init','-b',branch]);}
 async branch(){return this.text(['symbolic-ref','--short','HEAD']);}
 async prepareRemote(url:string,branch:string,token:string,head:string|null){
  await this.noRewrite(url);
  const result=await this.text(['ls-remote','--heads',url],token);
  const remote=result.split('\n').find(l=>l.endsWith('\trefs/heads/'+branch));
  if(remote){
   if(!head)throw Error('That repository already has commits. Open a clone of it before publishing; no remote history will be overwritten.');
   await this.text(['fetch','--no-tags',url,'refs/heads/'+branch],token);
   try{await this.text(['merge-base','--is-ancestor','FETCH_HEAD','HEAD']);}catch{throw Error('The remote branch contains changes not present locally. Pull/merge safely in Source Control before publishing.');}
  }else if(result)throw Error('This existing repository has other branches but not the selected branch. Choose its existing branch or use a new empty repository.');
 }
 async ensureOrigin(url:string){const origin=await this.maybe(['remote','get-url','origin']);if(!origin)await this.text(['remote','add','origin',url]);}
 async addIgnore(){await fs.writeFile(path.join(this.root,'.gitignore'),DEFAULT_IGNORE,{flag:'wx'});}
 async ignored(files:string[]):Promise<string[]>{
  const ignored:string[]=[];
  for(const file of files){
    // check-ignore does not support --literal-pathspecs. Quiet mode accepts
    // one exact path. Reject pathspec-magic filenames rather than guessing.
    if(file.startsWith(':'))throw Error('A filename uses Git pathspec syntax; review it manually.');
    try{await this.run(['check-ignore','-q','--no-index','--',file]);ignored.push(file);}
    catch(e){if(!(e instanceof GitFailure)||!e.technical.includes('(exit 1)'))throw e;}
  }return ignored;
 }
 async stage(files:string[]){for(let i=0;i<files.length;i+=50)await this.text(['add','-A','--',...files.slice(i,i+50)]);}
 async stagedPaths(){return (await this.run(['diff','--cached','--name-only','--no-renames','-z'])).toString('utf8').split('\0').filter(Boolean);}
 async verifyStaged(approved:Set<string>){
  const changed=await this.stagedPaths();
  if(changed.some(p=>!approved.has(p)))throw Error('Unexpected staged changes appeared. Review Source Control; nothing was pushed.');
  const index=(await this.run(['ls-files','-s','-z'])).toString('utf8').split('\0').filter(Boolean);
  for(const row of index){const tab=row.indexOf('\t');const [mode,oid,level]=row.slice(0,tab).split(' ');const rel=row.slice(tab+1);
   if(!changed.includes(rel))continue;
   if(mode==='120000'||mode==='160000'||level!=='0'||pathFinding(rel))throw Error('A staged file requires manual security review; nothing was pushed.');
   const data=await this.run(['cat-file','blob',oid],undefined,MAX_SCAN_BYTES+1024);if(data.length>MAX_SCAN_BYTES||contentFinding(data))throw Error('A staged file contains potential credentials or is too large to scan; nothing was pushed.');
  }return changed;
 }
 async verifyCommit(sha:string,approved:Set<string>,max:number){const paths=(await this.run(['diff-tree','--root','--no-commit-id','--name-only','--no-renames','-r','-z',sha])).toString('utf8').split('\0').filter(Boolean);if(paths.some(p=>!approved.has(p)))throw Error('Unexpected files entered the commit. The local commit is preserved but has not been pushed.');if((await this.history(sha,max)).length)throw Error('The committed history failed security review. The local commit is preserved but has not been pushed.');}
 async commit(message:string,identity:{name:string;email:string}){
  const name=await this.maybe(['config','user.name']);const email=await this.maybe(['config','user.email']);
  const args:string[]=[];if(!name)args.push('-c','user.name='+identity.name);if(!email)args.push('-c','user.email='+identity.email);
  args.push('commit','-m',message);
  await this.text(args);return this.text(['rev-parse','HEAD']);
 }
 async push(url:string,branch:string,token:string,approvedSha:string){await this.noRewrite(url);if(await this.text(['rev-parse','HEAD'])!==approvedSha)throw Error('HEAD changed after review. Nothing was pushed.');await this.text(['push',url,approvedSha+':refs/heads/'+branch],token);return approvedSha;}
}
