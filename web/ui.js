import {t as tr,locale,translateDOM,languagePreference,setLanguagePreference} from './i18n.js';
document.documentElement.lang=locale;translateDOM();
document.documentElement.classList.toggle('desktop-app',new URL(location.href).searchParams.get('desktop')==='1');
document.documentElement.classList.toggle('desktop-mac',new URL(location.href).searchParams.get('desktop')==='1'&&new URL(location.href).searchParams.get('desktopPlatform')!=='win32');
import {DesktopIME} from './desktop-ime.js';
const $=id=>document.getElementById(id);
const el=(k,s)=>{const n=document.createElement(k);if(s!=null)n.textContent=s;return n;};
const appearanceOptions=[...document.querySelectorAll('input[name="appearance"]')];
function syncAppearance(){
  for(const option of appearanceOptions)option.checked=option.value===window.veyrunAppearance.preference;
}
for(const option of appearanceOptions)option.addEventListener('change',()=>{
  if(option.checked)window.veyrunAppearance.set(option.value);
});
window.addEventListener('veyrun:appearance',syncAppearance);syncAppearance();

function icon(name) {
  const ns='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(ns,'svg'),use=document.createElementNS(ns,'use');
  svg.setAttribute('class','ico');svg.setAttribute('aria-hidden','true');
  use.setAttribute('href','#i-'+name);svg.append(use);
  return svg;
}
// Keep a single popup open. Popovers can extend beyond the scrolling settings body.
let openPicker=null;
function makePicker(control,anchor,labelId,onSelect,{editable=false,searchLabel='',align='end',maxWidth=Infinity}={}) {
  const list=el('div');
  list.id=control.id+'-options';list.className='menu picker-menu';list.popover='manual';
  const results=searchLabel?el('div'):list;
  results.setAttribute('role','listbox');results.setAttribute('aria-labelledby',labelId);
  let search=null,empty=null;
  if(searchLabel){
    list.classList.add('picker-searchable');
    results.id=list.id+'-results';results.className='picker-results';
    search=el('input');search.type='search';search.placeholder=tr("搜索名称或模型 ID");search.autocomplete='off';
    search.setAttribute('role','combobox');search.setAttribute('aria-label',searchLabel);
    search.setAttribute('aria-controls',results.id);search.setAttribute('aria-expanded','true');search.setAttribute('aria-autocomplete','list');
    empty=el('p',tr("没有匹配的模型。"));empty.className='muted picker-empty';empty.setAttribute('role','status');empty.hidden=true;
    list.append(search,results,empty);
  }
  anchor.after(list);
  control.setAttribute('role','combobox');control.setAttribute('aria-controls',results.id);
  control.setAttribute('aria-expanded','false');
  if(editable)control.setAttribute('aria-autocomplete','list');
  let options=[],rows=[],active=-1,visible=false,source=[],selected='';
  const activeControl=search??control;
  function close(restoreFocus=false){
    if(!visible)return;
    visible=false;list.hidePopover();
    control.setAttribute('aria-expanded','false');activeControl.removeAttribute('aria-activedescendant');
    if(openPicker===picker)openPicker=null;
    if(restoreFocus&&search)control.focus({preventScroll:true});
  }
  function position(){
    if(!anchor.getClientRects().length){close();return;}
    const r=anchor.getBoundingClientRect(),pad=10,gap=5;
    const w=document.documentElement.clientWidth,h=document.documentElement.clientHeight;
    const width=Math.min(w-pad*2,maxWidth,Math.max(editable?r.width:r.width+26,editable?220:206));
    const below=h-r.bottom-pad-gap,above=r.top-pad-gap;
    const contentHeight=search?search.offsetHeight+results.scrollHeight+14+(empty.hidden?0:empty.offsetHeight):list.scrollHeight;
    const preferAbove=below<Math.min(contentHeight,232)&&above>below;
    const left=align==='start'?r.left:r.right-width;
    Object.assign(list.style,{width:width+'px',left:Math.min(w-width-pad,Math.max(pad,left))+'px',
      maxHeight:Math.min(252,Math.max(0,preferAbove?above:below))+'px',
      top:preferAbove?'auto':r.bottom+gap+'px',bottom:preferAbove?h-r.top+gap+'px':'auto'});
  }
  function highlight(i){
    if(!rows[i])i=-1;
    active=i;
    rows.forEach((row,j)=>row.classList.toggle('option-active',i===j));
    if(i<0){activeControl.removeAttribute('aria-activedescendant');return;}
    activeControl.setAttribute('aria-activedescendant',rows[i].id);
    const row=rows[i],top=row.offsetTop,bottom=top+row.offsetHeight;
    if(top<results.scrollTop)results.scrollTop=top;
    if(bottom>results.scrollTop+results.clientHeight)results.scrollTop=bottom-results.clientHeight;
  }
  function choose(i){
    const option=options[i];if(!option)return;
    close(true);onSelect(option.value);
  }
  function render(values,edge=0){
    const reset=!visible||values.length!==options.length||values.some((o,i)=>o.value!==options[i].value);
    options=values;
    if(reset){
      rows=options.map((option,i)=>{
        const row=el('div');row.className='picker-option';row.id=list.id+'-'+i;
        row.setAttribute('role','option');
        if(option.icon)row.append(icon(option.icon));
        const name=el('span',option.text);name.className='option-label';name.title=option.text;
        const tick=icon('check');tick.classList.add('option-check');
        row.append(name);
        if(option.caption){const meta=el('small',option.caption);meta.className='option-caption';row.append(meta);}
        row.append(tick);
        row.addEventListener('mousedown',e=>e.preventDefault());
        row.addEventListener('click',()=>choose(i));
        return row;
      });
      results.replaceChildren(...rows);
      results.scrollTop=0;
    }
    if(empty)empty.hidden=values.length>0;
    const selectedIndex=options.findIndex(o=>o.value===selected);
    rows.forEach((row,i)=>row.setAttribute('aria-selected',String(i===selectedIndex)));
    const opening=!visible;
    if(opening){
      list.showPopover();visible=true;openPicker=picker;control.setAttribute('aria-expanded','true');
    }
    position();
    if(reset)highlight(selectedIndex>=0?selectedIndex:edge<0?rows.length-1:editable&&!edge?-1:0);
    if(opening&&search)search.focus({preventScroll:true});
  }
  function show(values,current,edge=0){
    if(!values.length||control.disabled){close();return;}
    if(openPicker!==picker)openPicker?.close();
    if(search&&!visible)search.value='';
    source=values;selected=current;
    render(values,edge);
  }
  const picker={list,anchor,close,show,position,get visible(){return visible;},
    keys(e,open){
      if(e.isComposing)return;
      if(e.key==='Escape'&&visible){e.preventDefault();e.stopPropagation();close(true);return;}
      if(e.key==='Tab'){close(true);return;}
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){
        const delta=e.key==='ArrowDown'?1:-1;
        if(!visible)open(delta);
        else highlight(active<0?(delta>0?0:rows.length-1):Math.max(0,Math.min(rows.length-1,active+delta)));
        if(visible)e.preventDefault();
      }else if(visible&&e.key==='Enter'&&(active>=0||search)){
        e.preventDefault();choose(active);
      }else if(visible&&!editable&&!search&&['Home','End'].includes(e.key)){
        e.preventDefault();highlight(e.key==='Home'?0:rows.length-1);
      }
    }
  };
  if(search){
    search.addEventListener('input',()=>{
      const query=search.value.trim().toLowerCase();
      render(source.filter(option=>option.text.toLowerCase().includes(query)||option.value.toLowerCase().includes(query)));
    });
    search.addEventListener('keydown',e=>picker.keys(e,()=>{}));
  }
  return picker;
}
document.addEventListener('pointerdown',e=>{
  if(openPicker&&!openPicker.anchor.contains(e.target)&&!openPicker.list.contains(e.target))openPicker.close();
});
document.addEventListener('focusin',e=>{
  if(openPicker&&!openPicker.anchor.contains(e.target)&&!openPicker.list.contains(e.target))openPicker.close();
});
window.addEventListener('resize',()=>openPicker?.position());
for(const body of document.querySelectorAll('.dialog-body'))body.addEventListener('scroll',()=>openPicker?.close(),{passive:true});
const supportsPicker=typeof HTMLElement.prototype.showPopover==='function';
function enhanceSelect(select,labelId,options){
  if(!supportsPicker)return {sync(){},close(){},open(){
    if(select.disabled)return;
    select.focus();
    try{select.showPicker?.();}catch{}
  }};
  const button=el('button');button.type='button';button.id=select.id+'-picker';button.className='select-trigger';
  const token=el('span');token.id=button.id+'-value';token.className='select-value';
  const mark=el('span');mark.className='select-mark';
  const angle=icon('chevron');angle.classList.add('select-chevron');
  button.append(mark,token,angle);button.setAttribute('aria-labelledby',labelId+' '+token.id);
  select.hidden=true;select.after(button);
  const picker=makePicker(button,button,labelId,value=>{
    if(select.value===value)return;
    select.value=value;sync();select.dispatchEvent(new Event('change',{bubbles:true}));
  },options);
  function sync(){
    const option=select.selectedOptions[0];
    token.textContent=option?.text??'—';button.title=option?.text??'';
    const name=option?.dataset.icon;
    mark.hidden=!name;mark.replaceChildren(...(name?[icon(name)]:[]));
    button.disabled=select.disabled;
    if(button.disabled)picker.close();
  }
  function open(edge){
    picker.show(Array.from(select.options).filter(o=>!o.disabled).map(o=>({value:o.value,text:o.dataset.label??o.text,icon:o.dataset.icon,caption:o.dataset.caption})),select.value,edge);
  }
  button.addEventListener('click',()=>{
    button.focus();if(picker.visible)picker.close();else open(0);
  });
  button.addEventListener('keydown',e=>picker.keys(e,open));
  $(labelId).addEventListener('click',e=>{e.preventDefault();button.focus();});
  sync();return {sync,close:picker.close,open(){button.focus();open(0);}};
}
const resolutionPicker=enhanceSelect($('vmResolution'),'vmResolutionLabel');
const workspaceVM=$('workspaceVM'),workspaceVMPicker=enhanceSelect(workspaceVM,'workspaceVMSelectLabel',{align:'start',maxWidth:288});
const managedVM=$('vmInstance'),managedVMPicker=enhanceSelect(managedVM,'vmInstanceLabel',{align:'start'});
const languageSelect=$('languagePreference'),languagePicker=enhanceSelect(languageSelect,'languagePreferenceLabel');
languageSelect.value=languagePreference();languagePicker.sync();
languageSelect.addEventListener('change',()=>{
  setLanguagePreference(languageSelect.value);
  sessionStorage.setItem('veyrun.openSettings','general');location.reload();
});
window.addEventListener('languagechange',()=>{if(languagePreference()==='auto')location.reload();});
const modePicker=enhanceSelect($('modelMode'),'modelModeLabel');
const codexModelSelect=$('codexModel'),codexModelPicker=enhanceSelect(codexModelSelect,'codexModelLabel');
const cursorModelSelect=$('cursorModel'),cursorModelPicker=enhanceSelect(cursorModelSelect,'cursorModelLabel',{searchLabel:tr("搜索 Cursor 模型")});
const modelProviderSelect=$('modelProvider'),modelProviderPicker=enhanceSelect(modelProviderSelect,'modelProviderLabel');
const effortKeys=['none','minimal','low','medium','high','xhigh','max','ultra'];
const effortLabels={none:tr("关闭"),minimal:tr("极低"),low:tr("低"),medium:tr("中"),high:tr("高"),xhigh:tr("超高"),max:tr("最高"),ultra:'Ultra'};
const effortControls=Object.fromEntries(['api','codex','cursor'].map(mode=>{
  const select=$(mode+'Effort');
  return [mode,{select,picker:enhanceSelect(select,mode+'EffortLabel'),field:$(mode+'EffortField')}];
}));
const modelName=$('modelName'),modelOptions=$('modelOptions'),availableModels=$('availableModels');
let modelNames=[],modelOptionsRevision=0;
const modelPicker=supportsPicker?makePicker(modelName,modelName.parentElement,'modelNameLabel',value=>{
  modelName.value=value;
  modelName.dispatchEvent(new Event('change',{bubbles:true}));
},{editable:true}):null;
if(modelPicker){
  modelName.removeAttribute('list');
  modelOptions.hidden=false;
  modelOptions.setAttribute('aria-controls',modelPicker.list.id);
  function suggest(all=false,edge=0){
    const query=modelName.value.trim().toLowerCase();
    const names=all?modelNames:modelNames.filter(name=>name.toLowerCase().includes(query));
    modelPicker.show(names.map(text=>({text,value:text,icon:'model'})),modelName.value,edge);
  }
  modelName.addEventListener('input',()=>suggest());
  modelName.addEventListener('keydown',e=>modelPicker.keys(e,edge=>suggest(true,edge)));
  modelOptions.addEventListener('mousedown',e=>e.preventDefault());
  modelOptions.addEventListener('click',()=>{
    modelName.focus();
    if(modelPicker.visible){modelPicker.close();return;}
    if(modelNames.length){suggest(true);return;}
    void busy(modelOptions,async()=>{
      const out=$('testResult'),settings=readModelForm(),revision=modelOptionsRevision;
      const valid=()=>{
        const current=readModelForm();
        return settingsIs('model')&&revision===modelOptionsRevision&&modelSource==='api'&&
          ['mode','base','apiKey'].every(key=>current[key]===settings[key]);
      };
      showFeedback(out,tr("正在读取可用模型…"));
      try{
        const x=await api('model/test',{...settings,model:''});
        if(!valid())return;
        setModelNames(x.models??[]);
        out.hidden=modelNames.length>0;
        if(!modelNames.length)showFeedback(out,tr("服务没有返回可用模型，可以手动输入模型名。"));
        if(document.activeElement===modelName)suggest(true);
      }catch(e){if(valid())showFeedback(out,e.message,'error');}
    });
  });
}
function setModelNames(names=[]){
  modelOptionsRevision++;
  modelPicker?.close();
  modelNames=[...new Set(names)];
  availableModels.replaceChildren(...modelNames.map(x=>new Option(x,x)));
}
const client=sessionStorage.getItem('local-robot-client')??crypto.randomUUID();
sessionStorage.setItem('local-robot-client',client);
const desktopIME=new DesktopIME($('desktopInput'),$('display'),
  (vmId,text,signal)=>api('desktop',{op:'text',client,vmId,text},{signal}),
  message=>toast(message,'error'));
let state=null,selected='',rfb=null,connecting=false,vncState='',vncRetry=0,detailVersion=0;
let createdTaskId='';
let refreshRunning=false,refreshAgain=false,toastTimer,fileEventKey='',filesReady=false;
let outputPath='/home/robot/output',inboxPath='/home/robot/inbox';
let filePath=outputPath,fileItems=null,fileOffset=null,fileRequest=null;
const labels={queued:tr("排队中"),waiting_vm:tr("等待虚拟机"),running:tr("执行中"),retrying:tr("等待重试"),sleeping:tr("计划等待"),pausing:tr("正在暂停"),paused:tr("已暂停"),blocked:tr("遇到阻碍"),stalled:tr("检测到循环"),limit:tr("达到本轮步数"),done:tr("已完成"),cancelled:tr("已取消")};
const needsAssistance=task=>task.status==='blocked'&&task.fault_code==='USER_ACTION_REQUIRED';
const taskStatusLabel=task=>needsAssistance(task)?tr("等你协助"):labels[task.status]??task.status;
const kinds={system:tr("系统"),action:tr("动作"),result:tr("结果"),reasoning:tr("推理摘要"),screenshot:tr("截图"),error:tr("错误"),retry:tr("重试"),user:tr("补充说明"),compaction:tr("上下文"),recovery:tr("恢复")};
const fmt=new Intl.DateTimeFormat(locale,{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
const isSubscription=mode=>mode==='codex'||mode==='cursor';
const subscriptionName=mode=>mode==='cursor'?'Cursor':'Codex';
const subscriptionModelName=(mode,model)=>!model||model===(mode==='cursor'?'auto':'默认')?'Auto':model;
const modelText=s=>isSubscription(s.mode)?subscriptionName(s.mode)+' · '+subscriptionModelName(s.mode,s.model):s.model||(s.mode==='remote'?tr("选择远程模型"):tr("选择模型"));
const kindFor=s=>s==='done'?'good':['blocked','stalled','limit'].includes(s)?'warn':['running','retrying','sleeping','pausing'].includes(s)?'run-state':'';
const activeStatuses=['queued','waiting_vm','running','sleeping','retrying','pausing','paused'];
const taskModes={
  auto:{label:tr("自主任务"),badge:tr("自主"),start:tr("让"),end:tr("做什么？"),placeholder:tr("描述要自主完成的任务…"),send:tr("下达任务")},
  chat:{label:tr("聊天任务"),badge:tr("聊天"),start:tr("和"),end:tr("聊点什么？"),placeholder:tr("输入消息，开始聊天…"),send:tr("发送消息")}
};
const workspaceKey='robot-workspace-vm';
const threadKey=vmId=>'robot-thread:'+vmId;
const draftModeKey=vmId=>'robot-draft-mode:'+vmId;
const draftKey=(vmId,mode)=>'robot-draft:'+vmId+':'+mode;
let draftMode='';
let chatView=null;
function taskTitle(goal) {
  const text=goal.trim().replace(/\s+/g,' '), chars=Array.from(text);
  const stop=chars.findIndex((c,i)=>i>=9&&/[。！？；!?;]/.test(c));
  if(stop>=0&&stop<=42)return chars.slice(0,stop).join('');
  return chars.length>42?chars.slice(0,42).join('')+'…':text;
}
const app=$('app'), phone=matchMedia('(max-width: 660px)'), overlay=matchMedia('(max-width: 900px)');
const sidebarResize=$('sidebarResize'),sidebarWidthKey='robot-sidebar-width';
const sidebarMin=180,sidebarDefault=300,sidebarMax=420;
let sidebarWidth=sidebarDefault,preferredSidebarWidth=sidebarDefault,sidebarDrag=null;
try {
  const saved=Number(localStorage.getItem(sidebarWidthKey));
  if(saved>=sidebarMin&&saved<=sidebarMax)preferredSidebarWidth=saved;
} catch {}
let sidebarPreference,workspacePreference,workspaceTask,tab='desktop',openMenu=null;
let sidebarOpen=!phone.matches,workspaceOpen=false;
function sidebarLimit(){return Math.min(sidebarMax,innerWidth-(overlay.matches?340:635));}
function applySidebarWidth(value=preferredSidebarWidth){
  const max=Math.max(sidebarMin,sidebarLimit());
  sidebarWidth=Math.round(Math.max(sidebarMin,Math.min(max,value)));
  app.style.setProperty('--rail',sidebarWidth+'px');
  sidebarResize.setAttribute('aria-valuemin',sidebarMin);
  sidebarResize.setAttribute('aria-valuemax',max);
  sidebarResize.setAttribute('aria-valuenow',sidebarWidth);
  sidebarResize.setAttribute('aria-valuetext',sidebarWidth+tr(" 像素"));
}
function rememberSidebarWidth(value){
  preferredSidebarWidth=value;
  try {localStorage.setItem(sidebarWidthKey,String(value));} catch {}
}
function finishSidebarDrag(save=false){
  if(!sidebarDrag)return;
  const {id,width}=sidebarDrag;sidebarDrag=null;
  app.classList.remove('sidebar-resizing');
  if(save&&sidebarWidth!==width)rememberSidebarWidth(sidebarWidth);
  else applySidebarWidth();
  if(sidebarResize.hasPointerCapture(id))sidebarResize.releasePointerCapture(id);
}
sidebarResize.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0||sidebarDrag)return;
  sidebarDrag={id:e.pointerId,x:e.clientX,width:sidebarWidth};
  sidebarResize.setPointerCapture(e.pointerId);
  app.classList.add('sidebar-resizing');
});
sidebarResize.addEventListener('pointermove',e=>{
  if(sidebarDrag?.id===e.pointerId)applySidebarWidth(sidebarDrag.width+e.clientX-sidebarDrag.x);
});
for(const name of ['pointerup','pointercancel','lostpointercapture'])sidebarResize.addEventListener(name,e=>{
  if(sidebarDrag?.id===e.pointerId)finishSidebarDrag(name==='pointerup');
});
function resetSidebarWidth(){rememberSidebarWidth(sidebarDefault);applySidebarWidth();}
sidebarResize.addEventListener('dblclick',resetSidebarWidth);
sidebarResize.addEventListener('keydown',e=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
  e.preventDefault();
  const next=e.key==='Home'?sidebarMin:e.key==='End'?sidebarLimit():sidebarWidth+(e.key==='ArrowLeft'?-16:16);
  applySidebarWidth(next);rememberSidebarWidth(sidebarWidth);
});
window.addEventListener('resize',()=>{finishSidebarDrag();applySidebarWidth();});
const menuTriggers={newTaskMenu:'newTask'};
function menu(show) {
  for(const [target,button] of Object.entries(menuTriggers)){
    const active=target===show;
    $(target).hidden=!active;$(button).setAttribute('aria-expanded',String(active));
  }
  openMenu=show;
}
document.addEventListener('pointerdown',e=>{
  if(openMenu&&!$(menuTriggers[openMenu]).parentElement.contains(e.target))menu(null);
});
document.addEventListener('focusin',e=>{
  if(openMenu==='newTaskMenu'&&!$('newTaskWrap').contains(e.target))menu(null);
});
function arrange() {
  if(!sidebarOpen||phone.matches)finishSidebarDrag();
  if(phone.matches&&!sidebarOpen&&openMenu)menu(null);
  app.classList.toggle('sidebar-closed',!sidebarOpen);
  app.classList.toggle('workspace-closed',!workspaceOpen);
  const choice=$('workspaceVMChoice'),slot=$(sidebarOpen?'sidebarVMSlot':'topbarVMSlot');
  if(choice.parentElement!==slot){
    const active=document.activeElement;
    workspaceVMPicker.close();
    slot.append(choice);
    if(choice.contains(active))active.focus({preventScroll:true});
  }
  $('toggleSidebar').setAttribute('aria-expanded',String(sidebarOpen));
  if(!sidebarOpen&&document.activeElement===$('collapseSidebar'))$('toggleSidebar').focus();
  $('toggleSidebar').title=sidebarOpen?tr("收起任务栏"):tr("展开任务栏");
  $('toggleWorkspace').setAttribute('aria-expanded',String(workspaceOpen));
  $('paneScrim').hidden=!phone.matches||!sidebarOpen;
  $('mainPane').inert=phone.matches&&(sidebarOpen||workspaceOpen);
  if(workspaceOpen&&tab==='desktop')void view();
  if(workspaceOpen&&tab==='files'&&!fileItems&&!fileRequest)void loadFiles();
}
function setSidebar(value,focus=true) {
  const restoreFocus=!value&&$('sidebar').contains(document.activeElement);
  sidebarOpen=value;
  if(!phone.matches)sidebarPreference=value;
  if(value&&phone.matches)workspaceOpen=false;
  arrange();
  if(restoreFocus)$('toggleSidebar').focus();
  else if(focus&&phone.matches)(value?$('newTask'):$('toggleSidebar')).focus();
}
function setWorkspace(value,focus=true) {
  workspaceOpen=value;
  if(!overlay.matches)workspacePreference=value;
  if(value&&phone.matches)sidebarOpen=false;
  arrange();
  if(focus&&overlay.matches)(value?(tab==='desktop'?$('tabDesktop'):$('tabFiles')):$('toggleWorkspace')).focus();
}
$('toggleSidebar').addEventListener('click',()=>setSidebar(!sidebarOpen));
$('collapseSidebar').addEventListener('click',()=>setSidebar(false));
$('toggleWorkspace').addEventListener('click',()=>setWorkspace(!workspaceOpen));
$('closeWorkspace').addEventListener('click',()=>{setWorkspace(false);$('toggleWorkspace').focus();});
$('paneScrim').addEventListener('click',()=>setSidebar(false));
for(const media of [phone,overlay])media.addEventListener('change',()=>{
  sidebarOpen=phone.matches?false:(sidebarPreference??true);
  workspaceOpen=overlay.matches?false:(workspacePreference??Boolean(selected));
  arrange();
});
function selectTab(value,focus=false) {
  tab=value;
  const desktop=tab==='desktop';
  for(const [id,on] of [['tabDesktop',desktop],['tabFiles',!desktop]]){
    $(id).setAttribute('aria-selected',String(on));$(id).tabIndex=on?0:-1;
    if(on&&focus)$(id).focus();
  }
  $('desktopWindow').hidden=$('desktopActions').hidden=!desktop;
  $('filesPane').hidden=$('fileActions').hidden=desktop;
  if(desktop)void view();
  else if(!fileRequest&&(!fileItems||fileItems.length<=200))void loadFiles();
}
for(const [id,name] of [['tabDesktop','desktop'],['tabFiles','files']]){
  $(id).addEventListener('click',()=>selectTab(name));
  $(id).addEventListener('keydown',e=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    e.preventDefault();selectTab(e.key==='Home'?'desktop':e.key==='End'?'files':name==='desktop'?'files':'desktop',true);
  });
}
function chooseTask(id) {
  if(!workspaceVmId||id&&!workspaceTasks().some(t=>t.id===id))return;
  closeQuickModelPicker();
  selected=id;createdTaskId='';sessionStorage.setItem(threadKey(workspaceVmId),id);
  closeLibraryMenu();
  detailVersion++;menu(null);
  chatView=null;
  $('taskDetail').hidden=true;$('emptyThread').hidden=!!id;
  setChatLayout(false);
  if(state)render();
  $('mainPane').scrollTop=0;
  if(id)void loadDetail().catch(e=>toast(e.message,'error'));
}
async function api(url,data,options={}) {
  const req=data===undefined?options:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),...options};
  const res=await fetch('/api/'+url,req);
  const x=await res.json().catch(()=>({error:tr("本地服务返回无效数据")}));
  if(!res.ok)throw Object.assign(Error(tr(x.error??tr("操作失败"))),{rawMessage:x.error});
  return x;
}
function showFeedback(item,text,tone='neutral') {
  item.dataset.tone=tone;item.textContent=tr(text);item.hidden=false;
}
function toast(v,tone) {
  const item=$('toast');
  showFeedback(item,v,tone);
  if(item.showPopover && document.querySelector('dialog[open]')){
    item.setAttribute('popover','manual');
    if(!item.matches(':popover-open'))item.showPopover();
  }
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>{
    if(item.matches(':popover-open'))item.hidePopover();
    item.removeAttribute('popover');item.hidden=true;
  },5700);
}
function busy(button,fn){
  if(button.dataset.busy)return;
  button.dataset.busy='1';button.disabled=true;
  return Promise.resolve().then(fn).catch(e=>toast(e.message,'error')).finally(()=>{
    delete button.dataset.busy;button.disabled=false;if(state)render();
  });
}
function disabled(id,value){$(id).disabled=value||!!$(id).dataset.busy;}
function on(id,fn){$(id).addEventListener('click',()=>busy($(id),fn));}
function tag(id,text,kind='') {
  text=tr(text);
  const item=$(id);
  if(item.textContent!==text)item.textContent=text;
  if(item.dataset.kind===kind)return;
  for(const name of ['warn','bad','good','run-state'])item.classList.toggle(name,name===kind);
  item.dataset.kind=kind;
}
let workspaceVmId='',workspaceInitialized=false,viewGeneration=0;
const primaryVM=()=>state?.defaultVM??'default';
const vmEntry=id=>state?.vms?.find(v=>v.id===id);
const shownVM=()=>vmEntry(workspaceVmId);
const configuredVMs=()=>state?.vms??[];
const workspaceTasks=()=>workspaceVmId?state?.tasks.filter(t=>t.vm_id===workspaceVmId)??[]:[];
const workspaceGroups=()=>workspaceVmId?state?.taskGroups?.filter(g=>g.vm_id===workspaceVmId)??[]:[];
const workspaceName=vm=>vm?.builtin?tr(vm.name):vm?.name??'';
const vmAccess=v=>v?.sessionAccess??(v?.kind==='debian'?'control':'observe');
function syncVMPicker(select,picker,value,{placeholder=false}={}){
  const machines=configuredVMs();
  const key=JSON.stringify([placeholder,machines.map(v=>[v.id,v.name])]);
  if(select.dataset.key!==key){
    const options=machines.map(v=>{
      const option=new Option(workspaceName(v),v.id);
      option.dataset.icon='monitor';return option;
    });
    if(placeholder){
      const prompt=new Option(tr("选择虚拟机…"),'');
      prompt.disabled=true;prompt.dataset.icon='monitor';options.unshift(prompt);
    }
    picker.close();select.replaceChildren(...options);select.dataset.key=key;
  }
  select.value=value;select.disabled=!machines.length;picker.sync();
}
function resetWorkspaceTools(){
  detach();vncRetry=0;
  outputPath=shownVM()?.outputPath??'/home/robot/output';
  inboxPath=shownVM()?.inboxPath??'/home/robot/inbox';
  fileRequest?.abort();fileRequest=null;fileItems=null;fileOffset=null;filePath=outputPath;filesReady=false;
  $('fileList').removeAttribute('aria-busy');$('moreFiles').hidden=true;
  $('uploadReceipt').hidden=true;
  renderFilePath();showFilePathEditor(false);fileEmpty(shownVM()?tr("等待虚拟机"):tr("请先选择虚拟机"));
}
function restoreWorkspace(){
  workspaceInitialized=true;
  const saved=sessionStorage.getItem(workspaceKey);
  const legacyId=sessionStorage.getItem('robot-thread');
  const prior=state.tasks.find(t=>t.id===legacyId);
  const legacyDraftVm=sessionStorage.getItem('robot-draft-vm');
  if(saved===null){
    if(prior&&vmEntry(prior.vm_id))sessionStorage.setItem(threadKey(prior.vm_id),prior.id);
    if(vmEntry(legacyDraftVm)){
      const mode=sessionStorage.getItem('robot-draft-mode');
      if(Object.hasOwn(taskModes,mode)){
        const draft=sessionStorage.getItem('robot-draft:'+mode)??sessionStorage.getItem('robot-draft');
        if(draft!==null)sessionStorage.setItem(draftKey(legacyDraftVm,mode),draft);
        sessionStorage.setItem(draftModeKey(legacyDraftVm),mode);
      }
    }
  }
  selectWorkspace(saved??prior?.vm_id??legacyDraftVm??'',{renderNow:false});
}
function selectWorkspace(id,{renderNow=true}={}){
  const keepWorkspacePane=Boolean(workspaceVmId);
  workspaceVmId=vmEntry(id)?id:'';
  sessionStorage.setItem(workspaceKey,workspaceVmId);
  detailVersion++;chatView=null;createdTaskId='';
  const savedThread=workspaceVmId?sessionStorage.getItem(threadKey(workspaceVmId)):null;
  selected=workspaceTasks().some(t=>t.id===savedThread)?savedThread:'';
  if(keepWorkspacePane)workspaceTask=selected;
  const savedMode=workspaceVmId?sessionStorage.getItem(draftModeKey(workspaceVmId)):null;
  draftMode=Object.hasOwn(taskModes,savedMode)?savedMode:'';
  closeLibraryMenu();closeQuickModelPicker();menu(null);
  selectionMode=false;selectionOrigin='';historyPicks.clear();archivePicks.clear();
  $('historySearch').value=$('archiveSearch').value='';
  $('history').scrollTop=$('mainPane').scrollTop=$('taskDetail').scrollTop=0;
  $('taskDetail').hidden=true;setChatLayout(false);
  resetWorkspaceTools();renderDraft();
  if(renderNow){
    render();
    if(selected)void loadDetail().catch(e=>toast(e.message,'error'));
  }
}
workspaceVM.addEventListener('change',e=>{
  if(e.target.value!==workspaceVmId)selectWorkspace(e.target.value);
});
function showEmpty(){
  const vm=shownVM()?.status;
  if(!vm){
    $('empty').hidden=false;$('emptyButton').hidden=true;
    $('emptyTitle').textContent=tr("请先选择虚拟机");$('emptyHint').hidden=true;
    return;
  }
  $('empty').hidden=vm.running&&vncState==='connected';
  $('emptyButton').hidden=vm.running||vm.starting;
  $('emptyButton').textContent=vm.hasDisk?tr("打开虚拟机设置"):tr("配置虚拟机");
  $('emptyTitle').textContent=vm.error?tr("启动失败"):vm.running?(vncState==='failed'?tr("桌面连接断开"):(vm.ready||shownVM()?.kind!=='debian')?tr("正在连接桌面"):tr("虚拟机准备中")):vm.starting?tr("正在创建虚拟机"):tr("虚拟机未启动");
  const hint=vm.error||vm.setupText||'';
  $('emptyHint').textContent=hint;$('emptyHint').hidden=!hint;
}
function detach(){
  viewGeneration++;
  desktopIME.setTarget(null);
  const old=rfb;rfb=null;connecting=false;vncState='';
  if(old)old.disconnect();
  $('display').replaceChildren();
}
async function view(){
  if(!workspaceOpen||tab!=='desktop'||!shownVM()?.status.running||connecting||rfb||Date.now()<vncRetry)return;
  connecting=true;
  const generation=++viewGeneration, vmId=workspaceVmId;
  try {
    const {default:RFB}=await import('/novnc/core/rfb.js');
    if(generation!==viewGeneration)return;
    if(!workspaceOpen||tab!=='desktop'||!shownVM()?.status.running){connecting=false;return;}
    const next=new RFB($('display'),'ws://'+location.host+'/vnc?'+new URLSearchParams({vm:vmId}));
    rfb=next;next.scaleViewport=true;next.viewOnly=true;next.resizeSession=false;
    next.addEventListener('connect',()=>{
      if(rfb!==next)return;
      connecting=false;vncState='connected';render();
    });
    next.addEventListener('disconnect',()=>{
      if(rfb!==next)return;
      desktopIME.setTarget(null);
      rfb=null;connecting=false;vncState='failed';vncRetry=Date.now()+3200;showEmpty();
    });
    next.addEventListener('securityfailure',()=>{
      if(rfb!==next)return;
      vncState='failed';showEmpty();
    });
  } catch(e) {if(generation!==viewGeneration)return;connecting=false;vncState='failed';vncRetry=Date.now()+6500;showEmpty();console.warn(e);}
}
const displayTaskTitle=t=>t.title||taskTitle(t.goal);
const archiveDate=new Intl.DateTimeFormat(locale,{dateStyle:'medium'});
let selectionMode=false,selectionOrigin='',libraryMenu=null,libraryAction=null;
const historyPicks=new Set(),archivePicks=new Set();
let collapsedGroups=new Set();
try{collapsedGroups=new Set(JSON.parse(localStorage.getItem('robot-collapsed-groups')??'[]'));}catch{}
function matchesTask(task,query,groupName){
  return !query||[task.title,task.goal,groupName].some(value=>value?.toLowerCase().includes(query));
}
function cannotFileTask(task,op){
  if(vmEntry(task.vm_id)?.activeTask===task.id||activeStatuses.includes(task.status)&&task.status!=='paused')return true;
  return Boolean(task.has_pending&&task.status!=='cancelled'&&!(op==='archive'&&task.status==='paused'));
}
function taskCheckbox(t){
  const input=el('input');input.type='checkbox';input.className='library-check';
  input.dataset.pick=t.id;input.setAttribute('aria-label',tr("勾选：")+displayTaskTitle(t));return input;
}
function setSelectionMode(value,id){
  selectionMode=value;
  if(!value)historyPicks.clear();
  else if(id){selectionOrigin=id;historyPicks.add(id);setSidebar(true,false);}
  closeLibraryMenu();renderLibrary();
  if(value){
    ($('history').querySelector('input[data-pick="'+CSS.escape(id)+'"]')??$('historyBatchDone')).focus({preventScroll:true});
  }else{
    const origin=$('history').querySelector('[data-menu-type="task"][data-id="'+CSS.escape(selectionOrigin)+'"]');
    (origin??$('historySearch')).focus({preventScroll:true});
    selectionOrigin='';
  }
}
function renderChecks(container,picks){
  const checkboxes=[...container.querySelectorAll('input[data-pick]')];
  for(const input of checkboxes){
    input.checked=picks.has(input.dataset.pick);
    input.parentElement.dataset.checked=String(input.checked);
  }
  return checkboxes;
}
function syncSelection(container,picks,allowed,allId,countId){
  const byId=new Map(allowed.map(t=>[t.id,t]));
  for(const id of picks)if(!byId.has(id))picks.delete(id);
  const boxes=renderChecks(container,picks),all=boxes.length>0&&boxes.every(box=>box.checked);
  const count=picks.size,offscreen=count-boxes.filter(box=>box.checked).length;
  const countLabel=tr("已选 ")+count+tr(" 条")+(offscreen?'（'+offscreen+tr(" 条未显示）"):'');
  if($(countId).textContent!==countLabel)$(countId).textContent=countLabel;
  $(allId).disabled=!boxes.length;$(allId).textContent=all?tr("取消全选"):tr("全选");
  return Array.from(picks,id=>byId.get(id));
}
function libraryMore(type,id,name){
  const more=el('button');more.type='button';more.className='icon-button history-more';
  more.dataset.menuType=type;more.dataset.id=id;more.setAttribute('aria-controls',type==='task'?'taskMenu':'groupMenu');
  more.setAttribute('aria-haspopup','menu');
  more.setAttribute('aria-expanded','false');more.setAttribute('aria-label',(type==='task'?tr("会话操作："):tr("分组操作："))+name);
  more.append(icon('more'));return more;
}
function renderLibrary(){
  if(!state)return;
  const history=$('history'),query=$('historySearch').value.trim().toLowerCase(),groups=workspaceGroups();
  const byGroup=new Map(groups.map(g=>[g.id,g]));
  const allowed=workspaceTasks().filter(t=>!t.archived_at);
  const tasks=allowed.filter(t=>matchesTask(t,query,byGroup.get(t.group_id)?.name));
  $('historyBatch').hidden=!selectionMode;
  $('createGroup').hidden=selectionMode||!workspaceVmId;
  disabled('historySearch',!workspaceVmId);
  const key=JSON.stringify([workspaceVmId,selectionMode,query,query?'':Array.from(collapsedGroups),groups.map(g=>[g.id,g.name]),
    tasks.map(t=>[t.id,t.mode,t.title,t.group_id,taskStatusLabel(t)])]);
  if(history.dataset.key!==key){
    history.dataset.key=key;
    const focused=history.contains(document.activeElement)?document.activeElement:null;
    const keys=['task','menuType','id','toggleGroup','pick'];
    const match=focused?keys.map(k=>focused.dataset[k]):null;
    if(libraryMenu?.trigger.closest('#history'))closeLibraryMenu();
    const makeTask=t=>{
      const entry=el('div'),row=el('button'),dot=el('span'),name=displayTaskTitle(t),status=taskStatusLabel(t);
      const mode=t.mode==='auto'?'auto':'chat',type=taskModes[mode];
      const badge=el('span',type.badge),title=el('span',name);
      entry.className='history-entry';row.type='button';row.className='task-row';row.dataset.task=t.id;
      row.title=type.label+' · '+name+' · '+status;row.setAttribute('aria-label',row.title);
      dot.className='row-dot '+kindFor(t.status);dot.setAttribute('aria-hidden','true');
      badge.className='task-row-mode';badge.dataset.mode=mode;
      title.className='task-row-title';row.append(dot,badge,title);
      if(selectionMode){row.tabIndex=-1;entry.append(taskCheckbox(t),row);}
      else entry.append(row,libraryMore('task',t.id,name));
      return entry;
    };
    const grouped=new Map(),ungrouped=[];
    for(const t of tasks){
      if(!byGroup.has(t.group_id))ungrouped.push(t);
      else if(grouped.has(t.group_id))grouped.get(t.group_id).push(t);
      else grouped.set(t.group_id,[t]);
    }
    const options=[];
    const makeGroup=(g,rows)=>{
      const group=el('section'),header=el('div'),toggle=el('button'),list=el('div'),id=g?.id??'';
      const expanded=Boolean(query)||!collapsedGroups.has(id);
      group.className='history-group';if(id)group.dataset.group=id;
      header.className='history-group-header';
      toggle.className='history-group-heading';toggle.type='button';toggle.dataset.toggleGroup=id;
      list.id='history-group-'+(id||'unsorted');
      toggle.setAttribute('aria-expanded',String(expanded));toggle.setAttribute('aria-controls',list.id);
      toggle.append(icon('chevron'),el('span',g?.name??tr("未分组")));
      header.append(toggle);if(id&&!selectionMode)header.append(libraryMore('group',id,g.name));
      list.hidden=!expanded;
      if(expanded){
        if(rows.length)list.append(...rows.map(makeTask));
        else{const empty=el('p',tr("暂无会话"));empty.className='empty-list history-group-empty';list.append(empty);}
      }
      group.append(header,list);return group;
    };
    for(const g of groups){
      const rows=grouped.get(g.id)??[];
      if(rows.length||!query)options.push(makeGroup(g,rows));
    }
    if(ungrouped.length){
      if(options.length)options.push(makeGroup(null,ungrouped));
      else options.push(...ungrouped.map(makeTask));
    }
    if(!options.length){const empty=el('p',query?tr("没有匹配的会话"):workspaceVmId?tr("这台虚拟机还没有会话"):tr("选择虚拟机后查看会话"));empty.className='empty-list';options.push(empty);}
    history.replaceChildren(...options);
    if(match){
      [...history.querySelectorAll('button,input')].find(b=>match.every((v,i)=>v===b.dataset[keys[i]]))?.focus({preventScroll:true});
    }
  }
  for(const row of history.querySelectorAll('.task-row'))row.setAttribute('aria-current',String(row.dataset.task===selected));
  if(selectionMode){
    const picks=syncSelection(history,historyPicks,allowed,'historySelectAll','historySelected');
    const noArchive=picks.some(t=>cannotFileTask(t,'archive')),noDelete=picks.some(t=>cannotFileTask(t,'delete'));
    disabled('historyBatchArchive',!picks.length||noArchive);
    disabled('historyBatchMove',!picks.length);
    disabled('historyBatchDelete',!picks.length||noDelete);
    $('historyBatchHint').hidden=!(noArchive||noDelete);
  }
  syncLibraryMenu();
}
function renderArchived(){
  if(!state||!settingsIs('sessions'))return;
  const list=$('archivedSessions'),query=$('archiveSearch').value.trim().toLowerCase();
  const groupNames=new Map(workspaceGroups().map(g=>[g.id,g.name]));
  const allowed=workspaceTasks().filter(t=>t.archived_at);
  const tasks=allowed.filter(t=>matchesTask(t,query,groupNames.get(t.group_id))).sort((a,b)=>b.archived_at.localeCompare(a.archived_at));
  const key=JSON.stringify([workspaceVmId,query,tasks.map(t=>[t.id,t.title,t.group_id,groupNames.get(t.group_id),t.archived_at])]);
  $('archiveSearch').disabled=!workspaceVmId;
  $('archiveSelectAll').hidden=!tasks.length;
  $('archiveScope').textContent=workspaceVmId?tr("当前虚拟机：")+workspaceName(shownVM()):tr("请先在会话页面顶部选择虚拟机。");
  $('archiveHeading').textContent=tr("已归档")+(allowed.length?' · '+allowed.length:'');
  if(list.dataset.key!==key){
    list.dataset.key=key;
    const rows=tasks.map(t=>{
      const row=el('div'),open=el('button'),restore=el('button',tr("恢复")),name=displayTaskTitle(t);
      row.className='archive-row';open.type=restore.type='button';
      open.className='archive-open';open.dataset.openArchive=t.id;open.title=name;
      const date=archiveDate.format(new Date(t.archived_at)),meta=[taskModes[t.mode]?.label,groupNames.get(t.group_id),date].filter(Boolean);
      open.append(el('span',name),el('small',meta.join(' · ')));
      restore.dataset.restoreArchive=t.id;restore.className='secondary';restore.setAttribute('aria-label',tr("恢复：")+name);
      row.append(taskCheckbox(t),open,restore);return row;
    });
    if(!rows.length&&workspaceVmId){const empty=el('p',query?tr("没有找到匹配的归档会话。"):tr("暂无归档会话。"));empty.className='empty-list';rows.push(empty);}
    list.replaceChildren(...rows);
  }
  const picks=syncSelection(list,archivePicks,allowed,'archiveSelectAll','archiveSelected');
  $('archiveBatch').hidden=!picks.length;
  const blocked=picks.some(t=>cannotFileTask(t,'delete'));
  disabled('archiveBatchDelete',blocked);
  $('archiveBatchHint').hidden=!blocked;
}
function closeLibraryMenu(focus=false){
  if(!libraryMenu)return;
  const {panel,trigger}=libraryMenu;libraryMenu=null;
  if(panel.hidePopover)panel.hidePopover();
  panel.hidden=true;trigger.setAttribute('aria-expanded','false');
  if(focus&&trigger.isConnected)trigger.focus({preventScroll:true});
}
const libraryMenuItems=panel=>Array.from(panel.querySelectorAll('button:not([hidden]):not(:disabled)'));
function placeLibraryMenu(){
  if(!libraryMenu)return;
  const {panel,trigger}=libraryMenu;
  if(!trigger.getClientRects().length){closeLibraryMenu();return;}
  const rect=trigger.getBoundingClientRect(),viewport=window.visualViewport;
  const edge=8,gap=4;
  const left=(viewport?.offsetLeft??0)+edge,top=(viewport?.offsetTop??0)+edge;
  const right=left+(viewport?.width??document.documentElement.clientWidth)-edge*2;
  const bottom=top+(viewport?.height??document.documentElement.clientHeight)-edge*2;
  const scrollport=trigger.closest('#history,#taskDetail')?.getBoundingClientRect();
  if(rect.bottom<Math.max(top,scrollport?.top??top)||rect.top>Math.min(bottom,scrollport?.bottom??bottom)||
    rect.right<left||rect.left>right){closeLibraryMenu();return;}
  panel.style.setProperty('--library-menu-width',Math.max(0,right-left)+'px');
  const required=panel.scrollHeight+panel.offsetHeight-panel.clientHeight;
  const below=Math.max(0,bottom-rect.bottom-gap),above=Math.max(0,rect.top-top-gap);
  const opensDown=required<=below||below>=above;
  panel.style.maxBlockSize=(opensDown?below:above)+'px';
  const {offsetWidth:w,offsetHeight:h}=panel;
  panel.style.left=Math.max(left,Math.min(right-w,rect.right-w))+'px';
  panel.style.top=Math.max(top,Math.min(bottom-h,opensDown?rect.bottom+gap:rect.top-gap-h))+'px';
}
function syncLibraryMenu(){
  if(!libraryMenu)return;
  const {type,id,panel,trigger}=libraryMenu;
  const item=(type==='task'?workspaceTasks():workspaceGroups()).find(t=>t.id===id);
  if(!item||!trigger.isConnected||!trigger.getClientRects().length){closeLibraryMenu();return;}
  if(type==='task'){
    const archive=panel.querySelector('[data-library="archive"]'),del=panel.querySelector('[data-library="delete"]');
    $('archiveActionLabel').textContent=item.archived_at?tr("取消归档"):tr("归档");
    archive.disabled=!item.archived_at&&cannotFileTask(item,'archive');
    del.disabled=cannotFileTask(item,'delete');
    archive.title=archive.disabled?tr("先暂停或取消执行，再归档。"):'';
    del.title=del.disabled?tr("先取消执行并处理排队消息，再删除。"):'';
    panel.querySelector('[data-library="select"]').hidden=Boolean(item.archived_at)||selectionMode;
    panel.querySelector('[data-library="cancel"]').hidden=Boolean(item.archived_at)||['cancelled','pausing'].includes(item.status)||(item.status==='done'&&!item.has_pending);
  }
  placeLibraryMenu();
}
function openLibraryMenu(trigger,type,id,last=false){
  if(libraryMenu?.trigger===trigger){closeLibraryMenu(true);return;}
  closeLibraryMenu();menu(null);closeQuickModelPicker();
  const panel=$(type==='task'?'taskMenu':'groupMenu');
  libraryMenu={trigger,type,id,panel};panel.hidden=false;trigger.setAttribute('aria-expanded','true');
  panel.scrollTop=0;panel.style.maxBlockSize='';
  panel.showPopover?.();
  syncLibraryMenu();
  if(libraryMenu)libraryMenuItems(panel).at(last?-1:0)?.focus({preventScroll:true});
}
document.addEventListener('pointerdown',e=>{
  if(libraryMenu&&!libraryMenu.panel.contains(e.target)&&!libraryMenu.trigger.contains(e.target))closeLibraryMenu();
});
document.addEventListener('keydown',e=>{
  if(!['ArrowDown','ArrowUp'].includes(e.key))return;
  const trigger=e.target.closest('#taskMenuButton, .history-more');
  if(!trigger)return;
  e.preventDefault();
  openLibraryMenu(trigger,trigger.dataset.menuType??'task',trigger.dataset.id??selected,e.key==='ArrowUp');
});
document.addEventListener('focusin',e=>{
  if(libraryMenu&&!libraryMenu.panel.contains(e.target)&&libraryMenu.trigger!==e.target)closeLibraryMenu();
});
window.addEventListener('scroll',e=>{
  if(libraryMenu&&e.target!==libraryMenu.panel)placeLibraryMenu();
},{capture:true,passive:true});
window.addEventListener('resize',placeLibraryMenu);
window.visualViewport?.addEventListener('resize',placeLibraryMenu);
window.visualViewport?.addEventListener('scroll',placeLibraryMenu);
function showLibraryDialog(type,op,item){
  const group=type==='group',name=item?(group?item.name:displayTaskTitle(item)):'';
  libraryAction={type,op,item,vmId:workspaceVmId};
  const isName=['rename','create'].includes(op),isMove=op==='move',isDestructive=['delete','cancel'].includes(op);
  $('libraryDialogTitle').textContent=op==='rename'?(group?tr("重命名分组"):tr("重命名会话")):op==='create'?tr("新建分组"):isMove?tr("移到分组"):op==='cancel'?tr("取消执行？"):group?tr("删除分组？"):tr("删除会话？");
  $('libraryDialogHint').textContent=isName||isMove?'':name;
  $('libraryNameField').hidden=!isName;$('libraryGroupField').hidden=!isMove;
  $('libraryNameLabel').textContent=group?tr("分组名称"):tr("会话名称");
  const input=$('libraryName');input.value=op==='rename'?(group?item.name:item.title||displayTaskTitle(item)):'';
  input.maxLength=group?48:120;input.required=isName;
  const select=$('libraryGroup');
  select.replaceChildren(new Option(tr("未分组"),''),...workspaceGroups().map(g=>new Option(g.name,g.id)));
  if(isMove)select.value=item.group_id??'';
  $('libraryPrompt').textContent=op==='cancel'?tr("已经执行的操作不会撤销。"):op==='delete'?(group?tr("分组内的会话将移回「未分组」。"):tr("将永久删除此会话、消息和思考过程。虚拟机中的文件会保留。")):'';
  $('libraryError').hidden=true;
  const confirm=$('libraryConfirm');confirm.className=isDestructive?'danger-text':'primary';
  confirm.textContent=op==='delete'?tr("删除"):op==='cancel'?tr("取消执行"):op==='move'?tr("移动"):op==='create'?tr("创建"):tr("保存");
  $('libraryDialog').showModal();
  if(isName){input.focus();input.select();}
  else if(isMove)select.focus();
  else $('libraryCancel').focus();
}
function showBatchDialog(op,ids){
  if(!ids.length)return;
  const move=op==='move';
  libraryAction={type:'batch',op,ids};
  $('libraryDialogTitle').textContent=move?tr("移到分组"):tr("删除 ")+ids.length+tr(" 条会话？");
  $('libraryDialogHint').textContent=move?tr("已选 ")+ids.length+tr(" 条会话"):'';
  $('libraryNameField').hidden=true;$('libraryName').required=false;
  $('libraryGroupField').hidden=!move;
  $('libraryGroup').replaceChildren(new Option(tr("未分组"),''),...workspaceGroups().map(g=>new Option(g.name,g.id)));
  $('libraryPrompt').textContent=move?'':tr("将永久删除选中会话的消息和思考过程。虚拟机文件会保留。");
  $('libraryError').hidden=true;
  const confirm=$('libraryConfirm');confirm.className=move?'primary':'danger-text';
  confirm.textContent=move?tr("移动"):tr("删除");
  $('libraryDialog').showModal();
  $(move?'libraryGroup':'libraryCancel').focus();
}
function forgetFiledTasks(op,ids){
  for(const id of ids){
    historyPicks.delete(id);archivePicks.delete(id);
    if(op==='delete')sessionStorage.removeItem('robot-chat-draft:'+id);
  }
  if(['archive','delete'].includes(op)&&ids.includes(selected))chooseTask('');
}
async function applyBatch(op,ids,groupId){
  if(!ids.length)return;
  const result=await api('tasks/batch',{op,ids,groupId});
  forgetFiledTasks(op,ids);
  if(!historyPicks.size&&selectionMode&&op!=='restore'){selectionMode=false;selectionOrigin='';}
  return result.count;
}
function batchNotice(op,count){
  toast(tr("已")+({archive:tr("归档"),restore:tr("恢复"),delete:tr("删除"),move:tr("移动")})[op]+' '+count+tr(" 条会话")+(op==='archive'?tr("，可到「设置 → 会话管理」查看"):''),'success');
}
for(const id of ['taskMenu','groupMenu']){
  const panel=$(id);
  panel.addEventListener('keydown',e=>{
    if(e.key==='Tab'){closeLibraryMenu(true);return;}
    if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
    e.preventDefault();
    const options=libraryMenuItems(panel);
    if(!options.length)return;
    const index=options.indexOf(document.activeElement),last=options.length-1;
    const next=e.key==='Home'?0:e.key==='End'?last:e.key==='ArrowDown'?(index+1)%options.length:index<=0?last:index-1;
    options[next].focus();
  });
  panel.addEventListener('click',e=>{
    const button=e.target.closest('button[data-library]');
    if(!button||!libraryMenu)return;
    const {id,type}=libraryMenu,op=button.dataset.library;
    const item=(type==='task'?workspaceTasks():workspaceGroups()).find(t=>t.id===id);
    closeLibraryMenu(true);
    if(!item)return;
    if(op==='select')setSelectionMode(true,id);
    else if(op==='archive'){
      void (async()=>{
        const action=item.archived_at?'restore':'archive';
        await api('tasks/'+id,{op:action});
        forgetFiledTasks(action,[id]);
        await refresh();
        toast(item.archived_at?tr("已恢复"):tr("已归档，可到「设置 → 会话管理」查看"),'success');
      })().catch(e=>toast(e.message,'error'));
    }else showLibraryDialog(type,op,item);
  });
}
$('libraryForm').addEventListener('submit',async e=>{
  e.preventDefault();
  if(!libraryAction||$('libraryConfirm').disabled)return;
  const {type,op,item,ids,vmId}=libraryAction,submit=$('libraryConfirm');
  submit.disabled=true;$('libraryError').hidden=true;
  try{
    let count=0;
    if(type==='batch')count=await applyBatch(op,ids,$('libraryGroup').value||null);
    else if(type==='group')await api('task-groups',{op,id:item?.id,name:$('libraryName').value,vmId});
    else {
      await api('tasks/'+item.id,{op,title:$('libraryName').value,groupId:$('libraryGroup').value||null});
      if(op==='delete'){
        sessionStorage.removeItem('robot-chat-draft:'+item.id);
        if(item.id===selected)chooseTask('');
      }
    }
    if($('libraryDialog').open)$('libraryDialog').close();
    await refresh();
    if(type==='batch')batchNotice(op,count);
    else toast(({rename:tr("已重命名"),move:tr("已移动"),delete:tr("已删除"),create:tr("已创建分组"),cancel:tr("已取消执行")})[op],'success');
  }catch(e){
    if($('libraryDialog').open){$('libraryError').textContent=e.message;$('libraryError').hidden=false;}
    else toast(e.message,'error');
  }finally{submit.disabled=false;}
});
function render(){
  if(!state)return;
  if(!workspaceInitialized)restoreWorkspace();
  if(workspaceVmId&&!shownVM())selectWorkspace('',{renderNow:false});
  const {model}=state;
  const current=workspaceTasks().find(t=>t.id===selected);
  if(current?.id===createdTaskId)createdTaskId='';
  if(!current&&selected!==createdTaskId)selected='';
  const machine=shownVM();
  app.classList.toggle('draft-view',!current);
  syncVMPicker(workspaceVM,workspaceVMPicker,workspaceVmId,{placeholder:true});
  const {status:vm={},config:vmConfig={},owner,activeTask}=machine??{};
  tag('hostStatus',tr("本机在线"),'good');
  tag('machineStatus',!machine?tr("未选择虚拟机"):vm.error?tr("启动失败"):vm.ready?tr("虚拟机就绪"):vm.browserReady?tr("Firefox 已连接"):vm.phase||tr("已关机"),
    vm.error?'bad':vm.ready||vm.browserReady?'good':(vm.running||vm.starting)?'warn':'');
  $('modelStatus').textContent=modelText(model);
  $('modelShortcut').title=isSubscription(model.mode)?modelText(model):model.model?(model.mode==='local'?tr("本地模型："):tr("远程模型："))+model.model:tr("选择模型");
  $('chatModelStatus').textContent=$('modelStatus').textContent;
  $('chatModelShortcut').title=$('modelShortcut').title;
  if(quickModelAnchor){drawQuickModels();positionQuickModelPicker();}
  $('workspaceVMLabel').textContent=$('filesVMLabel').textContent=workspaceName(machine);
  $('draftVMName').textContent=machine?workspaceName(machine):tr("选择虚拟机");
  const mine=owner===client, control=mine&&!activeTask;
  desktopIME.setTarget(control&&vm.ready&&vm.desktopProfile&&vncState==='connected'?rfb:null,machine?.id);
  if(rfb)rfb.viewOnly=!control;
  $('takeLabel').textContent=mine?(activeTask?tr("取消接管"):tr("交还")):tr("接管");
  $('take').classList.toggle('active',mine);
  $('desktopNote').textContent=mine?(activeTask?tr("正在等待接管"):tr("已接管")):owner?tr("其他页面已接管"):vm.ready?tr("只读"):'';
  disabled('take',!vm.running);disabled('restartViewer',!vm.running);disabled('expandViewer',!vm.running);
  const size=(vm.activeConfig?.resolution??vmConfig.resolution)?.match(/^(\d+)x(\d+)$/);
  $('desktopWindow').style.setProperty('--view-ratio',size?size[1]+' / '+size[2]:'16 / 10');
  disabled('submitTask',!draftMode||!machine||!model.model||!$('goal').value.trim());
  for(const id of ['upload','refreshFiles','attach','chatAttach'])disabled(id,!vm.ready);
  if(vm.running)void view();else if(rfb)detach();
  showEmpty();
  if(workspaceTask!==selected){
    workspaceTask=selected;
    if(workspacePreference===undefined&&!overlay.matches){
      workspaceOpen=Boolean(current);arrange();
    }
  }
  const title=current?displayTaskTitle(current):taskModes[draftMode]?.label??tr("会话");
  $('threadTitle').textContent=title;$('threadTitle').title=title;
  $('emptyThread').hidden=!!current;
  if(!current){$('taskDetail').hidden=true;setChatLayout(false);}
  renderLibrary();
  if(settingsDialog.open)prepareSettingsPage();
  renderArchived();
  renderLiveActivity();
  if(settingsIs('vm'))renderVMControls();
  if(machine&&!vm.ready&&machine.kind!=='debian'&&!fileItems)fileEmpty(tr("这台虚拟机未连接文件工具。"));
  if(Boolean(vm.ready)!==filesReady){
    filesReady=Boolean(vm.ready);renderFilePath();
    if(vm.ready){
      if(workspaceOpen&&tab==='files')void loadFiles();
    } else {
      fileRequest?.abort();fileRequest=null;fileItems=null;fileOffset=null;
      $('fileList').removeAttribute('aria-busy');$('moreFiles').hidden=true;
      showFilePathEditor(false);fileEmpty(machine.kind!=='debian'?tr("这台虚拟机未连接文件工具。"):tr("等待虚拟机"));
    }
  }
}
function setChatLayout(show,write=show){
  $('mainPane').classList.toggle('chat-mode',show);
  $('initialGoal').hidden=show;$('chatHistory').hidden=!show;$('chatComposer').hidden=!write;
  if(!show){
    $('olderMessages').hidden=true;
    const progress=$('taskProgress'),history=$('chatHistory');
    if(progress.parentNode!==history.parentNode)history.after(progress);
  }
  $('activityDetails').hidden=show;
  updateJumpBottom();
}
function threadScroller(){return $('mainPane').classList.contains('chat-mode')?$('taskDetail'):$('mainPane');}
function nearThreadEnd(pane){return pane.scrollHeight-pane.clientHeight-pane.scrollTop<=80;}
function updateJumpBottom(){
  $('jumpBottom').hidden=!selected||$('taskDetail').hidden||nearThreadEnd(threadScroller());
}
for(const id of ['mainPane','taskDetail'])$(id).addEventListener('scroll',updateJumpBottom,{passive:true});
const jumpObserver=new ResizeObserver(updateJumpBottom);
for(const node of [$('mainPane'),$('taskDetail'),document.querySelector('.thread-inner'),$('chatComposer')])jumpObserver.observe(node);
$('jumpBottom').addEventListener('click',()=>{
  const pane=threadScroller();
  pane.scrollTo({top:pane.scrollHeight,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
});
let liveActivity=[],activityRevision=0;
function updateActivityClock(){
  if($('liveModel').hidden)return;
  const active=liveActivity.find(a=>a.id===selected);if(!active)return;
  const seconds=Math.max(0,Math.floor((Date.now()-active.startedAt)/1000));
  const text=seconds<60?seconds+tr(" 秒"):Math.floor(seconds/60)+tr(" 分 ")+seconds%60+tr(" 秒");
  if($('liveModelTime').textContent!==text)$('liveModelTime').textContent=text;
}
function renderLiveActivity(){
  const activity=liveActivity.find(a=>a.id===selected);
  const model=activity?.stage==='model',tool=activity?.stage==='tool';
  const pane=threadScroller();
  const followPane=Boolean(activity)&&nearThreadEnd(pane);
  const label=activity?.phase==='thinking'?tr("正在推理"):activity?.phase==='output'?tr("正在生成结果"):tr("等待模型响应");
  $('liveModel').hidden=!model;
  if(model)updateActivityClock();
  const preview=model?activity.preview:'';
  const toolNote=tool?(activity.note?tr("正在执行：")+activity.note:tr("正在操作虚拟机…")):'';
  const tail=tool?activity.tail:'';
  $('liveModelPreview').hidden=!preview;$('liveToolNote').hidden=!toolNote;$('liveCommand').hidden=!tail;
  for(const [id,text] of [['liveModelLabel',label],['liveModelPreview',preview],['liveToolNote',toolNote],['liveOutput',tail]]){
    const node=$(id);
    if(node.textContent===text)continue;
    const follow=id==='liveOutput'||node.scrollHeight-node.scrollTop-node.clientHeight<30;
    node.textContent=text;if(follow)node.scrollTop=node.scrollHeight;
  }
  if(followPane)pane.scrollTop=pane.scrollHeight;
  updateJumpBottom();
}
function renderMessages(task,messages,before,events){
  const history=$('chatHistory'),progress=$('taskProgress');
  const firstView=chatView?.id!==task.id;
  if(firstView){
    chatView={id:task.id,items:new Map(),activities:new Map(),key:'',before,loading:false,olderLoaded:false};
    $('chatInput').value=sessionStorage.getItem('robot-chat-draft:'+task.id)??'';
  }
  const view=chatView;
  if(view.olderLoaded){
    for(const message of messages)view.items.set(message.id,message);
  }else{
    view.items=new Map(messages.map(m=>[m.id,m]));view.before=before;
  }
  const items=[...view.items.values()].sort((a,b)=>a.turn-b.turn||(a.role===b.role?a.id-b.id:a.role==='user'?-1:1));
  const turns=new Map([[task.turn,{}]]);
  for(const item of items){
    if(!turns.has(item.turn))turns.set(item.turn,{});
    turns.get(item.turn)[item.role]=item;
  }
  const ordered=[...turns].sort(([a],[b])=>a-b);
  const perTurn=new Map();
  for(const event of events){
    const turn=event.turn??task.turn;
    if(!perTurn.has(turn))perTurn.set(turn,[]);
    perTurn.get(turn).push(event);
  }
  for(const [turn] of ordered){
    if(!view.activities.has(turn))view.activities.set(turn,$('thoughtsTemplate').content.firstElementChild.cloneNode(true));
    const details=view.activities.get(turn);
    renderTimeline(task,details,perTurn.get(turn)??[]);
    // Keep the heading visible during a live turn, before the first event arrives.
    if(turn===task.turn&&activeStatuses.includes(task.status))details.hidden=false;
  }
  const key=JSON.stringify([task.turn,task.status==='cancelled',items]);
  if(view.key!==key){
    const message=m=>{
      const row=el('article');row.className='chat-message '+m.role;
      const pending=m.role==='user'&&m.turn>task.turn;
      row.append(el('small',m.role==='assistant'?'Veyrun':pending?(task.status==='cancelled'?tr("你 · 未执行"):tr("你 · 排队中")):tr("你")),el('p',m.text));
      return row;
    };
    history.replaceChildren(...ordered.map(([turn,{user,assistant}])=>{
      const row=el('div');row.className='chat-turn';row.dataset.turn=turn;
      if(user)row.append(message(user));
      if(turn===task.turn)row.append(progress);
      row.append(view.activities.get(turn));
      if(assistant)row.append(message(assistant));
      return row;
    }));
    view.key=key;
  }
  $('olderMessages').hidden=view.before==null;
  $('chatHint').textContent=task.status==='paused'?tr("任务已暂停，消息会先排队。"):activeStatuses.includes(task.status)?tr("新消息会在当前一轮结束后处理。"):'';
  disabled('sendChat',!$('chatInput').value.trim()||task.status==='cancelled');
}
async function loadDetail(){
  if(!selected)return;
  const id=selected,ver=++detailVersion;
  const {task,events,messages=[],before=null,context}=await api('tasks/'+id);
  if(ver!==detailVersion||id!==selected||task.vm_id!==workspaceVmId)return;
  $('taskDetail').hidden=false;
  const chat=task.mode==='chat',progressing=['running','retrying','sleeping','pausing'].includes(task.status);
  const pane=chat?$('taskDetail'):$('mainPane');
  const follow=chat&&chatView?.id!==id||nearThreadEnd(pane);
  setChatLayout(chat,chat&&!task.archived_at&&task.status!=='cancelled');
  if(chat)renderMessages(task,messages,before,events);
  tag('taskState',taskStatusLabel(task),kindFor(task.status));
  $('taskModeLabel').textContent=chat?tr("聊天任务"):tr("自主任务");
  const boundVM=vmEntry(task.vm_id),vmLabel=$('taskVMLabel');
  vmLabel.textContent=boundVM?workspaceName(boundVM):tr("虚拟机不可用");
  vmLabel.title=vmLabel.textContent+tr(" · 创建后不可更换");
  vmLabel.setAttribute('aria-label',tr("已绑定：")+vmLabel.textContent);
  $('taskGoal').textContent=task.goal;
  const summary=$('taskSummary'),showSummary=Boolean(task.summary)&&(!chat||progressing||task.status==='waiting_vm');
  summary.textContent=showSummary?task.summary:'';summary.hidden=!showSummary;
  const elapsed=task.elapsed>=86400?Math.floor(task.elapsed/86400)+tr(" 天 ")+Math.floor(task.elapsed/3600)%24+tr(" 小时"):task.elapsed>=3600?Math.floor(task.elapsed/3600)+tr(" 小时 ")+Math.floor(task.elapsed/60)%60+tr(" 分"):task.elapsed>=60?Math.floor(task.elapsed/60)+tr(" 分 ")+task.elapsed%60+tr(" 秒"):task.elapsed+tr(" 秒");
  $('taskSteps').textContent=chat?tr("第 ")+task.turn+tr(" 轮 · ")+task.round_steps+tr(" 步"):task.steps?task.steps+tr(" 步 · ")+elapsed:'';
  const contextBadge=$('taskContext');
  contextBadge.hidden=!context?.budget;
  if(context?.budget){
    const fmt=new Intl.NumberFormat(locale,{notation:'compact',maximumFractionDigits:1});
    contextBadge.textContent=tr("上下文 {0} / {1}",[fmt.format(context.tokens),fmt.format(context.budget)]);
    contextBadge.title=tr("估算输入 / 预算（Token）；已归并 {0} 条旧回执，可按需查回。",[context.compacted]);
  }
  const unknown=context?.unknown,recovery=$('taskRecovery');
  recovery.hidden=!unknown;recovery.dataset.receipt=unknown?.id??'';
  if(unknown){
    const manual=['paused','blocked','stalled','waiting_vm','cancelled'].includes(task.status);
    $('taskRecoveryText').textContent=tr("动作 #{0} {1}。",[unknown.id,unknown.action.note||unknown.action.action])+(manual?tr("请先在虚拟机核对实际结果，再记录。"):tr("Veyrun 会先核对结果，避免直接重做。"));
    const text=unknown.action.command??unknown.action.text??JSON.stringify(unknown.action,null,2);
    if($('taskRecoveryAction').textContent!==text)$('taskRecoveryAction').textContent=text;
    $('taskRecoveryControls').hidden=!manual;
  }
  let note=task.archived_at?tr("此会话已归档。恢复后可继续使用。"):'';
  if(task.wake_at>Date.now()&&['sleeping','retrying'].includes(task.status))note=tr("下次检查：")+new Date(task.wake_at).toLocaleString(locale,{hour12:false});
  if(!task.archived_at&&needsAssistance(task))note=tr("处理完上面的事项后，点击「继续」回到当前任务。");
  $('taskNote').textContent=note;$('taskNote').hidden=!note;
  $('openBoundVM').hidden=!!task.archived_at||task.status!=='waiting_vm'||Boolean(vmEntry(task.vm_id)?.status.running);
  renderLiveActivity();
  $('pauseTask').hidden=!!task.archived_at||!['queued','waiting_vm','running','retrying','sleeping'].includes(task.status);
  $('resumeTask').hidden=!!task.archived_at||(chat?task.status!=='paused'&&!(task.status==='blocked'&&task.fault_code):!['blocked','stalled','paused'].includes(task.status));
  $('taskMenuWrap').hidden=false;
  if(!chat){
    const activity=$('activityDetails');
    if(activity.dataset.task!==id||(['queued','waiting_vm'].includes(activity.dataset.status)&&task.status==='running')){
      activity.dataset.task=id;activity.open=progressing;
    }
    activity.dataset.status=task.status;
    renderTimeline(task,activity,events);
  }
  if(follow&&!chatView?.loading)pane.scrollTop=pane.scrollHeight;
  updateJumpBottom();
  const fileKey=id+':'+(events.at(-1)?.id??0);
  if(fileEventKey!==fileKey){
    fileEventKey=fileKey;
    if((task.status==='done'||events.at(-1)?.kind==='screenshot')&&[outputPath,outputPath+'/screenshots'].includes(filePath))refreshVisibleFiles();
  }
}
const timelineKeys=new WeakMap();
function renderTimeline(task,activity,events){
  const id=task.id;
  const process=events.filter(e=>{
    if(e.is_answer)return false;
    if(e.kind!=='action')return true;
    try{return !['finish','ask'].includes(JSON.parse(e.detail).action);}catch{return true;}
  });
  const key=id+':'+process.map(e=>e.id).join(',');
  activity.hidden=!process.length;
  activity.querySelector('.event-count').textContent=process.length?process.length+tr(" 条"):'';
  const node=activity.querySelector('.timeline');
  if(timelineKeys.get(activity)===key)return;
  timelineKeys.set(activity,key);
  const screenshots=new Map([...node.querySelectorAll('[data-screenshot]')].map(item=>[item.dataset.screenshot,item]));
  node.replaceChildren(...process.map(e=>{
    const row=el('div');row.className='entry';row.dataset.kind=e.kind;
    const time=el('time',fmt.format(new Date(e.time))+' · '+(kinds[e.kind]??e.kind));
    let text=e.detail;
    if(e.kind==='screenshot')try{
      const {path,availableToModel,source,fallback}=JSON.parse(text);
      const external=typeof path==='string'&&path.startsWith('desktop-screenshots/');
      if(typeof path==='string'&&(external||path.startsWith(outputPath+'/screenshots/'))){
        const link=el('a',tr("下载截图"));link.className='screenshot-link';link.title=path;
        link.download=path.split('/').at(-1);
        link.href=external?'/api/desktop/screenshot?'+new URLSearchParams({vm:task.vm_id,name:link.download}):
          '/api/files/download?'+new URLSearchParams({vm:task.vm_id,path});
        const saved=screenshots.get(String(e.id));
        if(saved)return saved;
        const preview=el('details'),summary=el('summary',source==='browser'?tr("查看网页截图"):tr("查看桌面截图")),note=el('small',
          [fallback==='display_inactive'?tr("桌面无画面，已改截网页"):'',
            availableToModel?tr("可供视觉模型读取"):availableToModel===false?tr("仅保存，未提供图像输入"):''].filter(Boolean).join(' · '));
        preview.className='screenshot-preview';row.dataset.screenshot=String(e.id);
        preview.append(summary,link);
        if(note.textContent)summary.append(note);
        preview.addEventListener('toggle',()=>{
          if(!preview.open||preview.querySelector('img'))return;
          preview.querySelector('p')?.remove();
          const shot=el('img');
          shot.alt=source==='browser'?tr("虚拟机网页截图"):tr("虚拟机桌面截图");shot.decoding='async';
          shot.addEventListener('error',()=>{
            shot.replaceWith(el('p',tr("截图暂时无法预览，可尝试下载。")));
          },{once:true});
          preview.insertBefore(shot,link);
          shot.src='/api/tasks/'+id+'/screenshot?'+new URLSearchParams({event:e.id});
        });
        row.append(time,preview);return row;
      }
    }catch{}
    if(e.kind==='action')try {
      const a=JSON.parse(text);
      const coords=a.pointerPixels??a;
      const show=a.command??a.text??a.keys??a.url??a.query??(coords.x!=null?`(${coords.x}, ${coords.y})`:
        coords.fromX!=null?`(${coords.fromX}, ${coords.fromY}) → (${coords.toX}, ${coords.toY})`:
        a.direction?`${{up:tr("上"),down:tr("下"),left:tr("左"),right:tr("右")}[a.direction]} · ${a.ticks??a.pages} ${a.pages?tr("屏"):tr("格")}`:
        a.seconds!=null?tr("{0} 秒",[a.seconds]):a.summary??'');
    text=(a.receipt?'#'+a.receipt+' · ':'')+(a.note||a.action)+(show?'\n'+show:'');
    }catch{}
    row.append(time,el('pre',text));return row;
  }));
}
async function refresh(){
  if(refreshRunning){refreshAgain=true;return;}
  refreshRunning=true;
  const revision=activityRevision;
  try {
    state=await api('state');
    if(revision===activityRevision)liveActivity=state.activities??[];
    render();await loadDetail();
  }catch{tag('hostStatus',tr("本机未连接"),'bad');}
  finally{
    refreshRunning=false;
    if(refreshAgain){refreshAgain=false;void refresh();}
  }
}
let manageVmId='default';
const createVmDialog=$('createVmDialog'),createVmForm=$('createVmForm');
let creatingVM=false,suggestedVMName='';
function suggestedName(kind){
  const base=kind==='kali'?'Kali Linux':'Debian';
  let i=1;
  while(state.vms.some(v=>v.name.toLowerCase()===(base+' '+i).toLowerCase()))i++;
  return base+' '+i;
}
function renderVMCreation(){
  const count=state.vms.length,max=state.maxVMs??5,full=count>=max;
  const templates=state.vmTemplates??[];
  $('vmCount').textContent=count+' / '+max;
  $('newVm').disabled=full;
  $('newVm').title=full?tr("最多创建 ")+max+tr(" 台虚拟机"):tr("从定制 Debian 或 Kali Linux 创建");
  if(!createVmDialog.open)return;
  for(const input of createVmForm.elements.kind){
    const template=templates.find(t=>t.kind===input.value);
    input.disabled=creatingVM||!template?.ready;
    createVmForm.querySelector('[data-template-status="'+input.value+'"]').textContent=template?.ready?tr("定制镜像 · 已就绪"):tr("定制镜像未就绪");
  }
  $('createVmCapacity').textContent=full?tr("已达到 ")+max+tr(" 台上限，请先删除不再使用的虚拟机。"):tr("已创建 ")+count+tr(" 台，最多 ")+max+tr(" 台（含现有虚拟机）。");
  $('createVmName').disabled=creatingVM;
  const available=templates.some(t=>t.kind===createVmForm.elements.kind.value&&t.ready);
  $('confirmCreateVm').disabled=creatingVM||full||!available;
  $('confirmCreateVm').textContent=creatingVM?tr("正在创建…"):tr("创建虚拟机");
  for(const id of ['cancelCreateVm','closeCreateVm'])$(id).disabled=creatingVM;
}
$('newVm').addEventListener('click',()=>{
  if(!state||state.vms.length>=(state.maxVMs??5))return;
  openPicker?.close();
  createVmForm.reset();$('createVmError').hidden=true;
  const template=state.vmTemplates?.find(t=>t.ready);
  if(template)createVmForm.elements.kind.value=template.kind;
  suggestedVMName=template?suggestedName(template.kind):'';
  $('createVmName').value=suggestedVMName;
  createVmDialog.showModal();renderVMCreation();
  $('createVmName').focus();$('createVmName').select();
});
createVmForm.addEventListener('change',e=>{
  if(e.target.name==='kind'){
    const name=$('createVmName');
    if(!name.value.trim()||name.value===suggestedVMName)name.value=suggestedVMName=suggestedName(e.target.value);
    $('createVmError').hidden=true;renderVMCreation();
  }
});
createVmDialog.addEventListener('cancel',e=>{if(creatingVM)e.preventDefault();});
createVmDialog.addEventListener('close',()=>{
  if(settingsDialog.open){const button=$('newVm').disabled?$('vmInstance-picker')??managedVM:$('newVm');button.focus({preventScroll:true});}
});
createVmForm.addEventListener('submit',async e=>{
  e.preventDefault();
  if(creatingVM||!createVmForm.reportValidity())return;
  const name=$('createVmName').value.trim(),kind=createVmForm.elements.kind.value;
  const fail=message=>{$('createVmError').textContent=tr(message);$('createVmError').hidden=false;};
  if(!name||Array.from(name).length>40||/[\x00-\x1f\x7f]/.test(name)){fail(tr("请输入 1–40 个字符的名称。"));return;}
  if(state.vms.some(v=>v.name.toLowerCase()===name.toLowerCase())){fail(tr("已有同名虚拟机，请换个名称。"));return;}
  creatingVM=true;$('createVmError').hidden=true;renderVMCreation();
  try{
    const result=await api('vm',{op:'create',name,kind});
    state=await api('state');render();manageVM(result.vmId);
    createVmDialog.close();toast(tr("已创建「")+name+tr("」，可配置后启动。"),'success');
  }catch(error){fail(error.message);}
  finally{creatingVM=false;renderVMCreation();}
});
function syncManagerList(){
  syncVMPicker(managedVM,managedVMPicker,manageVmId);
}
function renderVMControls(){
  renderVMCreation();
  if(!vmEntry(manageVmId)){manageVmId=primaryVM();populateVMForm();}
  syncManagerList();
  const entry=vmEntry(manageVmId),{status:vm,config}=entry,form=$('vmForm'),locked=vm.running||vm.starting||vm.stopping;
  for(const k of ['cpus','memory','disk','resolution'])form.elements[k].disabled=locked;
  resolutionPicker.sync();
  $('startVm').hidden=locked;
  $('saveVm').hidden=locked;
  $('startVm').textContent=entry.kind==='kali'&&!entry.customImage?(vm.hasDisk?tr("从系统盘启动"):tr("自动安装并启动")):
    vm.hasDisk?tr("启动虚拟机"):tr("创建并启动");
  $('bootInstaller').hidden=locked||entry.kind!=='kali'||!vm.hasDisk||entry.customImage;
  $('stopVm').hidden=!vm.running;$('forceVm').hidden=!vm.running;
  $('removeVm').hidden=entry.builtin||locked;
  $('openVmDesktop').hidden=!vm.running;
  disabled('stopVm',entry.reserved>0||vm.starting||vm.stopping);disabled('forceVm',vm.starting||vm.stopping);
  $('stopVm').title=entry.reserved?tr("先暂停绑定这台虚拟机的会话"):tr("关机");
  $('vmResolutionRow').hidden=vmAccess(entry)!=='control';
  $('vmNetworkRow').hidden=vmAccess(entry)==='observe';
  $('vmNetworkTitle').textContent=vmAccess(entry)==='browser'?tr("允许 Firefox 联网"):tr("访问公网");
  $('vmNetworkHint').textContent=vmAccess(entry)==='browser'?tr("可访问支持的资料网站"):tr("允许虚拟机使用 HTTP / HTTPS");
  const ready=vm.ready||vm.browserReady;
  tag('vmInstanceStatus',vm.error?tr("启动失败"):vm.stopping?tr("正在关机"):ready?(vm.ready?tr("虚拟机就绪"):tr("Firefox 已连接")):vm.phase||tr("已关机"),vm.error?'bad':ready?'good':vm.running||vm.starting?'warn':'');
  $('vmInstanceHint').textContent=tr(vm.error||vm.setupText||(entry.customImage&&!vm.hasDisk?tr("使用 Veyrun 定制 ")+(entry.kind==='kali'?'Kali Linux':'Debian')+tr(" 镜像，首次启动会自动初始化。"):entry.kind==='kali'?
    (vm.installMediaMounted?tr("当前从安装镜像启动。"):vm.hasDisk?(vm.ready?tr("聊天和自主会话都可使用桌面、root 终端、文件和浏览器。"):tr("正在连接 Kali 系统控制接口。")):tr("首次启动会自动初始化系统。完成后可直接操作桌面和终端。")):
    entry.kind==='imported'?(vm.browserReady?tr("Firefox 已连接 · "):tr("启动桌面后可安装 Firefox 连接组件 · "))+entry.filename:tr("硬件配置可以在关机时修改。")));
  $('hostResources').textContent=tr("本机 {0} 核 · {1} GiB 内存 · 虚拟机已分配 {2} MiB",[state.host.maxCPU,Math.round(state.host.totalMemory/1024),state.host.vmMemoryUsed]);
  if(vm.running){
    form.elements.network.checked=config.network;
    form.elements.awake.checked=config.awake;
  }
}
function populateVMForm(){
  const form=$('vmForm'),{host}=state,entry=vmEntry(manageVmId)??vmEntry(primaryVM()),c=entry.config;
  form.elements.resolution.replaceChildren(...host.resolutions.map(x=>new Option(x,x)));
  for(const key of ['cpus','memory','disk','resolution'])form.elements[key].value=c[key];
  form.elements.cpus.max=host.maxCPU;form.elements.memory.max=host.maxMemory;form.elements.disk.min=Math.max(12,entry.diskSize,entry.minDisk??0);
  form.elements.network.checked=c.network;form.elements.awake.checked=c.awake;
}
function initVMForm(){
  manageVmId=shownVM()?.id??primaryVM();
  populateVMForm();renderVMControls();
}
function manageVM(id){
  if(!vmEntry(id))return;
  manageVmId=id;populateVMForm();renderVMControls();
}
managedVM.addEventListener('change',e=>manageVM(e.target.value));
for(const button of ['emptyButton','openBoundVM'])$(button).addEventListener('click',e=>{
  manageVmId=workspaceVmId;openSettings('vm',e.currentTarget);manageVM(workspaceVmId);
});
function readVMForm(){
  const f=$('vmForm').elements;
  return {cpus:+f.cpus.value,memory:+f.memory.value,disk:+f.disk.value,resolution:f.resolution.value,network:f.network.checked,awake:f.awake.checked};
}
on('saveVm',async()=>{
  if(!$('vmForm').reportValidity())return;
  await api('vm',{op:'configure',vmId:manageVmId,config:readVMForm()});await refresh();
  toast(tr("已保存虚拟机配置。"),'success');
});
$('vmForm').addEventListener('submit',e=>{
  e.preventDefault();const vmId=manageVmId,config=readVMForm();
  void busy($('startVm'),async()=>{
    await api('vm',{op:'start',vmId,config});await refresh();toast(tr("已请求启动虚拟机。"));
  });
});
on('bootInstaller',async()=>{
  if(!$('vmForm').reportValidity())return;
  await api('vm',{op:'install',vmId:manageVmId,config:readVMForm()});await refresh();
  toast(tr("已请求从安装镜像启动。"));
});
for(const key of ['network','awake']) $('vmForm').elements[key].addEventListener('change',async(e)=>{
  const vmId=manageVmId;
  if(vmEntry(vmId)?.status.running)try {await api('vm',{op:key,vmId,enabled:e.target.checked});await refresh();}catch(e){toast(e.message,'error');}
});
on('stopVm',async()=>{await api('vm',{op:'stop',vmId:manageVmId});await refresh();});
on('forceVm',async()=>{
  if(!confirm(tr("强制停机可能丢失虚拟机内尚未保存的内容。继续？")))return;
  await api('vm',{op:'force',vmId:manageVmId});await refresh();
});
on('removeVm',async()=>{
  const vm=vmEntry(manageVmId);
  if(!vm||!confirm(tr("删除「{0}」？虚拟磁盘及其中的文件会一并删除。",[vm.name])))return;
  await api('vm',{op:'remove',vmId:vm.id});await refresh();manageVM(primaryVM());
});
on('openVmDesktop',()=>{
  const id=manageVmId;
  if(workspaceVmId!==id)selectWorkspace(id);
  settingsDialog.close();selectTab('desktop');setWorkspace(true);
});
on('take',async()=>{
  const machine=shownVM();if(!machine)return;
  await api('desktop',{op:machine.owner===client?'release':'take',client,vmId:machine.id});await refresh();
});
on('restartViewer',()=>{detach();vncRetry=0;return view();});
const desktopWindow=$('toolPane');
function updateExpansion() {
  const expanded=document.fullscreenElement===desktopWindow||desktopWindow.classList.contains('is-expanded');
  const button=$('expandViewer'),label=expanded?tr("退出全屏"):tr("全屏显示");
  button.setAttribute('aria-pressed',String(expanded));
  button.setAttribute('aria-label',label);button.title=label;
  $('expandIcon').setAttribute('href',expanded?'#i-collapse':'#i-expand');
}
function fallbackExpand(expand) {
  desktopWindow.classList.toggle('is-expanded',expand);
  document.body.classList.toggle('viewer-expanded',expand);
  updateExpansion();
}
on('expandViewer',async()=>{
  if(document.fullscreenElement===desktopWindow)await document.exitFullscreen();
  else if(desktopWindow.classList.contains('is-expanded'))fallbackExpand(false);
  else {
    try {
      if(!desktopWindow.requestFullscreen)throw Error('Fullscreen API unavailable');
      await desktopWindow.requestFullscreen();
    } catch {fallbackExpand(true);}
  }
});
document.addEventListener('fullscreenchange',updateExpansion);
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||document.querySelector('dialog[open]')||document.fullscreenElement)return;
  if(e.isComposing||desktopIME.composing&&e.target===$('desktopInput'))return;
  if(openPicker&&(openPicker.anchor.contains(e.target)||openPicker.list.contains(e.target)))return;
  if(libraryMenu){e.preventDefault();e.stopPropagation();closeLibraryMenu(true);return;}
  if(quickModelAnchor){e.preventDefault();e.stopPropagation();closeQuickModelPicker(true);return;}
  if(desktopWindow.classList.contains('is-expanded')){
    e.preventDefault();e.stopPropagation();fallbackExpand(false);$('expandViewer').focus();return;
  }
  if(e.target.closest?.('#display,#desktopInput')&&shownVM()?.owner===client)return;
  if(openMenu){
    const trigger=menuTriggers[openMenu];
    e.preventDefault();menu(null);$(trigger).focus();return;
  }
  if(selectionMode&&$('sidebar').contains(e.target)){e.preventDefault();setSelectionMode(false);return;}
  if(phone.matches&&sidebarOpen){e.preventDefault();setSidebar(false);}
  else if(overlay.matches&&workspaceOpen){e.preventDefault();setWorkspace(false);}
},true);
let modelSource='api',subscriptionProvider='codex',subscriptionDrafts={},apiTaskDraft,showLocalVisionGuide=false;
let visionDraft='auto',visionResult,visionRequest,visionTimer;
const subscriptionChecks={codex:0,cursor:0};
const modelSubscriptionOpen=()=>modelSource==='subscription'&&settingsDialog.open&&settingsPrepared.has('model');
const authPolling={codex:0,cursor:0};
const subscriptionProviders=['codex','cursor'];
const subscriptionStatusKey=provider=>'veyrun-subscription-status-'+provider;
const subscriptionStatusCache={};
const subscriptionStatusRequests={};
const subscriptionStatusFailures={};
for(const provider of subscriptionProviders){
  try{
    const cached=JSON.parse(sessionStorage.getItem(subscriptionStatusKey(provider)));
    if(Number.isFinite(cached?.checkedAt)&&typeof cached.data?.state==='string')subscriptionStatusCache[provider]=cached;
  }catch{}
}
function subscriptionTaskReady(provider,data){
  return data?.state===(provider==='cursor'?'connected':'chatgpt')&&data.taskReady===true;
}
function rememberSubscriptionStatus(provider,{state,taskReady,login}){
  const cached={data:{state,taskReady,login},checkedAt:Date.now()};
  subscriptionStatusCache[provider]=cached;
  try{sessionStorage.setItem(subscriptionStatusKey(provider),JSON.stringify(cached));}catch{}
}
function loadSubscriptionStatus(provider,force=false){
  if(subscriptionStatusRequests[provider])return subscriptionStatusRequests[provider];
  const cached=subscriptionStatusCache[provider],failure=subscriptionStatusFailures[provider];
  const ttl=subscriptionTaskReady(provider,cached?.data)?300_000:30_000;
  if(!force&&cached&&Date.now()-cached.checkedAt<ttl)return Promise.resolve(cached.data);
  if(!force&&failure&&Date.now()<failure.retryAt)return Promise.reject(failure.error);
  const request=api('subscription?'+new URLSearchParams({provider})).then(data=>{
    if(typeof data.state!=='string')throw Error(tr("本地服务未返回订阅状态"));
    delete subscriptionStatusFailures[provider];
    rememberSubscriptionStatus(provider,data);
    return data;
  }).catch(error=>{
    subscriptionStatusFailures[provider]={error,retryAt:Date.now()+15_000};
    throw error;
  }).finally(()=>{
    delete subscriptionStatusRequests[provider];
    if(quickModelAnchor){drawQuickModels();positionQuickModelPicker();}
  });
  subscriptionStatusRequests[provider]=request;
  return request;
}
let cursorCatalogVersion=0;
let codexCatalogVersion=0;
let codexCatalog=[],cursorCatalog=[],codexEffortValue='',apiEffortValue='';
const cursorFamilies=new Map();
function setEffort(mode,options,selected){
  const {select,picker,field}=effortControls[mode];
  picker.close();
  select.replaceChildren(...options.map(([value,label])=>new Option(label,value)));
  if(options.some(([value])=>value===selected))select.value=selected;
  field.hidden=options.length===0;picker.sync();
}
function syncCodexEffort(){
  const model=codexCatalog.find(x=>x.id===codexModelSelect.value);
  const options=effortKeys.filter(effort=>model?.efforts?.includes(effort));
  if(options.length&&!options.includes(codexEffortValue))codexEffortValue='';
  const baseline=options.includes(model?.defaultEffort)?tr("默认（")+effortLabels[model.defaultEffort]+'）':tr("模型默认");
  setEffort('codex',options.length?[['',baseline],...options.map(key=>[key,effortLabels[key]])]:[],codexEffortValue);
}
function syncApiEffort(){
  const f=$('modelForm').elements;
  let hostname;try{hostname=new URL(f.base.value).hostname;}catch{}
  const options=hostname==='api.deepseek.com'&&/^deepseek-(?:v\d+-)?(?:flash|pro)$/i.test(f.model.value.trim())?['low','high','max']:[];
  setEffort('api',options.length?[['',tr("模型默认")],...options.map(key=>[key,effortLabels[key]])]:[],apiEffortValue);
}
for(const [mode,{select}] of Object.entries(effortControls))select.addEventListener('change',()=>{
  if(mode==='codex')codexEffortValue=select.value;
  if(mode==='api')apiEffortValue=select.value;
  if(mode!=='api')selectSubscriptionProvider(mode);
  $('testResult').hidden=true;
});
function setCodexModels(models=[],value=codexModelSelect.value){
  codexCatalog=models;
  const options=[new Option(tr("Auto（默认）"),'默认'),...models.map(({id,label})=>new Option(label,id))];
  if(value&&!options.some(option=>option.value===value))options.push(new Option(value+tr("（已保存）"),value));
  codexModelSelect.replaceChildren(...options);
  codexModelSelect.value=value||'默认';
  codexModelPicker.sync();syncCodexEffort();
  refreshVision();
}
async function refreshCodexModels(){
  const version=++codexCatalogVersion,session=settingsVersion;
  const hint=$('codexModelHint');
  const valid=()=>version===codexCatalogVersion&&session===settingsVersion&&modelSubscriptionOpen();
  showFeedback(hint,tr("正在读取 Codex 模型…"));
  try{
    const data=await api('subscription/models?provider=codex');
    if(!valid())return;
    // Close any open dropdown before replacing its options.
    if(openPicker?.anchor.id==='codexModel-picker')openPicker.close();
    setCodexModels(data.models);
    showFeedback(hint,data.models.length?tr("可选 {0} 个 Codex 模型。未登录可先保存，登录后可测试和使用。",[data.models.length]):tr("未读到 Codex 模型列表，仍可保存 Auto。"));
  }catch{
    if(valid())showFeedback(hint,tr("暂时无法读取 Codex 模型列表。可选择默认模型，或点登录状态重试。"),'error');
  }
}
function selectedCursorModel(){return effortControls.cursor.field.hidden?cursorModelSelect.value:effortControls.cursor.select.value;}
function syncCursorEffort(selected){
  const family=cursorFamilies.get(cursorModelSelect.value);
  const variants=family?.variants??[];
  const baseline=family?.defaultId??variants.find(entry=>entry.effort==='medium')?.id??variants.find(entry=>entry.effort==='high')?.id??variants[0]?.id;
  const options=variants.length?[...(family.defaultId?[[family.defaultId,tr("模型默认")]]:[]),
    ...effortKeys.flatMap(key=>variants.filter(entry=>entry.effort===key).map(entry=>[entry.id,effortLabels[key]]))]:[];
  setEffort('cursor',options,selected??baseline);
}
function setCursorModels(models=[],value=selectedCursorModel()||'auto'){
  cursorCatalog=models;
  cursorFamilies.clear();
  let selected='auto';
  for(const {id,label} of models){
    if(id==='auto')continue;
    const match=id.match(/^(.*?)-(minimal|low|medium|high|xhigh|max|ultra)(-fast)?$/);
    const key=match?match[1]+(match[3]??''):id;
    const family=cursorFamilies.get(key)??{label,variants:[]};
    if(match){
      family.variants.push({id,effort:match[2]});
      if(!family.defaultId)family.label=label.replace(/\s+(?:extra high|minimal|low|medium|high|max|ultra)(?=\s*(?:thinking\b|fast\b|\(|$))/ig,'');
    }else{family.defaultId=id;family.label=label;}
    cursorFamilies.set(key,family);
    if(value===id)selected=key;
  }
  const options=[new Option(tr("Auto（默认）"),'auto'),...Array.from(cursorFamilies,([id,family])=>new Option(family.label,id))];
  if(selected==='auto'&&value!=='auto'){options.push(new Option(value+tr("（已保存）"),value));selected=value;}
  cursorModelPicker.close();
  cursorModelSelect.replaceChildren(...options);
  cursorModelSelect.value=selected;
  cursorModelPicker.sync();syncCursorEffort(value);
  refreshVision();
}
async function refreshCursorModels(){
  const version=++cursorCatalogVersion,session=settingsVersion;
  const valid=()=>version===cursorCatalogVersion&&session===settingsVersion&&modelSubscriptionOpen();
  const hint=$('cursorModelHint');
  showFeedback(hint,tr("正在读取 Cursor 模型…"));
  try{
    const data=await api('subscription/models?provider=cursor');
    if(!valid())return;
    setCursorModels(data.models);
    showFeedback(hint,tr("{0} 个选项 · 不选具体模型时使用 Auto。",[data.models.length]));
  }catch(e){
    if(!valid())return;
    setCursorModels();showFeedback(hint,e.message,'error');
  }
}
const sourceTabs={api:['apiSourceTab','apiSourcePanel'],subscription:['subscriptionSourceTab','subscriptionSourcePanel']};
function selectModelSource(value,focus=false){
  if(value!==modelSource){
    if(modelSource==='subscription')subscriptionDrafts[subscriptionProvider]=readTaskOptions();
    else apiTaskDraft=readTaskOptions();
    applyTaskOptions(value==='api'?apiTaskDraft:subscriptionDrafts[subscriptionProvider]);
  }
  modelSource=value;
  for(const [key,[tab,panel]] of Object.entries(sourceTabs)){
    const active=key===value;
    $(tab).setAttribute('aria-selected',String(active));$(tab).tabIndex=active?0:-1;
    $(panel).hidden=!active;
    if(active&&focus)$(tab).focus();
  }
  const f=$('modelForm').elements,apiMode=value==='api';
  f.base.disabled=!apiMode;
  openPicker?.close();
  $('testResult').hidden=true;modelHint();
  if(modelSubscriptionOpen()){
    void refreshSubscriptionStatus();
    void refreshCodexModels();
  }
}
for(const [name,[id]] of Object.entries(sourceTabs)){
  $(id).addEventListener('click',()=>selectModelSource(name));
  $(id).addEventListener('keydown',e=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    e.preventDefault();selectModelSource(e.key==='Home'?'api':e.key==='End'?'subscription':name==='api'?'subscription':'api',true);
  });
}
async function refreshSubscriptionStatus(only,force=false){
  const states={
    chatgpt:[tr("已连接 ChatGPT"),'success'],connected:[tr("CLI 已登录"),'success'],
    login:[tr("已安装 · 未登录"),'warning'],api:[tr("已安装 · API 密钥登录"),'warning'],
    missing:[tr("未检测到 CLI"),'neutral'],unavailable:[tr("登录状态未知"),'error'],unsupported:[tr("Windows 预览版暂不支持订阅工具，请使用 API"),'warning']
  };
  const results=await Promise.all((only?[only]:subscriptionProviders).map(async provider=>{
    const version=++subscriptionChecks[provider];
    const status=$(provider+'SubscriptionStatus');
    const button=$(provider==='codex'?'checkCodexSubscription':'checkCursorSubscription');
    const name=provider==='codex'?'Codex':'Cursor CLI';
    const update=(label,tone,detail=label)=>{
      status.textContent=label;button.dataset.tone=tone;button.title=tr("{0}：{1}。点击重新检测。",[name,detail]);
    };
    const present=data=>{
      const unavailable=provider==='cursor'&&data.state==='connected'&&data.taskReady===false;
      const [label,tone]=unavailable?[tr("已登录 · 暂不可用"),'warning']:states[data.state]??states.unavailable;
      update(label,tone,unavailable?tr("当前 CLI 无法在隔离环境中启动"):label);
      const pending=data.login==='pending'||Boolean(authPolling[provider]);
      const login=$(provider+'Login');
      login.textContent=pending?tr("重新打开授权页"):provider==='codex'?tr("登录 ChatGPT"):tr("登录 Cursor");
      login.hidden=pending?!$(provider+'AuthLink').hidden:!['login','api','unavailable'].includes(data.state);
      return label;
    };
    const cached=subscriptionStatusCache[provider]?.data;
    if(cached)present(cached);
    else update(tr("检测中…"),'neutral');
    if(force||!cached)button.setAttribute('aria-busy','true');
    try{
      const data=await loadSubscriptionStatus(provider,force);
      if(version!==subscriptionChecks[provider])return;
      const label=present(data);
      if(data.login==='pending')watchSubscriptionLogin(provider);
      if(provider==='codex'){
        if(only&&modelSubscriptionOpen())void refreshCodexModels();
      }else if(data.state==='connected'&&modelSubscriptionOpen())void refreshCursorModels();
      else if(data.state!=='connected'){
        cursorCatalogVersion++;setCursorModels();
        showFeedback($('cursorModelHint'),tr("登录后可直接用 Auto，也可以在这里选择其他模型。"));
      }
      return `${name}：${label}`;
    }catch(e){
      if(version!==subscriptionChecks[provider])return;
      if(!cached||force)update(tr("检测失败"),'error',e.message);
      return tr("{0}：检测失败",[name]);
    }finally{if(version===subscriptionChecks[provider])button.removeAttribute('aria-busy');}
  }));
  const message=results.filter(Boolean).join('；');
  if(message)$('subscriptionStatusAnnouncement').textContent=message;
}
on('checkCodexSubscription',()=>refreshSubscriptionStatus('codex',true));
on('checkCursorSubscription',()=>refreshSubscriptionStatus('cursor',true));
async function refreshAfterSubscriptionLogin(provider){
  // A check that started before authorization may still return the old login state.
  await subscriptionStatusRequests[provider]?.catch(()=>{});
  await refreshSubscriptionStatus(provider,true);
}
function watchSubscriptionLogin(provider){
  if(authPolling[provider])return;
  const feedback=$(provider+'AuthFeedback');
  showFeedback(feedback,tr("请在浏览器完成授权，登录状态会自动更新。"));
  const poll=async()=>{
    try{
      const data=await api('subscription/login?'+new URLSearchParams({provider}));
      if(data.state==='pending'){authPolling[provider]=setTimeout(poll,1800);return;}
      authPolling[provider]=0;
      const link=$(provider+'AuthLink');link.hidden=true;link.removeAttribute('href');
      const success=data.state==='success';
      showFeedback(feedback,success?tr("登录成功，正在更新模型列表。"):tr("授权未完成，请重新登录。"),success?'success':'error');
      await refreshAfterSubscriptionLogin(provider);
      if(success)feedback.hidden=true;
    }catch{
      authPolling[provider]=0;
      showFeedback(feedback,tr("暂时无法检查授权状态，请点击登录状态重试。"),'error');
    }
  };
  authPolling[provider]=setTimeout(poll,1200);
}
async function startSubscriptionLogin(provider,tab){
  const feedback=$(provider+'AuthFeedback'),link=$(provider+'AuthLink');
  showFeedback(feedback,tr("正在准备授权页…"));
  try{
    const result=await api('subscription/login',{provider});
    if(result.state==='success'){tab?.close();feedback.hidden=true;await refreshAfterSubscriptionLogin(provider);return;}
    const authUrl=new URL(result.url);
    const expected=provider==='codex'?'https://auth.openai.com/oauth/authorize':'https://cursor.com/loginDeepControl';
    if(authUrl.origin+authUrl.pathname!==expected||authUrl.username||authUrl.password||authUrl.hash)throw Error(tr("未能验证官方授权地址。"));
    link.href=authUrl.href;link.hidden=false;
    if(tab&&!tab.closed){try{tab.location.replace(authUrl.href);}catch{tab.close();}}
    $(provider+'Login').hidden=true;
    rememberSubscriptionStatus(provider,{state:'login',taskReady:false,login:'pending'});
    watchSubscriptionLogin(provider);
  }catch(e){tab?.close();showFeedback(feedback,e.message,'error');}
}
for(const provider of ['codex','cursor']){
  const button=$(provider+'Login');
  button.addEventListener('click',()=>{
    if(button.dataset.busy)return;
    // Open from the click handler so browsers allow the authorization tab.
    const tab=window.open('about:blank','_blank');
    if(tab)tab.opener=null;
    void busy(button,()=>startSubscriptionLogin(provider,tab));
  });
}
function readTaskOptions(){
  const f=$('modelForm').elements;
  return {visionMode:visionDraft,maxSteps:f.maxSteps.value,contextWindow:f.contextWindow.value};
}
function applyTaskOptions(options){
  const f=$('modelForm').elements;
  applyVisionPreference(options);
  f.maxSteps.value=options?.maxSteps??150;
  f.contextWindow.value=options?.contextWindow??'';
}
function applyVisionPreference(profile){
  visionDraft=profile?.visionMode??(profile?.vision===true?'on':'auto');
  $('modelForm').elements.vision.checked=visionDraft==='on'||(visionDraft==='auto'&&profile?.vision===true);
}
function subscriptionForm(mode,options){
  return {mode,model:mode==='cursor'?selectedCursorModel():codexModelSelect.value,...(mode==='codex'?{reasoningEffort:codexEffortValue}:{}),
    visionMode:options?.visionMode??(options?.vision===true?'on':'auto'),
    maxSteps:Number(options?.maxSteps??150),contextWindow:options?.contextWindow};
}
function readModelForm(){
  const f=$('modelForm').elements;
  if(modelSource==='subscription')return subscriptionForm(subscriptionProvider,readTaskOptions());
  return {mode:f.mode.value,base:f.base.value,model:f.model.value,apiKey:f.apiKey.value,clearKey:f.clearKey.checked,
    visionMode:visionDraft,maxSteps:+f.maxSteps.value,contextWindow:f.contextWindow.value,reasoningEffort:effortControls.api.field.hidden?'':apiEffortValue};
}
function renderVision(eligibility,pending=false){
  const f=$('modelForm').elements;
  const unavailable=eligibility?.status==='unsupported';
  const canRetry=Boolean(eligibility)&&!pending;
  $('modelVisionControl').hidden=unavailable;
  f.vision.disabled=unavailable||pending||eligibility?.transport===false;
  if(!pending)f.vision.checked=!unavailable&&eligibility?.transport!==false&&(visionDraft==='on'||visionDraft==='auto'&&eligibility?.status==='supported');
  $('modelVisionUnavailable').hidden=!unavailable;
  $('visionUnavailableTitle').textContent=eligibility?.transport===false?tr("当前 CLI 连接不支持图片"):tr("当前模型不支持图片");
  $('configureLocalVision').hidden=modelSource==='api'&&f.mode.value==='local';
  $('resetVision').hidden=unavailable||visionDraft==='auto';
  $('retryVision').hidden=!canRetry;
  $('visionActions').hidden=$('resetVision').hidden&&$('retryVision').hidden;
  const hint=$('modelVisionHint');
  if(pending)hint.textContent=tr("正在确认模型是否支持图片…");
  else if(!eligibility)hint.textContent=tr("选择模型后检查图片支持。");
  else if(eligibility.status==='supported')hint.textContent=visionDraft==='off'?tr("模型支持图片 · 已手动关闭"):
    tr("模型支持图片 · ")+(visionDraft==='on'?tr("已手动开启"):tr("默认开启"));
  else hint.textContent=visionDraft==='on'?tr("暂未确认图片支持 · 已手动开启"):tr("暂未确认图片支持，自动模式暂不发送截图。");
}
function refreshVision(retry=false){
  if(!settingsIs('model')||!settingsPrepared.has('model'))return;
  const settings=readModelForm();
  const key=JSON.stringify([settings.mode,settings.base,settings.model.trim(),settings.apiKey,settings.clearKey]);
  if(!retry&&visionResult?.key===key){renderVision(visionResult.data);return;}
  if(visionRequest?.key===key){renderVision(null,true);return;}
  clearTimeout(visionTimer);
  const request={key};visionRequest=request;
  if(!isSubscription(settings.mode)&&!settings.model.trim()){visionRequest=null;renderVision(null);return;}
  renderVision(null,true);
  visionTimer=setTimeout(async()=>{
    let data;
    try{data=await api('model/vision',{...settings,retry});}
    catch{data={status:'unknown',transport:settings.mode!=='cursor'};}
    if(visionRequest!==request)return;
    visionRequest=null;
    if(!settingsIs('model'))return;
    visionResult={key,data};renderVision(data);
  },220);
}
function resetVisionForModel(mode,model){
  const saved=savedModel(mode);
  const profile=saved?.model===model&&(isSubscription(mode)||saved.base===$('modelBase').value.trim().replace(/\/+$/,''))?saved:null;
  applyVisionPreference(profile);
}
function modelHint() {
  const f=$('modelForm').elements,local=f.mode.value==='local',subscription=modelSource==='subscription';
  const name=subscriptionName(subscriptionProvider);
  $('keyField').hidden=$('clearField').hidden=local||subscription;
  $('modelHint').textContent=local?'':tr("远程 API 会收到任务内容和工具输出。打开截图输入后，截图也可能发给远程 API。");
  $('modelHint').hidden=local;
  $('modelProviderField').hidden=!subscription;
  $('modelTaskTarget').textContent=subscription?tr("适用于右侧选中的订阅工具"):tr("适用于当前选择的模型");
  const guide=showLocalVisionGuide&&local&&!subscription;
  $('localVisionGuide').hidden=!guide;
  if(guide)modelName.setAttribute('aria-describedby','localVisionGuide');
  else modelName.removeAttribute('aria-describedby');
  $('testModel').textContent=subscription?tr("测试 ")+name:tr("测试连接");
  $('modelActionConnection').textContent=subscription?tr("保存订阅设置"):local?tr("配置本地 API"):tr("配置远程 API");
  refreshVision();
}
function selectSubscriptionProvider(provider){
  if(provider!==subscriptionProvider){
    subscriptionDrafts[subscriptionProvider]=readTaskOptions();subscriptionProvider=provider;
    applyTaskOptions(subscriptionDrafts[provider]);
  }
  modelProviderSelect.value=provider;modelProviderPicker.sync();
  $('testResult').hidden=true;modelHint();
}
modelProviderSelect.addEventListener('change',()=>selectSubscriptionProvider(modelProviderSelect.value));
$('modelForm').elements.vision.addEventListener('change',e=>{
  visionDraft=e.target.checked?'on':'off';
  refreshVision();
});
$('configureLocalVision').addEventListener('click',()=>{
  showLocalVisionGuide=true;
  const mode=$('modelMode');
  selectModelSource('api');
  if(mode.value!=='local'){
    mode.value='local';
    mode.dispatchEvent(new Event('change',{bubbles:true}));
    modePicker.sync();
  }
  modelName.focus();
  if(!modelOptions.hidden)modelOptions.click();
});
$('modelForm').elements.mode.addEventListener('change',()=>{
  const f=$('modelForm').elements;
  const remote=f.mode.value==='remote';
  const found=state.profiles?.[f.mode.value];
  f.base.value=found?.base??(remote?'https://api.openai.com/v1':'http://127.0.0.1:11434/v1');
  f.model.value=found?.model??'';applyVisionPreference(found);
  f.contextWindow.value=found?.contextWindow??'';
  apiEffortValue=found?.reasoningEffort??'';
  syncApiEffort();setModelNames();$('testResult').hidden=true;modelHint();
});
function editModelEndpoint(){
  clearTimeout(visionTimer);visionRequest=null;
  apiEffortValue='';syncApiEffort();$('testResult').hidden=true;
  resetVisionForModel($('modelMode').value,modelName.value.trim());renderVision(null);
}
$('modelBase').addEventListener('input',()=>{setModelNames();editModelEndpoint();});
modelName.addEventListener('input',editModelEndpoint);
modelName.addEventListener('change',()=>{editModelEndpoint();refreshVision();});
for(const id of ['modelBase','modelKey','clearField'])$(id).addEventListener('change',()=>refreshVision());
$('resetVision').addEventListener('click',()=>{visionDraft='auto';refreshVision();});
$('retryVision').addEventListener('click',()=>refreshVision(true));
codexModelSelect.addEventListener('change',()=>{codexEffortValue='';syncCodexEffort();selectSubscriptionProvider('codex');resetVisionForModel('codex',codexModelSelect.value);refreshVision();});
function changeCursorVision(){
  selectSubscriptionProvider('cursor');
  resetVisionForModel('cursor',selectedCursorModel());refreshVision();
}
cursorModelSelect.addEventListener('change',()=>{syncCursorEffort();changeCursorVision();});
effortControls.cursor.select.addEventListener('change',changeCursorVision);
function savedModel(mode,snapshot=state){
  return snapshot?.profiles?.[mode]??(snapshot?.model.mode===mode?snapshot.model:undefined);
}
function currentModel(mode,profile){
  return state?.model.mode===mode&&profile&&['model','base','vision','visionMode','maxSteps','reasoningEffort','contextWindow'].every(key=>state.model[key]===profile[key]);
}
function initModelForm({source,mode,provider}={}){
  const f=$('modelForm').elements,m=state.model;
  showLocalVisionGuide=false;
  clearTimeout(visionTimer);visionRequest=visionResult=null;
  source??=isSubscription(m.mode)?'subscription':'api';
  const apiMode=mode??(!isSubscription(m.mode)?m.mode:state.profiles?.local?'local':state.profiles?.remote?'remote':'local');
  const apiSettings=savedModel(apiMode)??{mode:apiMode,base:apiMode==='remote'?'https://api.openai.com/v1':'http://127.0.0.1:11434/v1',model:''};
  for(const k of ['mode','base','model'])f[k].value=apiSettings[k];
  subscriptionDrafts={codex:savedModel('codex')??{},cursor:savedModel('cursor')??{}};
  apiTaskDraft=apiSettings;modelSource=source;
  subscriptionProvider=provider??(isSubscription(m.mode)?m.mode:'codex');
  modelProviderSelect.value=subscriptionProvider;modelProviderPicker.sync();
  applyTaskOptions(source==='subscription'?subscriptionDrafts[subscriptionProvider]:apiSettings);
  codexEffortValue=savedModel('codex')?.reasoningEffort??'';
  apiEffortValue=apiSettings.reasoningEffort??'';
  setCodexModels(codexCatalog,savedModel('codex')?.model??'默认');
  setCursorModels(cursorCatalog,savedModel('cursor')?.model||'auto');syncApiEffort();
  f.apiKey.value='';f.clearKey.checked=false;
  modePicker.sync();setModelNames();
  selectModelSource(source);
}
function showModels({source,mode,provider}){
  openSettings('model',quickModelAnchor??document.activeElement,{source,mode,provider});
  if(provider){
    const status=$(provider==='codex'?'checkCodexSubscription':'checkCursorSubscription');
    status.focus();
  }else if(mode)$('modelBase').focus();
}
const quickModelPopup=$('composerModelPicker');
if(supportsPicker)quickModelPopup.popover='manual';
const quickModelTabs={api:['quickApiTab','quickApiPanel'],subscription:['quickSubscriptionTab','quickSubscriptionPanel']};
const quickModelOptions={local:[tr("本地 API"),'monitor'],remote:[tr("远程 API"),'network'],codex:['Codex','model'],cursor:['Cursor','control']};
let quickModelAnchor=null,quickModelSource='api',modelSwitchPending=false;
const quickModelRows=Object.fromEntries(Object.entries(quickModelOptions).map(([mode,[label,image]])=>{
  const row=el('button'),copy=el('span'),detail=el('small'),badge=el('span');
  row.type='button';row.className='menu-item composer-model-option';row.dataset.mode=mode;
  copy.className='model-option-copy';badge.className='model-option-status';
  copy.append(el('span',label),detail);row.append(icon(image),copy,badge);
  $(quickModelTabs[mode==='local'||mode==='remote'?'api':'subscription'][1]).append(row);
  row.addEventListener('click',()=>void pickQuickModel(mode));
  return [mode,{row,detail,badge}];
}));
function drawQuickModels(){
  for(const [mode,{row,detail,badge}] of Object.entries(quickModelRows)){
    const label=quickModelOptions[mode][0],profile=savedModel(mode),data=subscriptionStatusCache[mode]?.data;
    const auth=data?.state??(subscriptionStatusFailures[mode]?'unavailable':null);
    const subscription=isSubscription(mode),checking=subscription&&!auth;
    const ready=subscription?quickSubscriptionReady(mode):Boolean(profile?.model);
    let text=profile?.model??'',status=profile?.model?tr("可切换"):tr("去配置"),tone=profile?.model?'neutral':'warning';
    if(subscription){
      if(checking){status=tr("检测中…");tone='neutral';}
      else if(ready){status=tr("已就绪");tone='success';}
      else{
        status=auth==='unsupported'?tr("暂不可用"):auth==='missing'?tr("未安装 CLI"):auth==='login'?tr("未登录"):auth==='api'?tr("需订阅登录"):data?.taskReady===false&&['chatgpt','connected'].includes(auth)?tr("暂不可用"):tr("需检查登录");tone='warning';
      }
    }
    const selected=ready&&currentModel(mode,profile);
    if(selected){status=tr("当前使用");tone='success';}
    if(subscription)text=subscriptionModelName(mode,profile?.model);
    detail.hidden=!text;detail.textContent=text;detail.title=text;
    badge.textContent=status;badge.dataset.tone=tone;
    row.disabled=checking||modelSwitchPending;
    row.setAttribute('aria-current',String(selected));row.title=ready?label+' · '+status:tr("打开模型设置 · ")+label;
  }
}
function quickSubscriptionReady(mode){return subscriptionTaskReady(mode,subscriptionStatusCache[mode]?.data);}
function positionQuickModelPicker(){
  if(!quickModelAnchor)return;
  if(!quickModelAnchor.getClientRects().length||$('mainPane').inert){closeQuickModelPicker();return;}
  const anchor=quickModelAnchor.getBoundingClientRect(),width=quickModelPopup.offsetWidth;
  const w=document.documentElement.clientWidth,h=document.documentElement.clientHeight,pad=10,gap=6;
  if(anchor.bottom<=0||anchor.top>=h){closeQuickModelPicker();return;}
  const below=h-anchor.bottom-pad-gap,above=anchor.top-pad-gap;
  const flip=below<quickModelPopup.scrollHeight&&above>below;
  Object.assign(quickModelPopup.style,{left:Math.min(w-width-pad,Math.max(pad,anchor.right-width))+'px',
    maxHeight:Math.max(0,flip?above:below)+'px',top:flip?'auto':anchor.bottom+gap+'px',bottom:flip?h-anchor.top+gap+'px':'auto'});
}
function closeQuickModelPicker(restoreFocus=false){
  if(!quickModelAnchor)return;
  const anchor=quickModelAnchor;quickModelAnchor=null;
  anchor.setAttribute('aria-expanded','false');
  if(supportsPicker)quickModelPopup.hidePopover();
  quickModelPopup.hidden=true;
  if(restoreFocus&&anchor.getClientRects().length)anchor.focus({preventScroll:true});
}
function selectQuickModelSource(source){
  quickModelSource=source;
  for(const [name,[tab,panel]] of Object.entries(quickModelTabs)){
    const active=name===source;
    $(tab).setAttribute('aria-selected',String(active));$(tab).tabIndex=active?0:-1;$(panel).hidden=!active;
  }
  drawQuickModels();positionQuickModelPicker();
  $(quickModelTabs[source][0]).focus({preventScroll:true});
  if(source==='subscription')for(const provider of subscriptionProviders)void loadSubscriptionStatus(provider).catch(()=>{});
}
function openQuickModelPicker(anchor){
  if(!state||modelSwitchPending)return;
  if(quickModelAnchor===anchor){closeQuickModelPicker(true);return;}
  closeQuickModelPicker();openPicker?.close();menu(null);
  quickModelAnchor=anchor;
  quickModelPopup.hidden=false;
  if(supportsPicker)quickModelPopup.showPopover();
  anchor.setAttribute('aria-expanded','true');
  selectQuickModelSource(isSubscription(state.model.mode)?'subscription':'api');
}
async function pickQuickModel(mode){
  if(!state||modelSwitchPending)return;
  const subscription=isSubscription(mode);
  const provider=subscription?mode:undefined;
  const route=()=>showModels(subscription?{source:'subscription',provider}:{source:'api',mode});
  const profile=savedModel(mode);
  if(subscription?!quickSubscriptionReady(mode):!profile?.model){route();return;}
  if(currentModel(mode,profile)){closeQuickModelPicker(true);return;}
  if(state.activeTask){toast(tr("先暂停正在执行的任务，再切换模型。"),'error');return;}
  modelSwitchPending=true;drawQuickModels();
  try{
    await api('model',{op:'activate',mode});
    closeQuickModelPicker(true);await refresh();toast(tr("已切换到 ")+quickModelOptions[mode][0]+'。','success');
  }catch(e){
    if((e.rawMessage??e.message).includes('请先在模型设置')||subscription&&(e.rawMessage??e.message).includes('请先登录')){
      if(subscription){
        delete subscriptionStatusCache[provider];delete subscriptionStatusFailures[provider];
        try{sessionStorage.removeItem(subscriptionStatusKey(provider));}catch{}
      }
      await refresh();route();
    }
    else toast(e.message,'error');
  }finally{modelSwitchPending=false;if(quickModelAnchor)drawQuickModels();}
}
for(const id of ['modelShortcut','chatModelShortcut'])$(id).addEventListener('click',e=>openQuickModelPicker(e.currentTarget));
for(const [source,[id,panel]] of Object.entries(quickModelTabs)){
  $(id).addEventListener('click',()=>selectQuickModelSource(source));
  $(id).addEventListener('keydown',e=>{
    if(e.key==='ArrowDown'){
      const row=$(panel).querySelector('button:not(:disabled)');
      if(row){e.preventDefault();row.focus();}
      return;
    }
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    e.preventDefault();selectQuickModelSource(e.key==='Home'?'api':e.key==='End'?'subscription':quickModelSource==='api'?'subscription':'api');
  });
}
quickModelPopup.addEventListener('keydown',e=>{
  const row=e.target.closest('.composer-model-option');
  if(!row||!['ArrowUp','ArrowDown'].includes(e.key))return;
  const [tab,panel]=quickModelTabs[quickModelSource];
  const rows=[...$(panel).querySelectorAll('button:not(:disabled)')];
  const next=rows[rows.indexOf(row)+(e.key==='ArrowDown'?1:-1)];
  e.preventDefault();
  if(next)next.focus();else if(e.key==='ArrowUp')$(tab).focus();
});
document.addEventListener('pointerdown',e=>{
  if(quickModelAnchor&&!quickModelAnchor.contains(e.target)&&!quickModelPopup.contains(e.target))closeQuickModelPicker();
});
document.addEventListener('focusin',e=>{
  if(quickModelAnchor&&!quickModelAnchor.contains(e.target)&&!quickModelPopup.contains(e.target))closeQuickModelPicker();
});
window.addEventListener('resize',positionQuickModelPicker);
$('mainPane').addEventListener('scroll',()=>{
  positionQuickModelPicker();
},{passive:true});
on('testModel',async()=>{
  const out=$('testResult');showFeedback(out,tr("正在连接模型服务…"));
  const settings=readModelForm(),version=settingsVersion;
  const isCurrent=()=>!out.hidden&&settingsDialog.open&&settingsVersion===version&&['mode','base','model','apiKey','visionMode','reasoningEffort'].every(k=>readModelForm()[k]===settings[k]);
  try{
    const x=await api('model/test',settings);
    if(!isCurrent())return;
    showFeedback(out,x.message+(x.output?'：'+x.output:'')+(x.models?.length?tr(" · 找到 ")+x.models.length+tr(" 个模型"):''),'success');
    if(!isSubscription(settings.mode))setModelNames(x.models??[]);
  }catch(e){if(isCurrent())showFeedback(out,e.message,'error');}
});
$('modelForm').addEventListener('submit',e=>{
  e.preventDefault();const version=settingsVersion;
  void busy($('saveModel'),async()=>{
    const settings=readModelForm();
    if(isSubscription(settings.mode)){
      const other=settings.mode==='cursor'?'codex':'cursor';
      settings.companion=subscriptionForm(other,subscriptionDrafts[other]);
    }
    const saved=await api('model',settings);
    closeAfterSettingsAction('model',version);await refresh();
    toast(saved.active===false?tr("订阅设置已保存，当前任务模型不变。"):tr("模型设置已保存。"),'success');
  });
});
const taskChoices=[...$('newTaskMenu').querySelectorAll('[data-task-mode]')];
const draftModeControl=$('chooseTaskMode');
const draftModePicker=supportsPicker?makePicker(draftModeControl,draftModeControl,'chooseTaskMode',selectDraftMode,{align:'start',maxWidth:240}):null;
function openDraftMode(edge=0){
  if(!requireWorkspace())return;
  menu(null);
  if(!draftModePicker){openTaskTypeMenu();return;}
  draftModePicker.show(Object.entries(taskModes).map(([value,mode])=>({value,text:mode.label,icon:value==='chat'?'chat':'play'})),draftMode,edge);
}
function requireWorkspace(){
  if(shownVM())return true;
  toast(state?tr("请先选择虚拟机。"):tr("正在连接本机，请稍等。"));
  workspaceVMPicker.open();
  return false;
}
function openTaskTypeMenu(index=0){
  if(!requireWorkspace())return;
  if(phone.matches&&!sidebarOpen)setSidebar(true,false);
  menu('newTaskMenu');taskChoices[index].focus();
}
$('newTask').addEventListener('click',()=>{
  if(openMenu==='newTaskMenu'){menu(null);$('newTask').focus();}
  else openTaskTypeMenu();
});
draftModeControl.addEventListener('click',()=>draftModePicker?.visible?draftModePicker.close():openDraftMode());
draftModeControl.addEventListener('keydown',event=>draftModePicker?.keys(event,openDraftMode));
$('draftVMChoice').addEventListener('click',()=>{
  if(!sidebarOpen)setSidebar(true,false);
  workspaceVMPicker.open();
});
$('newTask').addEventListener('keydown',e=>{
  if(!['ArrowDown','ArrowUp'].includes(e.key))return;
  e.preventDefault();openTaskTypeMenu(e.key==='ArrowUp'?taskChoices.length-1:0);
});
$('newTaskMenu').addEventListener('keydown',e=>{
  if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
  const delta=e.key==='ArrowDown'?1:-1;
  const index=e.key==='Home'?0:e.key==='End'?taskChoices.length-1:(taskChoices.indexOf(document.activeElement)+delta+taskChoices.length)%taskChoices.length;
  e.preventDefault();taskChoices[index].focus();
});
function renderDraft(){
  const machine=shownVM(),mode=machine?taskModes[draftMode]:null;
  const start=$('chooseTaskMode'),chevron=icon('chevron');chevron.classList.add('context-chevron');
  start.replaceChildren(icon(mode?(draftMode==='chat'?'chat':'play'):'compose'),el('span',mode?.label??tr("选择任务类型")),chevron);
  start.setAttribute('aria-haspopup','listbox');
  start.setAttribute('aria-controls',draftModePicker?'chooseTaskMode-options':'newTaskMenu');
  $('draftVMName').textContent=machine?workspaceName(machine):tr("选择虚拟机");
  $('draftHeadingStart').textContent=mode?.start??tr("让");$('draftHeadingEnd').textContent=mode?.end??tr("做什么？");
  $('goal').disabled=!mode;
  $('goal').placeholder=mode?.placeholder??(machine?tr("选择任务类型，开始工作…"):tr("选择一台虚拟机，开始工作…"));
  $('goal').setAttribute('aria-label',draftMode==='chat'?tr("聊天消息"):tr("任务目标"));
  $('submitTask').setAttribute('aria-label',mode?.send??tr("下达任务"));$('submitTask').title=tr("回车")+(mode?.send??tr("下达任务"))+tr(" · Shift+Enter 换行");
  $('goal').value=mode?(sessionStorage.getItem(draftKey(workspaceVmId,draftMode))??''):'';
  for(const button of document.querySelectorAll('[data-draft-mode]'))button.setAttribute('aria-pressed',String(Boolean(mode)&&button.dataset.draftMode===draftMode));
}
function selectDraftMode(mode){
  if(!requireWorkspace())return;
  draftMode=mode;
  sessionStorage.setItem(draftModeKey(workspaceVmId),draftMode);
  if(phone.matches)setSidebar(false,false);
  renderDraft();chooseTask('');$('goal').focus();
}
for(const choice of taskChoices)choice.addEventListener('click',()=>selectDraftMode(choice.dataset.taskMode));
for(const choice of document.querySelectorAll('[data-draft-mode]'))choice.addEventListener('click',()=>selectDraftMode(choice.dataset.draftMode));
$('goal').addEventListener('input',()=>{
  if(draftMode&&workspaceVmId)sessionStorage.setItem(draftKey(workspaceVmId,draftMode),$('goal').value);
  disabled('submitTask',!draftMode||!shownVM()||!state?.model.model||!$('goal').value.trim());
});
$('taskForm').addEventListener('submit',e=>{
  e.preventDefault();
  if(modelSwitchPending){toast(tr("模型正在切换，请稍等。"));return;}
  if($('submitTask').disabled||!draftMode||!requireWorkspace())return;
  const mode=draftMode,goal=$('goal').value,vmId=workspaceVmId;
  const key=draftKey(vmId,mode),modeKey=draftModeKey(vmId);
  void busy($('submitTask'),async()=>{
    const data=await api('tasks',{goal,mode,vmId});
    if(sessionStorage.getItem(key)===goal)sessionStorage.removeItem(key);
    if(!selected&&mode===draftMode&&vmId===workspaceVmId&&goal===$('goal').value){
      selected=createdTaskId=data.id;sessionStorage.setItem(threadKey(vmId),selected);
      draftMode='';sessionStorage.removeItem(modeKey);
      detailVersion++;renderDraft();
    } else if(vmId!==workspaceVmId&&sessionStorage.getItem(modeKey)===mode&&sessionStorage.getItem(key)===null&&!sessionStorage.getItem(threadKey(vmId))){
      sessionStorage.setItem(threadKey(vmId),data.id);
      sessionStorage.removeItem(modeKey);
    }
    await refresh();
  });
});
function enterToSend(input,form,button){
  input.addEventListener('keydown',e=>{
    if(e.key!=='Enter'||e.shiftKey||e.isComposing||e.keyCode===229)return;
    e.preventDefault();
    if(!e.repeat&&!button.disabled)form.requestSubmit();
  });
}
enterToSend($('goal'),$('taskForm'),$('submitTask'));
$('history').addEventListener('click',e=>{
  const button=e.target.closest('button');
  if(!button)return;
  if(button.dataset.menuType){openLibraryMenu(button,button.dataset.menuType,button.dataset.id);return;}
  if(button.dataset.toggleGroup!==undefined){
    const group=button.dataset.toggleGroup;
    if($('historySearch').value.trim())return;
    collapsedGroups.has(group)?collapsedGroups.delete(group):collapsedGroups.add(group);
    localStorage.setItem('robot-collapsed-groups',JSON.stringify([...collapsedGroups]));
    renderLibrary();[...$('history').querySelectorAll('button[data-toggle-group]')].find(b=>b.dataset.toggleGroup===group)?.focus();return;
  }
  if(!button.dataset.task)return;
  if(selectionMode){
    const id=button.dataset.task;
    historyPicks.has(id)?historyPicks.delete(id):historyPicks.add(id);
    renderLibrary();return;
  }
  if(phone.matches)setSidebar(false);
  chooseTask(button.dataset.task);
});
$('taskMenuButton').addEventListener('click',()=>openLibraryMenu($('taskMenuButton'),'task',selected));
$('historySearch').addEventListener('input',renderLibrary);
$('historyBatchDone').addEventListener('click',()=>setSelectionMode(false));
for(const [container,picks,renderList,selectAll] of [
  ['history',historyPicks,renderLibrary,'historySelectAll'],
  ['archivedSessions',archivePicks,renderArchived,'archiveSelectAll']
]){
  $(container).addEventListener('change',e=>{
    const input=e.target.closest('input[data-pick]');
    if(!input)return;
    const id=input.dataset.pick;
    input.checked?picks.add(id):picks.delete(id);renderList();
  });
  $(selectAll).addEventListener('click',()=>{
    const boxes=Array.from($(container).querySelectorAll('input[data-pick]')),all=boxes.every(box=>box.checked);
    for(const box of boxes)all?picks.delete(box.dataset.pick):picks.add(box.dataset.pick);
    renderList();
  });
}
on('historyBatchArchive',async()=>{
  const count=await applyBatch('archive',Array.from(historyPicks));
  await refresh();batchNotice('archive',count);
});
$('historyBatchMove').addEventListener('click',()=>showBatchDialog('move',Array.from(historyPicks)));
$('historyBatchDelete').addEventListener('click',()=>showBatchDialog('delete',Array.from(historyPicks)));
$('archiveSearch').addEventListener('input',renderArchived);
$('archivedSessions').addEventListener('click',e=>{
  const button=e.target.closest('button');
  if(button?.dataset.openArchive){
    settingsDialog.close();
    if(phone.matches)setSidebar(false);
    chooseTask(button.dataset.openArchive);
  }else if(button?.dataset.restoreArchive){
    void busy(button,async()=>{
      const count=await applyBatch('restore',[button.dataset.restoreArchive]);
      await refresh();batchNotice('restore',count);
    });
  }
});
on('archiveBatchRestore',async()=>{
  const count=await applyBatch('restore',Array.from(archivePicks));
  await refresh();batchNotice('restore',count);
});
$('archiveBatchDelete').addEventListener('click',()=>showBatchDialog('delete',Array.from(archivePicks)));
$('createGroup').addEventListener('click',()=>showLibraryDialog('group','create',null));
on('pauseTask',async()=>{await api('tasks/'+selected,{op:'pause'});await refresh();});
on('resumeTask',async()=>{await api('tasks/'+selected,{op:'resume'});await refresh();});
for(const [button,outcome] of [['reviewApplied','applied'],['reviewNotApplied','not_applied']])on(button,async()=>{
  const id=selected,receipt=Number($('taskRecovery').dataset.receipt);
  if(!id||!receipt)return;
  await api('tasks/'+id,{op:'review',receipt,outcome});
  await refresh();toast(tr("已记录现场核对结果。"),'success');
});
$('chatInput').addEventListener('input',()=>{
  if(!selected)return;
  sessionStorage.setItem('robot-chat-draft:'+selected,$('chatInput').value);
  disabled('sendChat',!$('chatInput').value.trim());
});
enterToSend($('chatInput'),$('chatForm'),$('sendChat'));
$('chatForm').addEventListener('submit',e=>{
  e.preventDefault();
  if(modelSwitchPending){toast(tr("模型正在切换，请稍等。"));return;}
  if($('sendChat').disabled||!selected)return;
  const id=selected,text=$('chatInput').value;
  void busy($('sendChat'),async()=>{
    try {
      await api('tasks/'+id+'/messages',{text});
      if(sessionStorage.getItem('robot-chat-draft:'+id)===text)sessionStorage.removeItem('robot-chat-draft:'+id);
      if(id===selected&&$('chatInput').value===text)$('chatInput').value='';
      await refresh();
      if(id===selected){$('taskDetail').scrollTop=$('taskDetail').scrollHeight;$('chatInput').focus();}
    } finally {if(id===selected)disabled('sendChat',!$('chatInput').value.trim());}
  }).then(()=>disabled('sendChat',!$('chatInput').value.trim()));
});
on('olderMessages',async()=>{
  const view=chatView;
  if(!view||view.before==null||view.loading)return;
  view.loading=true;
  try {
    const {messages,before}=await api('tasks/'+view.id+'/messages?before='+view.before);
    if(chatView!==view||selected!==view.id)return;
    const scroller=$('taskDetail'),oldHeight=scroller.scrollHeight,oldTop=scroller.scrollTop;
    view.before=before;view.olderLoaded=true;
    for(const message of messages)view.items.set(message.id,message);
    await loadDetail();
    if(chatView===view)scroller.scrollTop=oldTop+scroller.scrollHeight-oldHeight;
  } finally {view.loading=false;}
});
function fileEmpty(text){const placeholder=el('p',text);placeholder.className='empty-list';$('fileList').replaceChildren(placeholder);}
function renderFilePath(){
  const nav=$('filePath'),parts=el('div');parts.className='file-path-parts';
  const crumb=(name,target)=>{
    const b=el('button',name);b.type='button';b.className='file-crumb';b.title=target;b.dataset.path=target;
    b.disabled=!filesReady;
    if(target===filePath)b.setAttribute('aria-current','location');
    return b;
  };
  const root=crumb('/','/');root.setAttribute('aria-label',tr("根目录 /"));
  let target='';
  for(const part of filePath.split('/').filter(Boolean)){
    const sep=el('span','/');sep.className='file-crumb-separator';sep.setAttribute('aria-hidden','true');
    if(target)parts.append(sep);
    target+='/'+part;parts.append(crumb(part,target));
  }
  nav.title=filePath;nav.replaceChildren(root,parts);parts.scrollLeft=parts.scrollWidth;
  $('editFilePath').disabled=!filesReady;
  for(const [id,path] of [['outputShortcut',outputPath],['inboxShortcut',inboxPath]]){
    const b=$(id);b.disabled=!filesReady;
    if(filePath===path)b.setAttribute('aria-current','location');else b.removeAttribute('aria-current');
  }
}
function showFilePathEditor(show,focus=false){
  $('filePathBar').hidden=show;$('filePathForm').hidden=!show;
  if(show){const input=$('filePathInput');input.value=filePath;input.focus();input.select();}
  else if(focus)$('editFilePath').focus();
}
function fileRow({name,kind}){
  const directory=kind==='directory',download=kind==='file';
  const row=el(directory?'button':download?'a':'div');
  row.className='file-item';row.title=name;
  if(directory){row.type='button';row.dataset.path=(filePath==='/'?'':filePath)+'/'+name;}
  if(download){
    row.href='/api/files/download?'+new URLSearchParams({vm:workspaceVmId,path:(filePath==='/'?'':filePath)+'/'+name});
    row.download=name;
  }
  row.append(icon(directory?'folder':'file'),el('span',name));
  if(directory||download)row.append(icon(directory?'chevron':'down'));
  else row.append(el('small',kind==='link'?tr("不可用的链接"):kind==='unknown'?tr("不支持的文件名"):tr("特殊文件")));
  return row;
}
async function loadFiles(target=filePath,{append=false,focus=false}={}){
  if(!filesReady||(append&&(fileOffset===null||fileRequest)))return;
  fileRequest?.abort();
  const request=fileRequest=new AbortController(),list=$('fileList'),more=$('moreFiles');
  list.setAttribute('aria-busy','true');more.disabled=true;
  if(!fileItems)fileEmpty(tr("正在读取…"));
  try {
    const query=new URLSearchParams({vm:workspaceVmId,path:target,offset:append?fileOffset:0});
    const data=await api('files?'+query,undefined,{signal:request.signal});
    if(fileRequest!==request)return;
    const changed=data.path!==filePath,start=!fileItems;
    const update=changed||JSON.stringify(fileItems)!==JSON.stringify(data.items);
    filePath=data.path;fileOffset=data.nextOffset;
    if(append){
      const seen=new Set(fileItems.map(item=>item.name));
      const added=data.items.filter(item=>!seen.has(item.name));
      fileItems.push(...added);list.append(...added.map(fileRow));
    } else {
      fileItems=data.items;
      if(update){
        if(fileItems.length)list.replaceChildren(...fileItems.map(fileRow));
        else fileEmpty(tr("此目录为空"));
      }
    }
    if(changed||start){renderFilePath();$('fileContent').scrollTop=0;}
    if(focus){showFilePathEditor(false);$('filePath').querySelector('[aria-current]').focus();}
    if(append&&fileOffset===null&&document.activeElement===more)list.lastElementChild?.focus();
    more.hidden=fileOffset===null;
  } catch(e){
    if(fileRequest!==request)return;
    if(!fileItems)fileEmpty(e.message);else toast(e.message,'error');
  } finally {
    if(fileRequest===request){fileRequest=null;list.removeAttribute('aria-busy');more.disabled=false;}
  }
}
function refreshVisibleFiles(){
  if(workspaceOpen&&tab==='files'&&!fileRequest&&(!fileItems||fileItems.length<=200))void loadFiles();
}
for(const id of ['filePath','fileList'])$(id).addEventListener('click',e=>{
  const target=e.target.closest('button[data-path]')?.dataset.path;
  if(target&&target!==filePath)void loadFiles(target,{focus:true});
});
for(const id of ['outputShortcut','inboxShortcut'])
  $(id).addEventListener('click',()=>void loadFiles(id==='outputShortcut'?outputPath:inboxPath,{focus:true}));
$('editFilePath').addEventListener('click',()=>showFilePathEditor(true));
$('filePathForm').addEventListener('submit',e=>{
  e.preventDefault();void loadFiles($('filePathInput').value,{focus:true});
});
$('filePathInput').addEventListener('keydown',e=>{
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();showFilePathEditor(false,true);}
});
$('moreFiles').addEventListener('click',()=>void loadFiles(filePath,{append:true}));
let uploadTrigger='upload',uploadVmId='';
for(const id of ['upload','attach','chatAttach'])$(id).addEventListener('click',()=>{
  uploadTrigger=id;uploadVmId=workspaceVmId;$('fileInput').click();
});
$('fileInput').addEventListener('change',async e=>{
  const file=e.target.files[0],vmId=uploadVmId;e.target.value='';if(!file||!vmId)return;
  await busy($(uploadTrigger),async()=>{
    if(file.size>100*1024*1024)throw Error(tr("单个上传文件不得超过 100 MB"));
    await api('files/upload?'+new URLSearchParams({name:file.name,vm:vmId}),undefined,{method:'POST',body:file});
    if(vmId===workspaceVmId){
      $('uploadedName').textContent=tr("已上传到收件箱：")+file.name;$('uploadReceipt').hidden=false;
      if(filePath===inboxPath)refreshVisibleFiles();
    }
    toast(tr("已上传到 ")+workspaceName(vmEntry(vmId))+tr(" 收件箱：")+file.name,'success');
  });
});
on('refreshFiles',()=>loadFiles());
const settingsDialog=$('settingsDialog'),settingsTabs=$('settingsTabs');
const settingsItems=[...settingsTabs.querySelectorAll('[role="tab"]')];
const settingsPrepared=new Set();
let settingsPage='model',settingsOpener=null,settingsModelRoute,settingsVersion=0;
const settingsIs=page=>settingsDialog.open&&settingsPage===page;
function prepareSettingsPage(){
  if(!state||settingsPrepared.has(settingsPage))return false;
  settingsPrepared.add(settingsPage);
  const active=settingsItems.find(button=>button.dataset.settings===settingsPage);
  $(active.getAttribute('aria-controls')).inert=false;
  if(settingsPage==='model')initModelForm(settingsModelRoute);
  else if(settingsPage==='vm')initVMForm();
  else if(settingsPage==='general'){languageSelect.value=languagePreference();languagePicker.sync();syncAppearance();}
  return true;
}
function selectSettingsPage(page){
  if(settingsPage!==page)openPicker?.close();
  settingsPage=page;
  for(const button of settingsItems){
    const active=button.dataset.settings===page;
    const panel=$(button.getAttribute('aria-controls'));
    button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;
    panel.hidden=!active;panel.inert=!settingsPrepared.has(button.dataset.settings);
  }
  const initialized=prepareSettingsPage();
  if(page==='model'&&!initialized)refreshVision();
  if(page==='sessions')renderArchived();
  else if(page==='vm'&&state&&!initialized)renderVMControls();
  settingsItems.find(button=>button.dataset.settings===page).focus({preventScroll:true});
}
function openSettings(page,opener,modelRoute){
  if(!settingsDialog.open){
    menu(null);closeLibraryMenu();closeQuickModelPicker(true);openPicker?.close();
    settingsOpener=opener;settingsModelRoute=modelRoute;settingsVersion++;
    settingsPrepared.clear();archivePicks.clear();$('archiveSearch').value='';
    settingsDialog.querySelectorAll('.dialog-body,.archive-sessions').forEach(body=>body.scrollTop=0);
    settingsDialog.showModal();
  }
  selectSettingsPage(page);
}
function closeAfterSettingsAction(page,version){
  if(settingsIs(page)&&settingsVersion===version)settingsDialog.close();
}
$('settingsButton').addEventListener('click',e=>openSettings(settingsPage,e.currentTarget));
for(const button of settingsItems)button.addEventListener('click',()=>selectSettingsPage(button.dataset.settings));
settingsTabs.addEventListener('keydown',e=>{
  if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key)||!settingsItems.includes(e.target))return;
  const i=settingsItems.indexOf(e.target),length=settingsItems.length;
  const next=e.key==='Home'?0:e.key==='End'?length-1:(i+(e.key==='ArrowUp'?-1:1)+length)%length;
  e.preventDefault();selectSettingsPage(settingsItems[next].dataset.settings);
});
for(const b of document.querySelectorAll('[data-close]'))b.onclick=()=>$(b.dataset.close).close();
settingsDialog.addEventListener('close',()=>{
  if(settingsDialog.open)return;
  openPicker?.close();
  const fallback=$(phone.matches&&!sidebarOpen?'toggleSidebar':'settingsButton');
  const target=settingsOpener?.getClientRects().length&&!settingsOpener.closest('[inert]')?settingsOpener:fallback;
  target.focus({preventScroll:true});settingsOpener=null;
});
applySidebarWidth();renderFilePath();renderDraft();arrange();
const events=new EventSource('/api/events');events.addEventListener('update',refresh);
events.addEventListener('activity',event=>{liveActivity=JSON.parse(event.data);activityRevision++;renderLiveActivity();});
setInterval(updateActivityClock,1000);
const reopenSettings=sessionStorage.getItem('veyrun.openSettings');
if(reopenSettings==='general'){sessionStorage.removeItem('veyrun.openSettings');openSettings('general',$('settingsButton'));}
function updateMobileViewport(){
  if(!phone.matches){document.documentElement.style.removeProperty('--app-height');return;}
  document.documentElement.style.setProperty('--app-height',(window.visualViewport?.height??window.innerHeight)+'px');
}
window.visualViewport?.addEventListener('resize',updateMobileViewport);window.addEventListener('resize',updateMobileViewport);updateMobileViewport();
setInterval(()=>void refresh(),4800);void refresh();
setInterval(()=>{for(const vm of state?.vms??[])if(vm.owner===client)void api('desktop',{op:'ping',client,vmId:vm.id}).catch(()=>{});},7000);
