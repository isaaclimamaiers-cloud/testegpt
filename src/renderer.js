const $ = id => document.getElementById(id);
let account = null, versions = [], selected = null, busy = false;
function toast(msg){const t=$('toast');t.textContent=msg;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),5000)}
function log(msg){$('log').textContent += `\\n${msg}`;$('log').scrollTop=$('log').scrollHeight}
function setAccount(a){account=a;$('account-name').textContent=a?.name||'Nenhuma conta';$('account-type').textContent=a?.type==='elyby'?'Conta Ely.by':a?.type==='offline'?'Perfil offline':'Entre ou crie um perfil offline';$('session-name').textContent=a?`${a.name} (${a.type})`:'Nenhuma sessão ativa';$('avatar')?.replaceChildren(document.createTextNode(a?.name?.[0]?.toUpperCase()||'?'))}
function setPage(name){document.querySelectorAll('.page').forEach(p=>p.classList.toggle('show',p.id===name));document.querySelectorAll('.nav').forEach(b=>b.classList.toggle('active',b.dataset.page===name));$('page-title').textContent=({home:'Início',versions:'Versões',accounts:'Contas',settings:'Configurações'})[name]}
document.querySelectorAll('.nav').forEach(b=>b.onclick=()=>setPage(b.dataset.page));
$('go-accounts').onclick=()=>setPage('accounts');
function populate(select){select.innerHTML='';for(const v of versions){const o=document.createElement('option');o.value=v.id;o.textContent=v.id;select.appendChild(o)}if(selected)select.value=selected.id}
async function chooseVersion(id){
 selected=versions.find(v=>v.id===id);if(!selected)return;
 $('version-status').textContent=`Preparando ${id}...`; $('version-status-2').textContent=`Preparando ${id}...`;
 try{
  const r=await window.fox.installClient(selected);
  $('version-status').textContent=`${id}: cliente baixado. Dependências serão completadas ao iniciar.`;
  $('version-status-2').textContent=$('version-status').textContent;
  log(`Cliente oficial ${id} baixado.`);
 }catch(e){toast(e.message);log(`ERRO: ${e.message}`);$('version-status').textContent='Falha ao preparar a versão.'}
}
$('version-select').onchange=e=>chooseVersion(e.target.value);
$('version-select-2').onchange=e=>{ $('version-select').value=e.target.value; chooseVersion(e.target.value); };
$('offline-login').onclick=async()=>{try{const a=await window.fox.offlineLogin($('offline-name').value);setAccount(a);toast('Perfil offline criado.');}catch(e){toast(e.message)}};
$('ely-login').onclick=async()=>{try{const a=await window.fox.elyLogin({username:$('ely-user').value,password:$('ely-pass').value});$('ely-pass').value='';setAccount(a);toast('Login Ely.by concluído.');log(`Conta Ely.by conectada: ${a.name}`);}catch(e){toast(e.message);}};
$('logout').onclick=async()=>{await window.fox.logout();setAccount(null);toast('Token Ely.by removido.');};
$('play').onclick=async()=>{if(!selected){toast('Selecione uma versão primeiro.');return}if(!account){toast('Entre em uma conta ou crie um perfil offline.');setPage('accounts');return}try{const r=await window.fox.launch({version:selected.id,username:account.name,accountType:account.type,ram:$('ram').value,javaPath:$('java-path').value.trim()});toast(r.message);log(r.message);}catch(e){toast(e.message);log(`ERRO: ${e.message}`)}};
$('open-folder').onclick=()=>window.fox.openFolder();
window.fox.onLog(line=>log(line));
window.fox.onProgress(p=>{if(p?.task)log(`${p.task}: ${p.type||''} ${p.percent||''}`)});
(async()=>{try{versions=await window.fox.listVersions();populate($('version-select'));populate($('version-select-2'));const preferred=versions.find(v=>v.id==='1.20.1')||versions[0];if(preferred){$('version-select').value=preferred.id;$('version-select-2').value=preferred.id;await chooseVersion(preferred.id)}}catch(e){toast('Não foi possível carregar o catálogo: '+e.message);log(e.message)}})();
