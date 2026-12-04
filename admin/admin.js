import {createClient} from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.4/+esm";
import {requireHostAdminMfa} from "./admin-mfa.js";

const db=createClient("https://ewfblytwbmzclygiwqcy.supabase.co","sb_publishable_DDDdcBd3TlGMkdrD0NSODw_0ENzS4C1");
const $=id=>document.getElementById(id);
let current=null,busy=false,pendingOffset=0,pendingItems=[],pendingLoading=false,pendingHasMore=false,redeemedOffset=0,redeemedLoading=false,redeemedHasMore=false,expiredOffset=0,expiredLoading=false,expiredHasMore=false,activeScratchTab="pending";
const pageSize=15;
function chooseScratchTab(state){
 activeScratchTab=state;
 for(const tab of ["pending","redeemed","expired"]){
   const selected=tab===state;
   $("scratch-tab-"+tab).className=selected?"primary":"secondary";
   $("scratch-tab-"+tab).setAttribute("aria-pressed",String(selected));
   $(tab+"-section").hidden=!selected;
 }
 if(state==="pending")loadPending();
 else if(state==="redeemed")loadRedeemed();
 else loadExpired();
}

function remaining(expiresAt){
 if(!expiresAt)return "—";
 const ms=Date.parse(expiresAt)-Date.now();
 if(!Number.isFinite(ms)||ms<=0)return "VENCIDO";
 const total=Math.ceil(ms/1000);
 const d=Math.floor(total/86400);
 const h=Math.floor(total%86400/3600);
 const m=Math.floor(total%3600/60);
 const s=total%60;
 return "Vence en "+d+"d "+String(h).padStart(2,"0")+"h "+String(m).padStart(2,"0")+"m "+String(s).padStart(2,"0")+"s";
}
function isExpiredDate(expiresAt){
 return !!expiresAt&&Date.now()>=Date.parse(expiresAt);
}
function updateExpiryUI(){
 const field=$("result-countdown");
 if(current?.state==="redeemed")field.textContent="YA ENTREGADO";
 else field.textContent=current?.expires_at?remaining(current.expires_at):"—";
 field.dataset.expired=String(current?.state==="expired"||isExpiredDate(current?.expires_at)&&current?.state==="played");
 if(current?.state==="played"&&isExpiredDate(current.expires_at)){
   $("result-badge").textContent="VENCIDO";
   $("result-badge").dataset.status="expired";
 }
 if(current?.state==="played"&&isExpiredDate(current.expires_at))$("redeem").hidden=true;
 for(const tag of document.querySelectorAll(".pending-expiry")){
   const expired=isExpiredDate(tag.dataset.expires);
   tag.textContent=expired?"CUPÓN VENCIDO":remaining(tag.dataset.expires);
   tag.dataset.expired=String(expired);
   const button=tag.closest(".pending-card")?.querySelector(".pending-deliver");
   if(button){button.disabled=busy||expired;button.textContent=expired?"CUPÓN VENCIDO":"MARCAR COMO ENTREGADO";}
 }
}
setInterval(updateExpiryUI,1000);

function message(value,error=false){
  $("search-status").textContent=value;
  $("search-status").classList.toggle("error",!!error);
}
function formattedDate(value){
  return value?new Intl.DateTimeFormat("es-AR",{dateStyle:"short",timeStyle:"short",timeZone:"America/Argentina/Buenos_Aires"}).format(new Date(value)):"—";
}
async function invoke(name,args={}){
  const {data,error}=await db.rpc(name,args);
  if(error)throw error;
  return data;
}
function dashboardVisible(visible){
  $("dashboard").hidden=!visible;
  $("login").hidden=visible;
}
async function enter(){
  const {data:identity,error:identityError}=await db.auth.getUser();
  if(identityError||!identity?.user)throw Error("Tenés que iniciar sesión.");
  const {data:admin,error:adminError}=await db.from("admin_users").select("user_id").eq("user_id",identity.user.id).maybeSingle();
  if(adminError||!admin)throw Error("Esta cuenta no tiene permiso de administración HOST.");
  const verified=await requireHostAdminMfa(db);
  if(!verified)return;
  dashboardVisible(true);
  await Promise.all([refresh(),loadPending(),loadRedeemed(),loadExpired()]);
}
async function refresh(){
  try{
    const totals=await invoke("host_scratch_admin_overview");
    for(const key of ["total","ready","played","redeemed","expired"])$("stat-"+key).textContent=Number(totals[key]||0).toLocaleString("es-AR");
    for(const [tab,key] of [["pending","played"],["redeemed","redeemed"],["expired","expired"]])
      $("scratch-count-"+tab).textContent="("+Number(totals[key]||0).toLocaleString("es-AR")+")";
  }catch(err){message("Error al actualizar: "+err.message,true);}
}

async function loadPending(){
  if(pendingLoading)return;
  pendingLoading=true;
  $("pending-refresh").disabled=true;
  $("pending-status").textContent="Cargando premios pendientes...";
  try{
    const data=await invoke("host_scratch_admin_pending",{p_limit:pageSize+1,p_offset:pendingOffset});
    const rows=Array.isArray(data?.items)?data.items:[];
    pendingHasMore=rows.length>pageSize;
    pendingItems=rows.slice(0,pageSize);
    renderPending();
    $("pending-status").textContent=pendingItems.length
      ? "Mostrando "+(pendingOffset+1)+" a "+(pendingOffset+pendingItems.length)+" de los pendientes."
      : pendingOffset===0?"¡No hay premios pendientes de entrega!":"No hay más premios en esta página.";
  }catch(err){
    pendingItems=[];
    $("pending-list").replaceChildren();
    $("pending-status").textContent="No se pudo cargar la lista: "+err.message;
  }finally{
    pendingLoading=false;
    $("pending-refresh").disabled=false;
  }
}
function renderPending(){
  const list=$("pending-list");
  list.replaceChildren();
  const num=n=>String(n).padStart(6,"0");
  for(const p of pendingItems){
    const article=document.createElement("article");
    article.className="pending-card";
    const details=document.createElement("div");
    details.className="pending-details";
    const number=document.createElement("span");
    number.className="pending-number";
    number.textContent="TARJETA Nº "+num(p.serial);
    const prize=document.createElement("strong");
    prize.className="pending-prize";
    prize.textContent=p.prize;
    const code=document.createElement("span");
    code.className="pending-code";
    code.textContent="Código: "+p.claim_code;
    const date=document.createElement("small");
    date.className="pending-date";
    date.textContent="Jugado: "+formattedDate(p.scratched_at);
    const expiry=document.createElement("small");
    expiry.className="pending-expiry";
    expiry.dataset.expires=p.expires_at||"";
    expiry.textContent=p.state==="expired"?"CUPÓN VENCIDO":remaining(p.expires_at);
    expiry.dataset.expired=String(p.state==="expired"||isExpiredDate(p.expires_at));
    details.append(number,prize,code,date,expiry);
    const action=document.createElement("button");
    action.type="button";
    action.className="primary pending-deliver";
    action.textContent="MARCAR COMO ENTREGADO";
    action.disabled=busy||p.state==="expired"||isExpiredDate(p.expires_at);
    if(action.disabled&&!busy)action.textContent="CUPÓN VENCIDO";
    action.addEventListener("click",()=>deliver(p.claim_code,p.serial));
    article.append(details,action);
    list.append(article);
  }
  $("pending-prev").hidden=pendingOffset===0;
  $("pending-next").hidden=!pendingHasMore;
  $("pending-page").textContent="Página "+(Math.floor(pendingOffset/pageSize)+1);
  updateExpiryUI();
}

async function loadRedeemed(){
  if(redeemedLoading)return;
  redeemedLoading=true;
  $("redeemed-refresh").disabled=true;
  $("redeemed-status").textContent="Cargando premios canjeados...";
  try{
    const data=await invoke("host_scratch_admin_redeemed",{p_limit:pageSize+1,p_offset:redeemedOffset});
    const rows=Array.isArray(data?.items)?data.items:[];
    redeemedHasMore=rows.length>pageSize;
    const items=rows.slice(0,pageSize);
    const list=$("redeemed-list");
    list.replaceChildren();
    for(const p of items){
      const article=document.createElement("article");
      article.className="pending-card redeemed-card";
      const details=document.createElement("div");
      details.className="pending-details";
      const number=document.createElement("span");
      number.className="pending-number";
      number.textContent="TARJETA Nº "+String(p.serial).padStart(6,"0");
      const prize=document.createElement("strong");
      prize.className="pending-prize";
      prize.textContent=p.prize;
      const code=document.createElement("span");
      code.className="pending-code";
      code.textContent="Código: "+(p.claim_code||"—");
      const played=document.createElement("small");
      played.className="pending-date";
      played.textContent="Jugado: "+formattedDate(p.scratched_at);
      const delivered=document.createElement("small");
      delivered.className="redeemed-date";
      delivered.textContent="✅ Entregado: "+formattedDate(p.redeemed_at);
      details.append(number,prize,code,played,delivered);
      article.append(details);
      list.append(article);
    }
    $("redeemed-prev").hidden=redeemedOffset===0;
    $("redeemed-next").hidden=!redeemedHasMore;
    $("redeemed-page").textContent="Página "+(Math.floor(redeemedOffset/pageSize)+1);
    $("redeemed-status").textContent=items.length
      ?"Mostrando "+(redeemedOffset+1)+" a "+(redeemedOffset+items.length)+" de los canjes."
      :redeemedOffset===0?"Todavía no hay premios canjeados.":"No hay más canjes en esta página.";
  }catch(err){
    $("redeemed-list").replaceChildren();
    $("redeemed-status").textContent="No se pudo cargar el historial: "+err.message;
  }finally{
    redeemedLoading=false;
    $("redeemed-refresh").disabled=false;
  }
}

async function loadExpired(){
  if(expiredLoading)return;
  expiredLoading=true;
  $("expired-refresh").disabled=true;
  $("expired-status").textContent="Cargando premios vencidos...";
  try{
    const data=await invoke("host_scratch_admin_expired",{p_limit:pageSize+1,p_offset:expiredOffset});
    const rows=Array.isArray(data?.items)?data.items:[];
    expiredHasMore=rows.length>pageSize;
    const items=rows.slice(0,pageSize);
    const list=$("expired-list");list.replaceChildren();
    for(const p of items){
      const article=document.createElement("article");article.className="pending-card expired-card";
      const details=document.createElement("div");details.className="pending-details";
      for(const [tag,cls,value] of [
        ["span","pending-number","TARJETA Nº "+String(p.serial).padStart(6,"0")],
        ["strong","pending-prize",p.prize],
        ["span","pending-code","Código: "+(p.claim_code||"—")],
        ["small","pending-date","Jugado: "+formattedDate(p.scratched_at)],
        ["small","pending-date","Venció: "+formattedDate(p.expires_at)],
        ["strong","expired-label","CUPÓN VENCIDO"]]){
        const el=document.createElement(tag);el.className=cls;el.textContent=value;details.append(el);
      }
      article.append(details);list.append(article);
    }
    $("expired-prev").hidden=expiredOffset===0;
    $("expired-next").hidden=!expiredHasMore;
    $("expired-page").textContent="Página "+(Math.floor(expiredOffset/pageSize)+1);
    $("expired-status").textContent=items.length
      ?"Mostrando "+(expiredOffset+1)+" a "+(expiredOffset+items.length)+" de los vencidos."
      :expiredOffset===0?"No hay premios vencidos.":"No hay más vencidos en esta página.";
  }catch(err){
    $("expired-list").replaceChildren();
    $("expired-status").textContent="No se pudo cargar la lista: "+err.message;
  }finally{
    expiredLoading=false;$("expired-refresh").disabled=false;
  }
}

async function deliver(code,serial){
  if(busy||!code)return;
  const deadline=(pendingItems.find(p=>p.claim_code===code)||current)?.expires_at;
  if(isExpiredDate(deadline)){
    $("pending-status").textContent="CUPÓN VENCIDO: no se puede entregar.";
    updateExpiryUI();return;
  }
  if(!confirm("¿Confirmás que HOST YA ENTREGÓ el premio de la tarjeta Nº "+
    String(serial).padStart(6,"0")+"? Esta acción registra el canje definitivo."))return;
  busy=true;
  for(const button of document.querySelectorAll(".pending-deliver, #redeem"))button.disabled=true;
  $("pending-status").textContent="Confirmando entrega...";
  try{
    const result=await invoke("host_scratch_redeem",{p_claim_code:code});
    if(result.state!=="redeemed")throw Error(result.state==="expired"?"CUPÓN VENCIDO: pasaron los 7 días.":result.state==="invalid"?"Código no reconocido":"Esta tarjeta ya no está pendiente.");
    if(current?.claim_code===code)await lookup(code);
    await Promise.all([refresh(),loadRedeemed(),loadExpired()]);
    if(pendingOffset>0&&pendingItems.length===1)pendingOffset=Math.max(0,pendingOffset-pageSize);
    $("pending-status").textContent="✅ Premio entregado correctamente.";
  }catch(err){
    $("pending-status").textContent="No se pudo confirmar: "+err.message;
  }finally{
    busy=false;
    await loadPending();
    $("redeem").disabled=false;
  }
}

function render(item){
  current=item;
  const visible=item&&item.state!=="not_found";
  $("result").hidden=!visible;
  if(!visible)return;
  const status={ready:"DISPONIBLE",played:"JUGADA · PENDIENTE",redeemed:"YA ENTREGADA",expired:"CUPÓN VENCIDO"};
  $("result-badge").textContent=status[item.state]||item.state;
  $("result-badge").dataset.status=item.state;
  $("result-number").textContent="TARJETA Nº "+String(item.serial).padStart(6,"0");
  $("result-prize").textContent=item.prize||"—";
  $("result-code").textContent=item.claim_code||"Aún no jugada";
  $("result-played").textContent=formattedDate(item.scratched_at);
  $("result-redeemed").textContent=formattedDate(item.redeemed_at);
  $("result-expiry-date").textContent=formattedDate(item.expires_at);
  $("redeem").hidden=item.state!=="played"||!item.claim_code||isExpiredDate(item.expires_at);
  updateExpiryUI();
}
async function lookup(value){
  message("Buscando tarjeta...");
  $("result").hidden=true;
  try{
    const item=await invoke("host_scratch_admin_lookup",{p_search:value.trim()});
    if(item.state==="not_found"){current=null;message("No encontramos esa tarjeta o ese código.",true);return;}
    render(item);message("");
  }catch(err){current=null;message("No se pudo verificar: "+err.message,true);}
}
$("login-form").addEventListener("submit",async event=>{
  event.preventDefault();
  const submit=$("login-submit");submit.disabled=true;
  $("login-message").textContent="";
  const f=new FormData(event.currentTarget);
  try{
    const {error}=await db.auth.signInWithPassword({email:String(f.get("email")).trim(),password:String(f.get("password"))});
    if(error)throw error;
    await enter();
  }catch(err){
    $("login-message").textContent=err.message;
  }finally{submit.disabled=false;}
});
$("logout").addEventListener("click",async()=>{
  await db.auth.signOut();current=null;dashboardVisible(false);$("login-form").reset();render(null);
});
for(const tab of ["pending","redeemed","expired"]){
  $("scratch-tab-"+tab).addEventListener("click",()=>chooseScratchTab(tab));
}
$("expired-refresh").addEventListener("click",()=>{expiredOffset=0;loadExpired();});
$("expired-prev").addEventListener("click",()=>{expiredOffset=Math.max(0,expiredOffset-pageSize);loadExpired();});
$("expired-next").addEventListener("click",()=>{if(expiredHasMore){expiredOffset+=pageSize;loadExpired();}});
$("redeemed-refresh").addEventListener("click",()=>{redeemedOffset=0;loadRedeemed();});
$("redeemed-prev").addEventListener("click",()=>{redeemedOffset=Math.max(0,redeemedOffset-pageSize);loadRedeemed();});
$("redeemed-next").addEventListener("click",()=>{if(redeemedHasMore){redeemedOffset+=pageSize;loadRedeemed();}});
$("refresh").addEventListener("click",async()=>{await Promise.all([refresh(),loadPending(),loadRedeemed(),loadExpired()]);});
$("pending-refresh").addEventListener("click",()=>{pendingOffset=0;loadPending();});
$("pending-prev").addEventListener("click",()=>{pendingOffset=Math.max(0,pendingOffset-pageSize);loadPending();});
$("pending-next").addEventListener("click",()=>{if(pendingHasMore){pendingOffset+=pageSize;loadPending();}});
$("lookup-form").addEventListener("submit",async event=>{
  event.preventDefault();
  await lookup($("lookup-input").value);
});
$("redeem").addEventListener("click",()=>{
  if(current?.state==="played"&&current.claim_code)deliver(current.claim_code,current.serial);
});

(async()=>{
  const {data:{session}}=await db.auth.getSession();
  if(!session)return;
  try{await enter();}catch(err){$("login-message").textContent=err.message;dashboardVisible(false);}
})();

/* Navidad HOST: calendario compacto y editor individual. */
let christmasLoading=false,christmasGeneration=0,christmasSaving=false,christmasSelected=0,christmasRows=[],christmasDrafts=new Map();
function christmasToday(){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'numeric',day:'numeric'}).formatToParts(new Date()).map(x=>[x.type,x.value]));
 return +p.year===2026&&+p.month===12&&+p.day<=25?+p.day:0;
}
function selectChristmas(){
 for(const game of ['scratch','wheel','christmas']){
  $(game+'-dashboard').hidden=game!=='christmas';
  const tab=$('tab-'+game);tab.className=game==='christmas'?'primary':'secondary';tab.setAttribute('aria-pressed',String(game==='christmas'));
 }
 if(christmasDrafts.size||christmasSaving){renderChristmasCalendar();}else{loadChristmas();}
 loadChristmasSwitch();loadChristmasHistory();loadNavStats();
}
function leaveChristmas(){
 $('christmas-dashboard').hidden=true;$('tab-christmas').className='secondary';$('tab-christmas').setAttribute('aria-pressed','false');
 christmasGeneration++;christmasLoading=false;$('christmas-days').inert=false;$('christmas-refresh').disabled=christmasSaving;
}
function christmasNode(tag,cls,value){const el=document.createElement(tag);if(cls)el.className=cls;if(value!==undefined)el.textContent=value;return el;}
function renderChristmasCalendar(){
 if(!christmasRows.length)return;
 const root=$('christmas-days');let cal=$('christmas-calendar'),editor=$('christmas-editor');
 if(!cal||!editor){
  root.replaceChildren();
  const layout=christmasNode('div','christmas-layout');
  const calendarSide=christmasNode('div','christmas-calendar-side');
  const legend=christmasNode('div','christmas-legend');
  for(const [kind,label] of [['published','Habilitado'],['configured','Sin habilitar'],['empty','Sin premio']])legend.append(christmasNode('span','christmas-legend-'+kind,label));
  cal=christmasNode('div','christmas-calendar');cal.id='christmas-calendar';cal.setAttribute('aria-label','Calendario de diciembre 2026');
  editor=christmasNode('div','christmas-editor');editor.id='christmas-editor';
  calendarSide.append(legend,cal);layout.append(calendarSide,editor);root.append(layout);
 }
 const today=christmasToday();
 const configured=christmasRows.filter(x=>x.prize.trim()).length,published=christmasRows.filter(x=>x.published).length;
 $('christmas-status').textContent=configured+' de 25 configurados · '+published+' habilitados'+(christmasDrafts.size?' · '+christmasDrafts.size+' sin guardar':'');
 cal.replaceChildren();
 for(const day of ['LUN','MAR','MIÉ','JUE','VIE','SÁB','DOM'])cal.append(christmasNode('span','christmas-weekday',day));
 // El 1 de diciembre de 2026 cae martes.
 cal.append(christmasNode('span','christmas-calendar-blank'));
 for(const item of christmasRows){
  const state=item.published?'published':item.prize.trim()?'configured':'empty';
  const b=christmasNode('button','christmas-date '+state+(item.day===christmasSelected?' selected':'')+(item.day===today?' is-today':''));b.type='button';
  b.disabled=christmasSaving;b.setAttribute('aria-pressed',String(item.day===christmasSelected));
  const draft=christmasDrafts.has(item.day);
  const label=draft?'Sin guardar':item.published?'Habilitado':item.prize.trim()?'Sin habilitar':'Sin premio';
  b.setAttribute('aria-label','Día '+item.day+', '+label+(item.day===today?', hoy':''));
  b.append(christmasNode('strong','',String(item.day)),christmasNode('span','christmas-date-dot'+(draft?' draft':'')),christmasNode('small','',item.day===today?'HOY':draft?'EDITADO':state==='published'?'LISTO':state==='configured'?'BORRADOR':'—'));
  b.title=label+(item.prize?' · '+item.prize:'');
  b.onclick=()=>{if(christmasSaving)return;christmasSelected=item.day;renderChristmasCalendar();renderChristmasEditor();};
  cal.append(b);
 }
}
function renderChristmasEditor(){
 const item=christmasRows.find(x=>x.day===christmasSelected),editor=$('christmas-editor');if(!item||!editor)return;
 const draft=christmasDrafts.get(item.day)||item;
 editor.replaceChildren();
 const form=christmasNode('form','christmas-day');
 const heading=christmasNode('div','christmas-editor-heading');
 heading.append(christmasNode('h3','','DÍA '+item.day+' · DICIEMBRE'),christmasNode('span','christmas-editor-tag',item.day===christmasToday()?'HOY':item.day<christmasToday()?'FECHA PASADA':''));
 const prizeLabel=christmasNode('label','','Premio'),prize=document.createElement('input');
 prize.value=draft.prize;prize.maxLength=240;prize.placeholder='Ej.: 20% de descuento';prizeLabel.append(prize);
 const termsLabel=christmasNode('label','','Condiciones (opcional)'),terms=document.createElement('textarea');
 terms.value=draft.terms;terms.maxLength=500;terms.rows=5;terms.placeholder='Ej.: válido con una compra';termsLabel.append(terms);
 const pubLabel=christmasNode('label','christmas-publish'),pub=document.createElement('input');pub.type='checkbox';pub.checked=draft.published;
 pubLabel.append(pub,document.createTextNode('Habilitar este premio en su fecha'));
 const save=christmasNode('button','primary','GUARDAR DÍA '+item.day);save.type='submit';
 const feedback=christmasNode('p','feedback',christmasDrafts.has(item.day)?'Cambios sin guardar':item.published?'Premio habilitado':item.prize?'Premio configurado · sin habilitar':'Sin premio configurado');feedback.setAttribute('role','status');
 const buttons=christmasNode('div','christmas-editor-actions');
 const reset=christmasNode('button','secondary','Deshacer cambios');reset.type='button';reset.hidden=!christmasDrafts.has(item.day);
 buttons.append(save,reset);form.append(heading,prizeLabel,termsLabel,pubLabel,buttons,feedback);editor.append(form);
 function setBusy(v){for(const el of [prize,terms,pub,save,reset])el.disabled=v;}
 setBusy(christmasSaving);
 function values(){return {prize:prize.value,terms:terms.value,published:pub.checked};}
 function changed(){
  const v=values();if(v.prize===item.prize&&v.terms===item.terms&&v.published===item.published)christmasDrafts.delete(item.day);else christmasDrafts.set(item.day,v);
  reset.hidden=!christmasDrafts.has(item.day);feedback.textContent=reset.hidden?'Sin cambios':'Cambios sin guardar';renderChristmasCalendar();
 }
 for(const el of [prize,terms])el.addEventListener('input',changed);
 pub.addEventListener('change',changed);
 reset.onclick=()=>{christmasDrafts.delete(item.day);renderChristmasCalendar();renderChristmasEditor();};
 form.onsubmit=async e=>{
  e.preventDefault();if(christmasSaving)return;
  const payload={prize:prize.value.trim(),terms:terms.value.trim(),published:pub.checked};
  if(payload.published&&!payload.prize){feedback.textContent='Escribí un premio antes de habilitarlo.';return;}
  christmasSaving=true;setBusy(true);$('christmas-refresh').disabled=true;renderChristmasCalendar();feedback.textContent='Guardando...';
  const generation=christmasGeneration;
  try{
   const {data,error}=await db.from('host_christmas_days').update(payload).eq('day',item.day).select('day,prize,terms,published').single();
   if(error||!data)throw error||Error('No se guardó el día.');
   if(!christmasRows.includes(item))return;
   Object.assign(item,data);christmasDrafts.delete(item.day);prize.value=item.prize;terms.value=item.terms;pub.checked=item.published;reset.hidden=true;
   feedback.textContent='✓ Guardado correctamente';
  }catch(err){feedback.textContent='Error: '+err.message;}
  finally{christmasSaving=false;setBusy(false);$('christmas-refresh').disabled=christmasLoading;if(christmasRows.length)renderChristmasCalendar();}
 };
}
async function loadChristmas(){
 if(christmasLoading||christmasSaving||$('dashboard').hidden)return;
 const generation=++christmasGeneration;christmasLoading=true;$('christmas-refresh').disabled=true;$('christmas-days').inert=true;
 $('christmas-status').textContent='Cargando calendario...';
 try{
  const {data,error}=await db.from('host_christmas_days').select('day,prize,terms,published').order('day');
  if(generation!==christmasGeneration)return;
  if(error)throw error;if(!Array.isArray(data)||data.length!==25)throw Error('No se pudieron cargar los 25 días. Verificá tu acceso con doble factor.');
  christmasRows=data;christmasDrafts.clear();christmasSelected=christmasSelected||christmasToday()||1;
  renderChristmasCalendar();renderChristmasEditor();
 }catch(err){if(generation===christmasGeneration)$('christmas-status').textContent='No se pudo cargar: '+err.message;}
 finally{if(generation===christmasGeneration){christmasLoading=false;$('christmas-days').inert=false;$('christmas-refresh').disabled=false;}}
}
$('tab-christmas')?.addEventListener('click',selectChristmas);
$('christmas-refresh')?.addEventListener('click',()=>{if(!christmasDrafts.size||confirm('¿Actualizar? Se perderán los cambios sin guardar.'))loadChristmas();});
for(const id of ['tab-scratch','tab-wheel','logout'])$(id)?.addEventListener('click',()=>{if($('christmas-dashboard'))leaveChristmas();if(id==='logout'){christmasRows=[];christmasDrafts.clear();christmasSelected=0;$('christmas-days')?.replaceChildren();}});
window.addEventListener('beforeunload',event=>{if(christmasDrafts.size||christmasSaving){event.preventDefault();event.returnValue='';}});

let navHistoryPage=0,navHistoryRequest=0;
async function loadChristmasSwitch(){
 const b=$('nav-toggle');b.disabled=true;
 try{const {data,error}=await db.from('host_christmas_settings').select('enabled').eq('id',1).single();if(error)throw error;b.dataset.enabled=String(data.enabled);b.textContent=data.enabled?'DESACTIVAR NAVIDAD':'ACTIVAR NAVIDAD';$('nav-state').textContent=data.enabled?'PROMOCIÓN ACTIVA':'PROMOCIÓN DESACTIVADA';b.disabled=false;}
 catch(e){$('nav-state').textContent='Error: '+e.message;}
}
$('nav-toggle')?.addEventListener('click',async()=>{
 const b=$('nav-toggle'),enabled=b.dataset.enabled!=='true';
 if(!confirm(enabled?'¿Activar la emisión de premios configurados para Navidad?':'¿Pausar nuevos premios de Navidad?'))return;
 b.disabled=true;
 try{const {data,error}=await db.from('host_christmas_settings').update({enabled}).eq('id',1).select('enabled').single();if(error||!data)throw error||Error('No se guardó');await loadChristmasSwitch();}
 catch(e){$('nav-state').textContent='Error: '+e.message;b.disabled=false;}
});
async function loadChristmasHistory(){
 if($('dashboard').hidden)return;
 const seq=++navHistoryRequest,day=$('nav-history-day').value,filter=$('nav-history-search').value.trim(),state=$('nav-history-state').value;
 const now=new Date().toISOString();
 $('nav-history-feedback').textContent='Cargando...';
 try{
  let q=db.from('host_christmas_claims').select('day,phone,name,claim_code,prize,terms,claimed_at,expires_at,redeemed_at',{count:'exact'});
  if(day)q=q.eq('day',Number(day));
  if(state==='redeemed')q=q.not('redeemed_at','is',null);
  if(state==='pending')q=q.is('redeemed_at',null).gt('expires_at',now);
  if(state==='expired')q=q.is('redeemed_at',null).lte('expires_at',now);
  if(filter){const safe=filter.replace(/[^\p{L}\p{N} -]/gu,'');if(safe)q=q.or('name.ilike.%'+safe+'%,phone.ilike.%'+safe+'%,claim_code.ilike.%'+safe+'%');}
  const {data,error,count}=await q.order('claimed_at',{ascending:false}).range(navHistoryPage*20,navHistoryPage*20+19);
  if(seq!==navHistoryRequest||$('christmas-dashboard').hidden)return;
  if(error)throw error;
  const list=$('nav-history-list');list.replaceChildren();
  for(const p of data){
   const card=document.createElement('article');card.className='pending-card';const info=document.createElement('div');info.className='pending-details';
   const expired=Date.parse(p.expires_at)<=Date.now();
   for(const [tag,value] of [['strong','DÍA '+p.day+' · '+p.name],['span',p.phone],['strong',p.prize],['small',p.terms],['small','Código: '+p.claim_code],['small','Vence: '+formattedDate(p.expires_at)],['small',p.redeemed_at?'CANJEADO: '+formattedDate(p.redeemed_at):expired?'VENCIDO':'PENDIENTE']]){const el=document.createElement(tag);el.textContent=value;info.append(el);}
   card.append(info);
   if(!p.redeemed_at&&!expired){const btn=document.createElement('button');btn.className='primary';btn.textContent='MARCAR ENTREGADO';btn.onclick=async()=>{if(!confirm('¿Confirmás que ya entregaste '+p.prize+' a '+p.name+'?'))return;btn.disabled=true;try{const {data,error}=await db.rpc('host_christmas_redeem',{p_code:p.claim_code});if(error||data!==true)throw error||Error('El cupón ya no está disponible.');await loadChristmasHistory();loadNavStats();}catch(e){$('nav-history-feedback').textContent=e.message;btn.disabled=false;}};card.append(btn);}
   list.append(card);
  }
  $('nav-history-feedback').textContent=count+' registros · Página '+(navHistoryPage+1);
  $('nav-history-prev').disabled=navHistoryPage===0;$('nav-history-next').disabled=(navHistoryPage+1)*20>=count;
 }catch(e){if(seq===navHistoryRequest)$('nav-history-feedback').textContent='Error: '+e.message;}
}
if($('nav-history-day'))for(let i=1;i<=25;i++){const o=document.createElement('option');o.value=i;o.textContent='Día '+i;$('nav-history-day').append(o);}
for(const id of ['nav-history-day','nav-history-state'])$(id)?.addEventListener('change',()=>{navHistoryPage=0;loadChristmasHistory();});
$('nav-history-find')?.addEventListener('submit',e=>{e.preventDefault();navHistoryPage=0;loadChristmasHistory();});
$('nav-history-prev')?.addEventListener('click',()=>{navHistoryPage=Math.max(0,navHistoryPage-1);loadChristmasHistory();});
$('nav-history-next')?.addEventListener('click',()=>{navHistoryPage++;loadChristmasHistory();});
$('logout')?.addEventListener('click',()=>{navHistoryRequest++;$('nav-history-list')?.replaceChildren();});

async function loadNavStats(){
 const root=$('nav-stats');if(!root||$('dashboard').hidden)return;
 const day=$('nav-history-day').value,now=new Date().toISOString();
 try{
  const counts=await Promise.all(['total','pending','redeemed','expired'].map(async state=>{
   let q=db.from('host_christmas_claims').select('day',{count:'exact',head:true});
   if(day)q=q.eq('day',Number(day));
   if(state==='pending')q=q.is('redeemed_at',null).gt('expires_at',now);
   if(state==='redeemed')q=q.not('redeemed_at','is',null);
   if(state==='expired')q=q.is('redeemed_at',null).lte('expires_at',now);
   const {count,error}=await q;if(error)throw error;return [state,count];
  }));
  if($('dashboard').hidden||$('nav-history-day').value!==day)return;
  for(const [state,count] of counts)$('nav-stat-'+state).textContent=Number(count||0).toLocaleString('es-AR');
 }catch{for(const state of ['total','pending','redeemed','expired'])$('nav-stat-'+state).textContent='—';}
}
$('nav-history-day')?.addEventListener('change',loadNavStats);
$('nav-history-find')?.addEventListener('submit',loadNavStats);
