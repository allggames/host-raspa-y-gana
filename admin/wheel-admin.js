import {createClient} from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.4/+esm';

const db=createClient('https://ewfblytwbmzclygiwqcy.supabase.co','sb_publishable_DDDdcBd3TlGMkdrD0NSODw_0ENzS4C1');
const $=id=>document.getElementById(id);
let offset=0,records=[],working=false,totalRows=0,availableDays=[],selectedDay=todayArgentina(),searchTimer=null;
const pageSize=30;
function date(value){return value?new Intl.DateTimeFormat('es-AR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Argentina/Buenos_Aires'}).format(new Date(value)):'—';}
function todayArgentina(){
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
 const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));
 return p.year+'-'+p.month+'-'+p.day;
}
function dayLabel(iso){if(!iso)return 'TODAS LAS FECHAS';const [y,m,d]=iso.split('-');return d+'/'+m+'/'+y;}
function chooseDay(value){selectedDay=value;$('wheel-date').value=value;offset=0;refresh();}
function renderDays(){
 const select=$('wheel-days-select');
 select.replaceChildren();
 const placeholder=document.createElement('option');
 placeholder.value='';placeholder.textContent='Elegir fecha anterior…';
 select.append(placeholder);
 for(const day of availableDays){
  const option=document.createElement('option');
  option.value=day.day;
  option.textContent=dayLabel(day.day)+' · '+day.total+' participaciones';
  select.append(option);
 }
 select.value=availableDays.some(day=>day.day===selectedDay)?selectedDay:'';
}
function feedback(message){$('wheel-feedback').textContent=message;}
function remainingTime(expiresAt){
 const ms=Date.parse(expiresAt)-Date.now();
 if(!Number.isFinite(ms)||ms<=0)return 'CUPÓN VENCIDO';
 const secs=Math.ceil(ms/1000),days=Math.floor(secs/86400),hours=Math.floor(secs%86400/3600);
 const minutes=Math.floor(secs%3600/60),seconds=secs%60;
 const pad=value=>String(value).padStart(2,'0');
 return '⏳ Faltan '+days+'d '+pad(hours)+'h '+pad(minutes)+'m '+pad(seconds)+'s';
}
function updateCountdowns(){
 for(const timer of document.querySelectorAll('#wheel-list .wheel-countdown')){
  const value=remainingTime(timer.dataset.expires);
  timer.textContent=value;
  const expired=value==='CUPÓN VENCIDO';
  timer.style.color=expired?'#ff817b':'#ffcf55';
  const action=timer.closest('.pending-card')?.querySelector('.pending-deliver');
  if(expired&&action){action.disabled=true;action.textContent='CUPÓN VENCIDO';}
 }
}
setInterval(updateCountdowns,1000);
function el(tag,className,value){const node=document.createElement(tag);if(className)node.className=className;if(value!==undefined)node.textContent=value;return node;}

async function invoke(method,args={}){
 const {data,error}=await db.rpc(method,args);
 if(error)throw error;
 return data;
}
async function refresh(){
 if(working)return;
 working=true;$('wheel-refresh').disabled=true;feedback('Cargando participantes y premios...');
 try{
  const data=await invoke('host_wheel_admin_history',{p_day:selectedDay||null,p_search:$('wheel-filter').value.trim(),p_limit:pageSize,p_offset:offset});
  for(const k of ['players','total','pending','redeemed','expired'])$('wheel-'+k).textContent=Number(data[k]||0).toLocaleString('es-AR');
  records=Array.isArray(data.items)?data.items:[];totalRows=Number(data.total||0);availableDays=Array.isArray(data.days)?data.days:[];
  renderDays();render();
  feedback(totalRows?'Mostrando del '+(offset+1)+' al '+(offset+records.length)+' de '+totalRows+' registros del período seleccionado.':'No hay premios registrados para esta fecha o búsqueda.');
 }catch(error){feedback('No se pudo cargar la ruleta: '+error.message);}
 finally{working=false;$('wheel-refresh').disabled=false;}
}
function render(){
 const list=$('wheel-list');list.replaceChildren();
 for(const p of records){
  const card=el('article','pending-card');const details=el('div','pending-details');
  details.append(el('span','wheel-day-label',dayLabel(p.played_day)),el('strong','wheel-player',p.name+' · '+p.phone),el('strong','pending-prize',p.prize),el('span','pending-code','Código: '+p.claim_code),el('small','wheel-meta','Jugado: '+date(p.spun_at)));
  const expired=!p.redeemed_at&&new Date(p.expires_at).getTime()<=Date.now();
  details.append(el('small','wheel-meta',p.redeemed_at?'✅ Canjeado: '+date(p.redeemed_at):'Vence: '+date(p.expires_at)));
  if(!p.redeemed_at){
    const countdown=el('small','wheel-meta wheel-countdown',remainingTime(p.expires_at));
    countdown.dataset.expires=p.expires_at;
    countdown.style.cssText='font-weight:900;font-size:13px;font-variant-numeric:tabular-nums;margin-top:4px';
    details.append(countdown);
  }
  card.append(details);
  if(!p.redeemed_at&&!expired){
    const button=el('button','primary pending-deliver','MARCAR COMO ENTREGADO');button.type='button';
    button.addEventListener('click',()=>redeem(p,button));card.append(button);
  }
  list.append(card);
 }
 $('wheel-prev').hidden=offset===0;$('wheel-next').hidden=offset+records.length>=totalRows;
 $('wheel-page').textContent='Página '+(Math.floor(offset/pageSize)+1);
 updateCountdowns();
}
async function redeem(p,button){
 if(!confirm('¿Confirmás que HOST YA ENTREGÓ «'+p.prize+'» a '+p.name+'? Código: '+p.claim_code+'. Esta acción es definitiva.'))return;
 button.disabled=true;feedback('Registrando entrega...');
 try{
  const result=await invoke('host_wheel_admin_redeem',{p_claim_code:p.claim_code});
  if(!result?.ok)throw Error(result?.message||'No se pudo canjear.');
  feedback('✅ Premio canjeado y registrado.');await refresh();
 }catch(error){feedback('Error: '+error.message);button.disabled=false;}
}

let wheelStatusBusy=false;
async function loadWheelStatus(){
 const button=$('wheel-toggle');
 button.disabled=true;
 try{
  const data=await invoke('host_wheel_public_status');
  const enabled=data?.enabled===true;
  $('wheel-state').textContent=enabled?'🟢 RULETA ACTIVA':'🔴 RULETA DESACTIVADA';
  $('wheel-state').style.color=enabled?'#a7efae':'#ffb1a5';
  button.textContent=enabled?'DESACTIVAR RULETA':'ACTIVAR RULETA';
  button.dataset.enabled=String(enabled);
  $('wheel-switch-feedback').textContent=enabled?'Los clientes pueden participar.':'Los clientes verán el aviso de que hoy no está activa.';
 }catch(error){
  $('wheel-state').textContent='No pudimos consultar el estado';
  $('wheel-switch-feedback').textContent=error.message;
  button.dataset.enabled='unknown';
 }finally{button.disabled=button.dataset.enabled==='unknown';}
}
async function toggleWheel(){
 if(wheelStatusBusy)return;
 const button=$('wheel-toggle');
 const isEnabled=button.dataset.enabled==='true';
 if(!['true','false'].includes(button.dataset.enabled))return;
 if(!confirm(isEnabled?'¿Desactivar la ruleta ahora? Nadie podrá generar premios nuevos.':'¿Activar la ruleta ahora y permitir que los clientes participen?'))return;
 wheelStatusBusy=true;button.disabled=true;
 $('wheel-switch-feedback').textContent='Guardando el cambio...';
 try{
  await invoke('host_wheel_admin_set_status',{p_enabled:!isEnabled});
  await loadWheelStatus();
 }catch(error){$('wheel-switch-feedback').textContent='No se pudo cambiar el estado: '+error.message;button.disabled=false;}
 finally{wheelStatusBusy=false;}
}
$('wheel-toggle').addEventListener('click',toggleWheel);

function selectGame(game){
 $('scratch-dashboard').hidden=game!=='scratch';$('wheel-dashboard').hidden=game!=='wheel';
 $('tab-scratch').className=game==='scratch'?'primary':'secondary';$('tab-wheel').className=game==='wheel'?'primary':'secondary';
 $('tab-scratch').setAttribute('aria-pressed',String(game==='scratch'));$('tab-wheel').setAttribute('aria-pressed',String(game==='wheel'));
 if(game==='wheel'){refresh();loadWheelStatus();}
}
$('tab-scratch').addEventListener('click',()=>selectGame('scratch'));
$('tab-wheel').addEventListener('click',()=>selectGame('wheel'));
$('wheel-refresh').addEventListener('click',()=>{offset=0;refresh();});
$('wheel-date').value=selectedDay;
$('wheel-date').addEventListener('change',event=>chooseDay(event.target.value));
$('wheel-today').addEventListener('click',()=>chooseDay(todayArgentina()));
$('wheel-all').addEventListener('click',()=>chooseDay(''));
$('wheel-days-select').addEventListener('change',event=>{if(event.target.value)chooseDay(event.target.value);});
$('wheel-filter').addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{offset=0;refresh();},250);});
$('wheel-prev').addEventListener('click',()=>{offset=Math.max(0,offset-pageSize);refresh();});
$('wheel-next').addEventListener('click',()=>{offset+=pageSize;refresh();});
$('logout').addEventListener('click',()=>selectGame('scratch'));
