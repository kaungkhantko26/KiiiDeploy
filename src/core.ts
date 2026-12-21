import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { createHash } from 'node:crypto';

export type Framework = 'HTML / CSS / JS'|'React'|'Vite'|'Vue'|'Angular'|'Next.js'|'Svelte'|'Astro'|'Node.js'|'Python'|'Flask'|'FastAPI'|'Django'|'PHP'|'Unknown';
export type Project = { framework:Framework; static:boolean; reason:string; manager:'npm'|'pnpm'|'yarn'|null; build:string; output:string; base:'vite'|'angular'|'astro'|'custom'|'none'; locked:boolean; };
const exists=async (p:string)=>{try {await fs.access(p);return true;}catch{return false;}};
async function json(p:string):Promise<Record<string,unknown>> {try{return JSON.parse(await fs.readFile(p,'utf8'));}catch{return {};}}
export async function detect(root:string):Promise<Project>{
  const pkg=await json(path.join(root,'package.json'));
  const deps={...((pkg.dependencies??{}) as object),...((pkg.devDependencies??{}) as object)} as Record<string,string>;
  const scripts=(pkg.scripts??{}) as Record<string,string>;
  const pnpm=await exists(path.join(root,'pnpm-lock.yaml')),yarn=await exists(path.join(root,'yarn.lock')),npm=await exists(path.join(root,'package-lock.json'))||await exists(path.join(root,'npm-shrinkwrap.json'));
  const manager=pnpm?'pnpm':yarn?'yarn':'npm',locked=pnpm||yarn||npm;
  const project=(framework:Framework,ok:boolean,output:string,base:Project['base'],reason:string):Project=>({framework,static:ok,reason,manager,build:scripts.build?'build':'',output,base,locked});
  const files=await fs.readdir(root).catch(()=>[] as string[]);
  const requirements=(await fs.readFile(path.join(root,'requirements.txt'),'utf8').catch(()=>''))+'\n'+(await fs.readFile(path.join(root,'pyproject.toml'),'utf8').catch(()=>''));
  if(deps.next){let conf='';for(const f of ['next.config.js','next.config.mjs','next.config.ts'])conf+=await fs.readFile(path.join(root,f),'utf8').catch(()=>'');const stat=/output\s*:\s*['"]export['"]/.test(conf);return project('Next.js',stat&&!!scripts.build,'out','custom',stat?'Static export detected. Confirm basePath and asset URLs for Pages.':'Next.js server rendering needs a backend. Enable static export only if compatible.');}
  if(deps.astro){let conf='';for(const f of ['astro.config.mjs','astro.config.js','astro.config.ts'])conf+=await fs.readFile(path.join(root,f),'utf8').catch(()=>'');const server=/output\s*:\s*['"](?:server|hybrid)['"]/.test(conf);return project('Astro',!server&&!!scripts.build,'dist','astro',server?'Server-rendered Astro requires a backend.':'Static build detected.');}
  if(deps['@angular/core']||files.includes('angular.json')){const cfg=await json(path.join(root,'angular.json'));let output='dist';const projects=cfg.projects as Record<string,{architect?:{build?:{options?:{outputPath?:string|{base?:string;browser?:string}};builder?:string}}}>|undefined;const build=projects&&Object.values(projects)[0]?.architect?.build;const op=build?.options?.outputPath;if(typeof op==='string')output=op+(build?.builder?.includes(':application')?'/browser':'');else if(op?.base)output=op.base+'/'+(op.browser??'browser');return project('Angular',!!scripts.build && !deps['@angular/ssr'],output,'angular',deps['@angular/ssr']?'SSR detected; confirm a static build or use a backend host.':'Review the detected Angular output folder.');}
  if(deps['@sveltejs/kit'])return project('Svelte',!!deps['@sveltejs/adapter-static']&&!!scripts.build,'build','custom','SvelteKit requires adapter-static and the matching base path. Confirm configuration.');
  if(deps.vite)return project(deps.vue?'Vue':deps.react?'React':deps.svelte?'Svelte':'Vite',!!scripts.build,'dist','vite','Static Vite build detected; Pages base path is added automatically.');
  if(deps.react)return project('React',!!scripts.build&&!deps.express,'build','custom','Review build output and relative asset paths.');
  if(deps.vue)return project('Vue',!!scripts.build&&!deps.express,'dist','custom','Review Vue base path and output configuration.');
  if(deps.svelte)return project('Svelte',!!scripts.build,'dist','custom','Review base and output paths.');
  const backend:Framework|null=/\bflask\b/i.test(requirements)?'Flask':/\bfastapi\b/i.test(requirements)?'FastAPI':/\bdjango\b/i.test(requirements)||files.includes('manage.py')?'Django':files.some(f=>f.endsWith('.py'))?'Python':files.some(f=>f.endsWith('.php'))||files.includes('composer.json')?'PHP':files.includes('package.json')?'Node.js':null;
  if(files.includes('index.html')&&!backend)return {framework:'HTML / CSS / JS',static:true,reason:'Static HTML site.',manager:null,build:'',output:'.',base:'none',locked:true};
  return {framework:backend??'Unknown',static:false,reason:backend?'This project may need a backend server. GitHub Pages only serves static files.':'No compatible static entry point was detected.',manager:null,build:'',output:'.',base:'none',locked:false};
}
export function validRepo(name:string):boolean{return /^[A-Za-z0-9_.-]{1,100}$/.test(name)&&name!=='.'&&name!=='..'&&!name.endsWith('.git');}
export function validOwner(name:string):boolean{return /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(name);}
export function normalizeRemote(url:string):{owner:string;repo:string}|null{
  const m=/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([A-Za-z0-9-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/i.exec(url.trim());
  return m&&validOwner(m[1])&&validRepo(m[2])?{owner:m[1],repo:m[2]}:null;
}
export function validOutput(input:string):boolean{return input==='.'||/^[A-Za-z0-9_./-]+$/.test(input)&&!input.startsWith('/')&&!input.split('/').some(v=>!v||v==='.'||v==='..'||v==='.git'||v==='.github');}
export const DEFAULT_IGNORE=['# KiiiDeploy: local-only files','.env','.env.*','!.env.example','node_modules/','dist/','build/','out/','.next/','.astro/','.venv/','venv/','__pycache__/','*.sqlite','*.sqlite3','*.db','*.pem','*.p12','*.pfx','*.key','.DS_Store','Thumbs.db','.npmrc','credentials.json'].join('\n')+'\n';
const riskyPath=/(^|\/)(?:node_modules|\.git|\.venv|venv|__pycache__|\.next|\.astro|\.cache|\.aws|\.ssh|\.config\/gcloud)(?:\/|$)|(^|\/)(?:\.env(?:\.(?!example$).+)?|\.npmrc|\.netrc|credentials(?:\.json)?|service[-_]account[^/]*\.json|id_(?:rsa|ed25519)|secrets?\.(?:json|ya?ml))$|\.(?:pem|key|pfx|p12|sqlite3?|db)$/i;
export function pathFinding(rel:string):string|null{const p=rel.replace(/\\/g,'/');if(riskyPath.test(p))return 'Sensitive or generated filename';return null;}
const secretPatterns: [string,RegExp][]=[
 ['Private key',/-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/],
 ['GitHub access token',/\b(?:gh[pousr]_[A-Za-z0-9_]{25,}|github_pat_[A-Za-z0-9_]{25,})\b/],
 ['AWS access key',/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
 ['API access token',/\b(?:sk-[A-Za-z0-9_-]{24,}|xox[baprs]-[A-Za-z0-9-]{15,}|AIza[0-9A-Za-z_-]{35})\b/],
 ['Embedded database credential',/\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/[^\s:@/]+:[^\s@/]+@/i],
 ['Possible credential assignment',/(?:^|[\s,{])(?:["']?)(?:password|passwd|secret|api[_-]?key|access[_-]?token|client[_-]?secret|database[_-]?url|aws_secret_access_key)(?:["']?)\s*[:=]\s*["']?(?!\$\{|process\.env|os\.getenv|your[_-]|example|changeme|placeholder|<|\[)([A-Za-z0-9+/_=.!@%-]{10,})/im]
];
export function contentFinding(data:Buffer):string|null{
 if(data.includes(0))return null;
 const text=data.toString('utf8');for(const [label,regex] of secretPatterns)if(regex.test(text))return label;
 return null;
}
export type Finding={path:string;reason:string;tracked:boolean};
export const MAX_SCAN_BYTES=10*1024*1024;
export async function inspectFile(root:string,rel:string):Promise<string|null>{
  if(!rel||path.isAbsolute(rel)||rel.split(/[\\/]/).some(p=>p==='..'||p==='.git'))return 'Unsafe path';
  const named=pathFinding(rel);if(named)return named;
  try {const p=path.join(root,rel);const stat=await fs.lstat(p);if(stat.isSymbolicLink())return 'Symbolic link needs manual review';if(!stat.isFile())return 'Unsupported file';if(stat.size>MAX_SCAN_BYTES)return 'File exceeds 10 MB scan limit';return contentFinding(await fs.readFile(p));}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return null;return 'File could not be read';}
}
export async function walk(root:string,max:number):Promise<string[]>{
 const result:string[]=[];
 async function scan(dir:string){for(const ent of await fs.readdir(path.join(root,dir),{withFileTypes:true})){
   if(ent.name==='.git')continue;const rel=path.posix.join(dir,ent.name);
   if(ent.isDirectory()){if(pathFinding(rel+'/'))continue;await scan(rel);}
   else {result.push(rel);if(result.length>max)throw Error('Too many files to review safely. Narrow the workspace or increase the review limit.');}
 }}await scan('');return result;
}
export function suggestCommit(changes:{code:string;path:string}[]):string{
 if(!changes.length)return 'Update project';if(changes.every(x=>x.code.includes('?')||x.code.includes('A')))return 'Add project files';return 'Update '+(changes.length===1?path.basename(changes[0].path):changes.length+' project files');
}
export function fingerprint(data:Buffer|string):string{return createHash('sha256').update(data).digest('hex');}
