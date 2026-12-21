(() => {
 const vscode=acquireVsCodeApi();
 const el=id=>document.getElementById(id);
 const buttons=document.querySelectorAll('[data-action]');
 let state={};
 function send(action,extra={}){vscode.postMessage({action, ...extra});}
 function form(){return {owner:el('owner').value.trim(),repo:el('repo').value.trim(),description:el('description').value,visibility:el('visibility').value,branch:el('branch').value.trim(),connect:el('connect').checked,build:el('build').value.trim(),output:el('output').value.trim(),custom:el('custom').checked,auto:el('auto').checked};}
 for(const b of buttons)b.addEventListener('click',()=>send(b.dataset.action, ['publish','deploy','publishDeploy','update','retry'].includes(b.dataset.action)?{form:form()}:{}));
 el('projectSelect').addEventListener('click',()=>send('chooseProject'));
 el('copy').addEventListener('click',()=>send('copyUrl'));
 el('openRepo').addEventListener('click',()=>send('openRepo'));
 el('openSite').addEventListener('click',()=>send('openSite'));
 el('logs').addEventListener('click',()=>send('openLogs'));
 el('auto').addEventListener('change',()=>{el('autoHint').textContent=el('auto').checked?'Deploy approved pushes on this branch.':'Deploy only when requested from KiiiDeploy.'});
 function text(id,value){el(id).textContent=value??'';}
 function field(id,value,force){if(force||!el(id).dataset.edited)el(id).value=value??'';}
 for(const id of ['owner','repo','description','visibility','branch','build','output'])el(id).addEventListener('input',()=>{el(id).dataset.edited='1'});
 window.addEventListener('message',({data:m})=>{
  if(!m)return;if(m.type==='owner'){el('owner').value=m.value;el('owner').dataset.edited='1';return;}if(m.type!=='state')return;
  const prev=state.projectKey; state=m;const force=prev!==m.projectKey;
  if(force)for(const id of ['owner','repo','description','visibility','branch','build','output'])delete el(id).dataset.edited;
  text('account',m.account?.login?'@'+m.account.login:'Not connected');
  el('avatar').hidden=!m.account?.avatar;if(m.account?.avatar&&/^https:\/\/avatars\.githubusercontent\.com\//.test(m.account.avatar))el('avatar').src=m.account.avatar;else el('avatar').hidden=true;
  el('login').hidden=!!m.account;el('logout').hidden=!m.account;el('switch').hidden=!m.account;
  text('project',m.project||'Open a local project');text('framework',m.framework||'No workspace');text('compatibility',m.reason||'');
  text('trust',m.trusted?'':'Restricted Mode: trust your workspace to publish.');
  field('owner',m.defaults?.owner,force);field('repo',m.defaults?.repo,force);field('description',m.defaults?.description,force);field('visibility',m.defaults?.visibility||'private',force);field('branch',m.defaults?.branch,force);
  field('build',m.defaults?.build,force);field('output',m.defaults?.output||'.',force);if(force)el('auto').checked=m.defaults?.auto??true;
  text('status',m.status||'Not published');text('detail',m.detail||'');text('repoUrl',m.repoUrl||'');text('liveUrl',m.liveUrl||'');text('runInfo',m.runInfo||'');
  el('technical').textContent=m.technical||'';el('technicalBox').hidden=!m.technical;
  el('openRepo').disabled=!m.repoUrl;el('openSite').disabled=!m.liveUrl;el('copy').disabled=!m.liveUrl;el('logs').disabled=!m.logsUrl;
  el('retry').hidden=!m.retry;el('cancel').hidden=!m.busy;
  for(const b of ['publish','deploy','publishDeploy','update'])el(b).disabled=!!m.busy||!m.project||!m.trusted;
  text('historyLabel',m.history?.length?'Recent deployments':'No deployments yet');const list=el('history');list.replaceChildren();for(const item of m.history||[]){const li=document.createElement('li');const title=document.createElement('span');title.textContent=item.status+' · '+item.sha.slice(0,8);const sub=document.createElement('small');sub.textContent=new Date(item.at).toLocaleString();li.append(title,sub);list.append(li);}
 });
 send('ready');
})();
