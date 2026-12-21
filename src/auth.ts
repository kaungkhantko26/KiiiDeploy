/** Shared VS Code GitHub session policy. Tokens remain only in extension-host memory. */
export const PUBLISH_SCOPES = ['read:user', 'repo', 'workflow'] as const;
export const ORG_SCOPES = [...PUBLISH_SCOPES, 'read:org'] as const;
export type AccountIdentity={id:string;label:string};
export type SessionShape={id:string;accessToken:string;scopes:readonly string[];account:AccountIdentity};
export type SessionMode='silent'|'connect'|'switch'|'reconnect';
export type GetSession<S extends SessionShape>=(scopes:readonly string[],mode:SessionMode,account?:AccountIdentity)=>Promise<S|undefined>;
export type Preference={account:AccountIdentity;requestedScopes:readonly string[]};
const sameAccount=(a?:AccountIdentity,b?:AccountIdentity)=>!!a&&!!b&&a.id===b.id;
const sameScopes=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every(s=>b.includes(s));
const allowedScopes=(s:readonly string[])=>sameScopes(s,PUBLISH_SCOPES)||sameScopes(s,ORG_SCOPES);
function covers(session:SessionShape,wanted:readonly string[]){return wanted.every(scope=>session.scopes.includes(scope)||(scope==='public_repo'&&session.scopes.includes('repo')));}

export class GitHubSessionCache<S extends SessionShape>{
 private cached:S|undefined;
 private preference:Preference|undefined;
 private rejected:S|undefined;
 constructor(private readonly get:GetSession<S>,private readonly save:(p?:Preference)=>Promise<void>,saved?:Preference){
  // Reuse only known KiiiDeploy scope sets. An old README/auth preference
  // without a verified account is migrated using VS Code's own silent lookup.
  if(saved?.account?.id&&allowedScopes(saved.requestedScopes))this.preference=saved;
 }
 get account(){return this.preference?.account??this.cached?.account;}
 private usable(session:S,want:readonly string[]){return covers(session,want)&&!(this.rejected&&this.rejected.id===session.id&&this.rejected.accessToken===session.accessToken);}
 private async remember(session:S,scopes:readonly string[]){
  this.rejected=undefined;
  this.cached=session;
  this.preference={account:{id:session.account.id,label:session.account.label},requestedScopes:[...scopes]};
  await this.save(this.preference);
  return session;
 }
 private candidates(organization:boolean):readonly string[][]{
  const want=organization?ORG_SCOPES:PUBLISH_SCOPES;
  const sets:readonly string[][]=organization?[[...ORG_SCOPES]]:[[...PUBLISH_SCOPES],[...ORG_SCOPES]];
  const saved=this.preference?.requestedScopes;
  if(saved&&want.every(s=>saved.includes(s)))return [[...saved],...sets.filter(s=>!sameScopes(saved,s))];
  return sets;
 }
 /** Restore silently, never open a login prompt from refresh/session events. */
 async restore(organization=false):Promise<S|undefined>{
  const want=organization?ORG_SCOPES:PUBLISH_SCOPES;
  if(this.cached&&this.usable(this.cached,want)&&(!this.account||sameAccount(this.account,this.cached.account)))return this.cached;
  const account=this.account;
  for(const scopes of this.candidates(organization)){
   const candidate=await this.get(scopes,'silent',account).catch(()=>undefined);
   if(candidate&&this.usable(candidate,want)&&(!account||sameAccount(account,candidate.account)))return this.remember(candidate,scopes);
   // VS Code may have an extension-level preferred session even when an
   // account-specific silent lookup is unavailable. Accept it only when it
   // is the exact account the user already selected.
   if(account){
    const fallback=await this.get(scopes,'silent').catch(()=>undefined);
    if(fallback&&sameAccount(account,fallback.account)&&this.usable(fallback,want))return this.remember(fallback,scopes);
   }
  }
 }
 /** Connect once with the standard publish+deploy permissions, then reuse it. */
 async access(organization=false,forceSwitch=false):Promise<S>{
  const scopes=organization?ORG_SCOPES:PUBLISH_SCOPES;
  if(!forceSwitch){const cached=await this.restore(organization);if(cached)return cached;}
  const expected=forceSwitch?undefined:this.account;
  const candidate=await this.get(scopes,forceSwitch?'switch':this.rejected?'reconnect':'connect',expected);
  if(!candidate)throw Error('GitHub authorization was cancelled. Connect GitHub to continue.');
  if(expected&&!sameAccount(expected,candidate.account))throw Error('GitHub selected a different account. Use Switch account explicitly before publishing.');
  if(!this.usable(candidate,scopes))throw Error('GitHub did not grant the publishing and workflow permissions. Reconnect with the required access.');
  return this.remember(candidate,scopes);
 }
 /** A provider change or confirmed 401 invalidates memory, never starts OAuth. */
 invalidate(){this.cached=undefined;}
 reject(session?:S){this.rejected=session??this.cached??this.rejected;this.cached=undefined;}
 async disconnect(){this.cached=undefined;this.rejected=undefined;this.preference=undefined;await this.save(undefined);}
}
