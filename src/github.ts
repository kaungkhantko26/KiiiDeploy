import { Octokit } from '@octokit/rest';
import { validOwner, validRepo } from './core';
export type Repo={owner:string;name:string;url:string;cloneUrl:string;branch:string;private:boolean;archived:boolean;canPush:boolean};
export type Account={login:string;id:number;avatar:string;name:string};
export type Run={id:number;status:string;conclusion:string|null;url:string;sha:string;started:string;updated:string;duration:number;stage?:string};
export type Pages={url:string;buildType:string;status:string|null};
export class ApiFailure extends Error{constructor(public status:number, message:string){super(message);}}
function errorStatus(e:unknown){return Number((e as {status?:number})?.status??0);}
export function friendlyAPI(e:unknown){const s=errorStatus(e);return new ApiFailure(s,s===401?'GitHub authentication expired. Reconnect your account.':s===403?'GitHub denied permission or rate limited the request. Check repository access, Pages eligibility and account limits.':s===404?'GitHub resource not found or inaccessible. Check your account and repository.':s===422?'GitHub could not accept the request. A name may already exist or Pages may be unavailable.':s===429?'GitHub rate limit reached. Wait and retry.':'GitHub request failed. Check your connection and retry.');}
export class GitHub {
 private client:Octokit;
 constructor(token:string,client?:Octokit){this.client=client??new Octokit({auth:token,request:{timeout:15000},userAgent:'KiiiDeploy/0.1.4'});}
 async safe<T>(f:()=>Promise<T>):Promise<T>{try{return await f();}catch(e){throw friendlyAPI(e);}}
 async account():Promise<Account>{const {data}=await this.safe(()=>this.client.rest.users.getAuthenticated());return {login:data.login,id:data.id,avatar:data.avatar_url,name:data.name??data.login};}
 async orgs():Promise<string[]>{const {data}=await this.safe(()=>this.client.rest.orgs.listForAuthenticatedUser({per_page:100}));return data.map(o=>o.login);}
 private normalized(data:{name:string;owner:{login:string};html_url:string;clone_url:string;default_branch:string;private:boolean;archived:boolean;permissions?:{push?:boolean}}):Repo{
  const owner=data.owner.login,name=data.name;if(!validOwner(owner)||!validRepo(name))throw Error('GitHub returned an invalid repository name.');
  return {owner,name,url:'https://github.com/'+owner+'/'+name,cloneUrl:'https://github.com/'+owner+'/'+name+'.git',branch:data.default_branch,private:data.private,archived:data.archived,canPush:data.permissions?.push===true};
 }
 async lookup(owner:string,repo:string):Promise<Repo|null>{
  if(!validOwner(owner)||!validRepo(repo))throw Error('Enter a valid owner and repository name.');
  try{return this.normalized((await this.client.rest.repos.get({owner,repo})).data);}
  catch(e){if(errorStatus(e)===404)return null;throw friendlyAPI(e);}
 }
 async create(owner:string,name:string,description:string,privateRepo:boolean,account:string):Promise<Repo>{
  if(!validOwner(owner)||!validRepo(name))throw Error('Invalid GitHub repository name.');
  if(await this.lookup(owner,name))throw Error('This repository already exists. Select Connect existing instead.');
  const opts={name,description:description.slice(0,350),private:privateRepo,auto_init:false};
  const data=owner.toLowerCase()===account.toLowerCase()?(await this.safe(()=>this.client.rest.repos.createForAuthenticatedUser(opts))).data:(await this.safe(()=>this.client.rest.repos.createInOrg({org:owner,...opts}))).data;
  return this.normalized(data);
 }
 async confirmHead(repo:Repo,branch:string,sha:string){
  const {data}=await this.safe(()=>this.client.rest.repos.getBranch({owner:repo.owner,repo:repo.name,branch}));if(data.commit.sha!==sha)throw Error('GitHub branch does not match the local commit. Refresh and review before retrying.');
 }
 async pages(repo:Repo):Promise<Pages|null>{try{const {data}=await this.client.rest.repos.getPages({owner:repo.owner,repo:repo.name});return {url:data.html_url??'',buildType:data.build_type??'legacy',status:data.status??null};}catch(e){if(errorStatus(e)===404)return null;throw friendlyAPI(e);}}
 async enablePages(repo:Repo,allowSwitch:boolean):Promise<Pages>{
  const old=await this.pages(repo);
  if(!old)await this.safe(()=>this.client.request('POST /repos/{owner}/{repo}/pages',{owner:repo.owner,repo:repo.name,build_type:'workflow'}));
  else if(old.buildType!=='workflow'){if(!allowSwitch)throw Error('Pages already uses a different publishing source. Review and confirm switching before deploying.');await this.safe(()=>this.client.request('PUT /repos/{owner}/{repo}/pages',{owner:repo.owner,repo:repo.name,build_type:'workflow'}));}
  const site=await this.pages(repo);if(!site||site.buildType!=='workflow')throw Error('GitHub did not confirm workflow-based Pages configuration. Check Pages permissions and repository eligibility.');return site;
 }
 async dispatch(repo:Repo,branch:string){await this.safe(()=>this.client.rest.actions.createWorkflowDispatch({owner:repo.owner,repo:repo.name,workflow_id:'kiiideploy-pages.yml',ref:branch}));}
 async latestRun(repo:Repo,branch:string,sha:string,event?:string):Promise<Run|null>{
  try {const {data}=await this.client.rest.actions.listWorkflowRuns({owner:repo.owner,repo:repo.name,workflow_id:'kiiideploy-pages.yml',branch,head_sha:sha,event,per_page:10});
   const run=data.workflow_runs.find(x=>x.head_sha===sha);if(!run)return null;
   return {id:run.id,status:run.status??'queued',conclusion:run.conclusion??null,url:run.html_url,sha:run.head_sha,started:run.run_started_at??run.created_at,updated:run.updated_at,duration:Math.max(0,(Date.parse(run.updated_at)-Date.parse(run.run_started_at??run.created_at))/1000)};
  }catch(e){if(errorStatus(e)===404)return null;throw friendlyAPI(e);}
 }
 async runJobs(repo:Repo,run:Run):Promise<string>{try{const {data}=await this.client.rest.actions.listJobsForWorkflowRun({owner:repo.owner,repo:repo.name,run_id:run.id});const active=data.jobs.find(x=>x.status==='in_progress');return active?.name??run.status;}catch{return run.status;}}
}
