'use strict';
const $=id=>document.getElementById(id);
const svg=(paths)=>`<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
const icons={
  plus:svg('<path d="M12 5v14M5 12h14"/>'),check:svg('<path d="m5 12 4 4L19 6"/>'),
  pin:svg('<path d="m9 3 6 0-1 6 4 4v2H6v-2l4-4-1-6Z"/><path d="M12 15v6"/>'),
  collapse:svg('<path d="M5 12h14"/>'),arrow:svg('<path d="M5 12h14m-5-5 5 5-5 5"/>'),
  leaf:svg('<path d="M5 18C1 8 9 3 20 4c1 12-5 19-13 14"/><path d="M4 21 16 9"/>'),
  sun:svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>'),
  more:svg('<circle cx="5" cy="12" r=".7"/><circle cx="12" cy="12" r=".7"/><circle cx="19" cy="12" r=".7"/>'),
  chevron:svg('<path d="m9 5 7 7-7 7"/>'),down:svg('<path d="m5 9 7 7 7-7"/>'),
  close:svg('<path d="m6 6 12 12M6 18 18 6"/>'),info:svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/>'),
  link:svg('<path d="M7 8h5a4 4 0 0 1 0 8H7m10-8h-5a4 4 0 0 0 0 8h5"/>'),
  refresh:svg('<path d="M20 10a8 8 0 1 0-1 7M20 4v6h-6"/>'),
  folder:svg('<path d="M3 7V5h7l2 3h9v12H3V7Z"/>'),
  orb:svg('<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>')
};
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const native=!!window.webkit?.messageHandlers?.native;
let state={version:1,tasks:[],pinned:false}, tab='daily',showDone=false,spotOffset=0,saving=false;
let integrations={},integrationView=false,cloudSetupView=false,firstSetupConsidered=false,cloudNotesWanted=true,modeSelectionView=false,localModePending=false;
let sortSession=null,sortClickUntil=0;
let visualTunerCleanup=null;
let savedTasks=[],toastTimer,lastDay=Nian.day(),loaded=!native;
const send=(type,body={})=>{if(native)window.webkit.messageHandlers.native.postMessage({type,...body});};
if(!native){try{const value=JSON.parse(localStorage.getItem('niannian-preview'));if(value&&Array.isArray(value.tasks))state=value;}catch(e){}}

function toast(text,action){
  clearTimeout(toastTimer);$('toast').innerHTML=`<span>${esc(text)}</span>${action?`<button id="undo-action">${esc(action.label)}</button>`:''}`;
  $('toast').classList.add('visible');if(action)$('undo-action').onclick=()=>{action.run();$('toast').classList.remove('visible');};
  toastTimer=setTimeout(()=>$('toast').classList.remove('visible'),action?9000:3000);
}
function commit(tasks,message){
  if(!loaded)return;
  if(saving){toast('正在保存，稍等一下');return;}
  savedTasks=state.tasks;state={...state,tasks};render();
  if(native){saving=true;send('save',{tasks});setTimeout(()=>{if(saving){toast('保存尚未确认，请先保留应用打开');}},5000);}
  else{try{localStorage.setItem('niannian-preview',JSON.stringify(state));}catch(e){state.tasks=savedTasks;render();toast('浏览器无法保存数据');return;}}
  if(message)toast(message);
}
window.receiveNative=function(payload){
  const changed=JSON.stringify(state.tasks)!==JSON.stringify(payload.state.tasks)||state.pinned!==payload.state.pinned||state.pinMode!==payload.state.pinMode;
  if(changed&&sortSession)cancelTaskSort();
  const previousIntegration=JSON.stringify(integrations);integrations=payload.integration||{};
  state=payload.state;loaded=true;updateListName();document.body.dataset.appearance=state.appearance||'glass';$('layout-bar').hidden=!payload.editingLayout;document.body.classList.toggle('layout-editing',!!payload.editingLayout);
  $('pin').classList.toggle('selected',!!state.pinned);$('pin').setAttribute('aria-pressed',String(!!state.pinned));
  $('pin').title=state.pinned?'取消固定':'固定清单（方式可在右下角选择）';
  if(changed||!$('content').innerHTML)render();
  if(integrationView&&previousIntegration!==JSON.stringify(integrations))integrationSettings();
  if(modeSelectionView&&localModePending&&state.usageMode==='local'){localModePending=false;modeSelectionView=false;send('cloudSetupVisible',{value:false});closeDialog();}
  if(modeSelectionView&&previousIntegration!==JSON.stringify(integrations))usageModeDialog(true);
  if(cloudSetupView&&previousIntegration!==JSON.stringify(integrations))cloudSetup(true);
  if(native&&!firstSetupConsidered&&!payload.storageLocked){firstSetupConsidered=true;if(!state.cloudSetupSeen&&!state.remindersSync?.enabled&&!state.notesSync?.enabled)usageModeDialog();}
  if(payload.storageLocked){$('new-task').disabled=true;toast('原数据无法读取，已暂停写入。请打开资料检查。');}
};
window.saveAcknowledged=function(){saving=false;};
window.nativeError=function(text){localModePending=false;if(saving){state.tasks=savedTasks;saving=false;render();}toast(text);};

function switchTab(value){tab=value;showDone=false;render();$('content').scrollTop=0;}
function row(t){
  const stats=t.kind==='long'&&!t.watchOnly?Nian.steps(state.tasks,t.id):null;
  const parent=state.tasks.find(p=>p.id===t.parentId);
  const parentTitle=parent?.title||t.parentTitle;
  const meta=t.watchOnly?'':t.kind==='long'?(stats.all?`${stats.done}/${stats.all} 步已完成${stats.today?` · 今天 ${stats.today} 步`:''}`:''):(parentTitle?`${icons.link}<span>${esc(parentTitle)}</span>`:'');
  return `<article class="task ${t.completedAt?'done':''}" data-id="${esc(t.id)}"><button class="check" data-action="toggle" aria-label="${t.completedAt?'撤销完成':'完成'}：${esc(t.title)}" aria-pressed="${!!t.completedAt}">${t.completedAt?icons.check:''}</button><div class="task-main"><div class="task-title">${esc(t.title)}</div>${meta?`<div class="task-meta">${meta}</div>`:''}${t.kind==='daily'&&t.day<Nian.day()&&!t.completedAt?'<div class="task-meta carry">昨日未完成</div>':''}</div><div class="task-actions"><button type="button" class="sort-handle" data-sort-handle title="拖动调整顺序，或用上下方向键移动" aria-label="拖动排序：${esc(t.title)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"/></svg></button>${t.kind==='long'&&!t.watchOnly&&!t.completedAt?`<button data-action="step" title="安排到今天" aria-label="将${esc(t.title)}安排到今天">${icons.plus}</button>`:''}<button class="more" data-action="edit" title="编辑或删除" aria-label="编辑${esc(t.title)}">${icons.more}</button></div></article>`;
}
function updateListName(){const name=Nian.listName(state.listName);$('list-name').textContent=name;$('list-name').title=name;document.title=name;}
function render(){
  updateListName();
  const now=new Date(),date=now.toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'});
  $('date').textContent=date.replace('星期','周');
  const daily=Nian.daily(state.tasks),pending=daily.filter(t=>!t.completedAt),completed=daily.filter(t=>t.completedAt);
  const goals=state.tasks.filter(t=>t.kind==='long'&&!t.watchOnly&&!t.completedAt);
  $('watch-count').textContent=state.tasks.filter(t=>t.watchOnly&&!t.completedAt).length;
  $('daily-count').textContent=pending.length;$('long-count').textContent=goals.length;
  for(const kind of ['daily','long','watch']){$('tab-'+kind).classList.toggle('active',tab===kind);$('tab-'+kind).setAttribute('aria-selected',String(tab===kind));}
  $('new-task').placeholder=tab==='daily'?'添加今天的任务':tab==='watch'?'添加长期关注':'添加长期任务';
  let html='';
  if(tab==='daily'){
    const goal=Nian.spotlight(state.tasks,spotOffset);
    if(pending.length){html+=pending.map(row).join('');}
    else html+=`<div class="empty"><p>${completed.length?'已全部完成':'暂无任务'}</p></div>`;
    if(completed.length)html+=`<button class="complete-toggle" data-action="done">${showDone?icons.down:icons.chevron} 已完成 ${completed.length}</button>${showDone?'<div class="done-list">'+completed.map(row).join('')+'</div>':''}`;
    if(goal){html+=`<div class="long-reminder"><div class="section-label"><span>长期</span>${goals.length>1?'<button data-action="rotate">换一个</button>':''}</div><div class="spotlight" data-id="${esc(goal.id)}"><div class="goal-title">${esc(goal.title)}</div><button class="step-button" data-action="step" title="安排到今天">安排到今天${icons.arrow}</button></div></div>`;}
  }else if(tab==='watch'){
    const watches=state.tasks.filter(t=>t.watchOnly);html=watches.length?watches.map(row).join(''):'<div class="empty"><p>想记住的远期事情，先放在这里</p></div>';
  }else{
    const finished=state.tasks.filter(t=>t.kind==='long'&&!t.watchOnly&&t.completedAt);
    if(goals.length)html+=goals.map(row).join('');
    else html+=`<div class="empty"><p>暂无长期任务</p></div>`;
    if(finished.length)html+=`<button class="complete-toggle" data-action="done">${showDone?icons.down:icons.chevron} 已完成 ${finished.length}</button>${showDone?'<div class="done-list">'+finished.map(row).join('')+'</div>':''}`;
  }
  $('content').innerHTML=html;
  $('footnote').textContent=state.pinned?(state.pinMode==='desktop'?'贴在桌面':'始终置顶'):'';
  $('pin').classList.toggle('selected',!!state.pinned);$('pin').setAttribute('aria-pressed',String(!!state.pinned));
}
function closeDialog(){if(visualTunerCleanup){const cleanup=visualTunerCleanup;visualTunerCleanup=null;cleanup();}if(modeSelectionView){modeSelectionView=false;send('cloudSetupVisible',{value:false});send('cloudSetupDismiss');}if(cloudSetupView){cloudSetupView=false;send('cloudSetupVisible',{value:false});send('cloudSetupDismiss');}integrationView=false;$('overlay').classList.remove('visual-tuner','tune-minimized');$('overlay').hidden=true;$('overlay').innerHTML='';$('new-task').focus();}
function dialog(title,body,buttons,preserveFocus=false){
  $('overlay').classList.remove('visual-tuner','tune-minimized');$('overlay').hidden=false;$('overlay').innerHTML=`<form class="dialog" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="dialog-heading"><h2>${esc(title)}</h2><button type="button" data-close aria-label="关闭">${icons.close}</button></div><div class="dialog-body">${body}</div><div class="dialog-actions">${buttons}</div></form>`;
  $('overlay').querySelector('[data-close]').onclick=closeDialog;
  $('overlay').onclick=e=>{if(e.target===$('overlay'))closeDialog();};
  document.querySelectorAll('[data-cancel]').forEach(b=>b.onclick=closeDialog);
  if(!preserveFocus)setTimeout(()=>{const input=$('dialog-input');if(input){input.focus();input.select();}else $('overlay').querySelector('button').focus();},50);
  return $('overlay').querySelector('form');
}
function longDialog(text){
 const form=dialog('新增长期任务',`<label for="dialog-input">长期任务</label><input id="dialog-input" maxlength="180" value="${esc(text)}" required><button type="button" id="split-steps" class="layout-action">拆分步骤</button><div id="split-area" hidden><label for="planned-lines">每行一个步骤</label><textarea id="planned-lines" rows="5" placeholder="整理资料\n完成初稿\n修改定稿"></textarea></div>`,`<button type="button" data-cancel>取消</button><button class="primary" id="save-long" type="submit">直接保存</button>`);
 $('split-steps').onclick=()=>{$('split-area').hidden=!$('split-area').hidden;$('save-long').textContent=$('split-area').hidden?'直接保存':'保存任务与步骤';};
 form.onsubmit=e=>{e.preventDefault();const title=$('dialog-input').value.trim();if(!title)return;const lines=$('split-area').hidden?[]:$('planned-lines').value.split(/\n/).filter(s=>s.trim());const next=Nian.createLong(state.tasks,title,lines);closeDialog();$('new-task').value='';commit(next);};
}
function stepDialog(id){
 const task=state.tasks.find(t=>t.id===id);if(!task||task.completedAt)return;
 const rows=Nian.stepRows(state.tasks,id);
 const alreadyScheduled=Nian.daily(state.tasks).some(t=>t.parentId===id&&t.wholeTask);
 const wholeLabel=alreadyScheduled?'查看今天':'整项加入';
 const stepOptions=rows.map(step=>{
   const completed=!!step.completedAt;
   const status=completed?'已完成':step.scheduled?'已安排今天':'待安排';
   const attributes=completed?'checked disabled':step.scheduled?'disabled':`data-step-id="${esc(step.id)}"`;
   return `<label class="planned-pick">
     <input type="checkbox" ${attributes}>
     <span>${esc(step.title)}<small>${status}</small></span>
   </label>`;
 }).join('');
 const form=dialog('安排到今天',`<div class="context">${esc(task.title)}</div><div class="planned-list">${stepOptions}</div><div class="schedule-options"><button type="button" id="manage-steps" class="layout-action">${rows.length?'编辑步骤':'拆分步骤'}</button><button type="button" id="quick-step" class="layout-action">临时加一步</button></div>`,`<button type="button" data-cancel>取消</button><button type="submit" class="primary" id="schedule-choice">${wholeLabel}</button>`);
 form.classList.add('schedule-dialog');
 $('manage-steps').onclick=()=>manageSteps(id);$('quick-step').onclick=()=>quickStepDialog(id);
 form.onchange=()=>{$('schedule-choice').textContent=form.querySelector('[data-step-id]:checked')?'加入所选':wholeLabel;};
 form.onsubmit=e=>{e.preventDefault();const ids=Array.from(form.querySelectorAll('[data-step-id]:checked')).map(i=>i.dataset.stepId);const next=ids.length?Nian.scheduleSteps(state.tasks,id,ids):Nian.scheduleWhole(state.tasks,id);closeDialog();if(next!==state.tasks)commit(next);switchTab('daily');};
}
function manageSteps(id){
 const task=state.tasks.find(t=>t.id===id);if(!task)return;
 let draft=(task.plannedSteps||[]).map(p=>({...p,title:Nian.stepRows(state.tasks,id).find(r=>r.id===p.id)?.title||p.title}));
 const form=dialog('拆分步骤',`<div class="context">${esc(task.title)}</div><div id="step-editor"></div><button type="button" id="add-plan" class="layout-action">＋ 添加步骤</button><p class="hint">步骤可调整顺序；删除已安排的步骤会保留今日任务，但解除关联。</p>`,`<button type="button" data-cancel>取消</button><button type="submit" class="primary">保存步骤</button>`);
 function read(){form.querySelectorAll('[data-plan-input]').forEach((el,i)=>draft[i].title=el.value);}
 function draw(){ $('step-editor').innerHTML=draft.map((p,i)=>`<div class="plan-edit-row"><input data-plan-input maxlength="180" aria-label="步骤 ${i+1}" value="${esc(p.title)}"><button type="button" data-plan-move="${i}" data-delta="-1" aria-label="上移步骤 ${i+1}" ${i===0?'disabled':''}>↑</button><button type="button" data-plan-move="${i}" data-delta="1" aria-label="下移步骤 ${i+1}" ${i===draft.length-1?'disabled':''}>↓</button><button type="button" data-plan-delete="${i}" aria-label="删除步骤 ${i+1}">×</button></div>`).join('');form.querySelectorAll('[data-plan-delete]').forEach(b=>b.onclick=()=>{read();draft.splice(Number(b.dataset.planDelete),1);draw();});form.querySelectorAll('[data-plan-move]').forEach(b=>b.onclick=()=>{read();const i=Number(b.dataset.planMove),j=i+Number(b.dataset.delta);if(j<0||j>=draft.length)return;[draft[i],draft[j]]=[draft[j],draft[i]];draw();});}
 $('add-plan').onclick=()=>{read();draft.push({title:''});draw();};form.onsubmit=e=>{e.preventDefault();read();const next=Nian.setSteps(state.tasks,id,draft);closeDialog();commit(next);};if(!draft.length)draft.push({title:''});draw();
}
function quickStepDialog(id){
  const task=state.tasks.find(t=>t.id===id);if(!task||task.completedAt)return;
  const form=dialog('安排到今天',`<div class="context">${esc(task.title)}</div><label for="dialog-input">今天具体做什么？</label><input id="dialog-input" maxlength="180" placeholder="例如：先整理一个文件夹" required><p class="hint">完成这一步，长期任务仍会保留。</p>`,`<button type="button" data-cancel>取消</button><button type="submit" class="primary">添加到今天</button>`);
  form.onsubmit=e=>{e.preventDefault();const value=$('dialog-input').value.trim();if(!value)return;try{const next=Nian.add(state.tasks,value,'daily',id);closeDialog();switchTab('daily');commit(next);}catch(error){toast(error.message);}};
}
function editDialog(id){
  const task=state.tasks.find(t=>t.id===id);if(!task)return;
  const form=dialog('编辑任务',`<label for="dialog-input">${task.watchOnly?'长期关注':task.kind==='long'?'长期任务':'今天的任务'}</label><input id="dialog-input" maxlength="180" value="${esc(task.title)}" required>${task.watchOnly?'<div class="mode-options"><button type="button" id="watch-long">转为长期任务</button><button type="button" id="watch-today">加入今天</button></div>':''}`,`<button type="button" id="delete-task" class="danger">删除</button><button type="button" data-cancel>取消</button><button type="submit" class="primary">保存</button>`);
  form.onsubmit=e=>{e.preventDefault();const value=$('dialog-input').value.trim();if(!value)return;closeDialog();commit(Nian.rename(state.tasks,id,value));};
  if(task.watchOnly){$('watch-long').onclick=()=>{closeDialog();commit(Nian.promote(state.tasks,id,'long'));switchTab('long');};$('watch-today').onclick=()=>{closeDialog();commit(Nian.promote(state.tasks,id,'daily'));switchTab('daily');};}
  $('delete-task').onclick=()=>{const previous=state.tasks;closeDialog();commit(Nian.remove(state.tasks,id));toast('已删除',{label:'撤销',run:()=>{if(!saving)commit(previous);}});};
}
function nameDialog(){
 integrationView=false;
 const form=dialog('清单名称',`<label for="dialog-input">名称</label><input id="dialog-input" aria-label="清单名称" maxlength="60" value="${esc(Nian.listName(state.listName))}" placeholder="例如：XX’s to do list" required><p class="hint">可以使用自己的名字，也可以填写任意名称。</p>`,`<button type="button" data-cancel>取消</button><button type="submit" class="primary">保存</button>`);
 form.onsubmit=e=>{e.preventDefault();if(!$('dialog-input').value.trim())return;const name=Nian.listName($('dialog-input').value);if(native)send('listName',{value:name});else{state.listName=name;localStorage.setItem('niannian-preview',JSON.stringify(state));updateListName();}closeDialog();};
}
function help(){
 integrationView=false;
 const mode=state.pinMode||'top',look=state.appearance||'glass',opacity=Math.round((state.opacity??.78)*100);
 const form=dialog('显示设置',`<button type="button" id="rename-list" class="layout-action name-setting"><span>清单名称<small>${esc(Nian.listName(state.listName))}</small></span>${icons.chevron}</button><button type="button" id="edit-layout" class="layout-action">调整大小和位置 ${icons.arrow}</button><label>窗口大小</label><div class="size-options"><button type="button" data-size="compact">紧凑</button><button type="button" data-size="standard">标准</button><button type="button" data-size="large">宽大</button></div><button type="button" id="visual-settings" class="layout-action">外观 · 实时调整 ${icons.arrow}</button><label>固定方式</label><div class="mode-options"><button type="button" data-mode="top" class="${mode==='top'?'selected':''}">始终置顶<small>其他应用上方</small></button><button type="button" data-mode="desktop" class="${mode==='desktop'?'selected':''}">贴在桌面<small>其他应用可以盖住</small></button></div><label class="dock-option"><input id="show-dock" type="checkbox" ${state.showDock!==false?'checked':''}> 在 Dock 显示图标</label><button type="button" id="integrations" class="layout-action">使用方式与同步 ${icons.arrow}</button><div class="interaction-help">×：收起成球。⌘Q：退出应用。<br>隐藏后，点 Dock 或菜单栏「念念」唤醒。<br>退出后，重新打开「念念.app」启动。</div>`,`<button type="button" id="hide-all">隐藏</button><button type="button" id="open-data">资料</button><button type="submit" class="primary">完成</button>`);
 form.onsubmit=e=>{e.preventDefault();closeDialog();};
 $('rename-list').onclick=nameDialog;
 $('integrations').onclick=integrationSettings;
 $('edit-layout').onclick=()=>{closeDialog();send('beginLayout');};
 const sizes={compact:[320,380],standard:[390,510],large:[540,620]};
 form.querySelectorAll('[data-size]').forEach(button=>button.onclick=()=>{const size=sizes[button.dataset.size];closeDialog();send('resizePreset',{width:size[0],height:size[1]});});
 form.querySelectorAll('[data-mode]').forEach(button=>button.onclick=()=>{const mode=button.dataset.mode;closeDialog();if(native)send('setPinMode',{mode});else{state.pinMode=mode;state.pinned=true;localStorage.setItem('niannian-preview',JSON.stringify(state));render();}});
 $('visual-settings').onclick=visualTuner;
 $('show-dock').onchange=e=>{state.showDock=e.target.checked;send('showDock',{value:state.showDock});};
 $('hide-all').onclick=()=>{closeDialog();if(native)send('hide');};$('open-data').onclick=()=>{if(native)send('openData');};
}

function visualProfile(style){
 const base=style==='dark'?{frost:90,brightness:-20,density:18}:{frost:55,brightness:4,density:10};
 return {...base,...(state.appearanceProfiles||{})[style]};
}
function visualTuner(){
 integrationView=false;
 const original=JSON.parse(JSON.stringify({style:state.appearance||'glass',profiles:state.appearanceProfiles||{}}));
 let style=original.style,timer=null,materialValue=visualProfile(original.style).frost;
 const fields=[['brightness','亮暗',-50,50,'更暗','更亮'],['density','底色浓度',0,60,'更透','更实']];
 const form=dialog('实时调整外观',`<div class="mode-options tune-modes"><button type="button" data-tune="glass">浅色</button><button type="button" data-tune="dark">暗色</button></div><label class="material-label">背景磨砂</label><div class="material-options"><button type="button" data-material="55">标准</button><button type="button" data-material="90">浓郁</button></div>${fields.map(([id,label,min,max,left,right])=>`<div class="tune-control"><label for="tune-${id}">${label}<output id="tune-value-${id}"></output></label><input id="tune-${id}" aria-label="${label}" type="range" min="${min}" max="${max}" step="1"><div class="tune-ends"><span>${left}</span><span>${right}</span></div></div>`).join('')}<p class="tune-hint">拖动即预览 · 浅色与暗色分别保存</p>`,`<button type="button" id="tune-preview">查看清单</button><button type="button" id="tune-reset">重置</button><button type="submit" class="primary">保存</button>`);
 $('overlay').classList.add('visual-tuner');
 function apply(preview=false){
  clearTimeout(timer);state.appearance=style;state.appearanceProfiles=state.appearanceProfiles||{};
  state.appearanceProfiles[style]={frost:materialValue,...Object.fromEntries(fields.map(([id])=>[id,Number($('tune-'+id).value)]))};
  document.body.dataset.appearance=style;
  if(native)send('appearance',{style,opacity:state.opacity,profile:state.appearanceProfiles[style],preview});
  else localStorage.setItem('niannian-preview',JSON.stringify(state));
 }
 function refresh(){const value=visualProfile(style);materialValue=value.frost;form.querySelectorAll('[data-material]').forEach(b=>b.classList.toggle('selected',(materialValue<75?55:90)===Number(b.dataset.material)));fields.forEach(([id])=>{$('tune-'+id).value=value[id];$('tune-value-'+id).textContent=(id==='brightness'&&value[id]>0?'+':'')+value[id]+(id==='brightness'?'':'%');});form.querySelectorAll('[data-tune]').forEach(b=>b.classList.toggle('selected',b.dataset.tune===style));document.body.dataset.appearance=style;}
 fields.forEach(([id])=>{const input=$('tune-'+id);input.oninput=()=>{$('tune-value-'+id).textContent=(id==='brightness'&&Number(input.value)>0?'+':'')+input.value+(id==='brightness'?'':'%');clearTimeout(timer);timer=setTimeout(()=>apply(true),35);};input.onchange=()=>apply(false);});
 form.querySelectorAll('[data-material]').forEach(b=>b.onclick=()=>{materialValue=Number(b.dataset.material);apply(false);refresh();});
 form.querySelectorAll('[data-tune]').forEach(b=>b.onclick=()=>{apply(false);style=b.dataset.tune;refresh();apply(false);});
 $('tune-reset').onclick=()=>{state.appearanceProfiles=state.appearanceProfiles||{};delete state.appearanceProfiles[style];refresh();apply(false);};
 $('tune-preview').onclick=()=>{const minimized=$('overlay').classList.toggle('tune-minimized');$('tune-preview').textContent=minimized?'继续调整':'查看清单';};
 visualTunerCleanup=()=>{clearTimeout(timer);apply(false);};
 function finish(){closeDialog();}
 form.onsubmit=e=>{e.preventDefault();finish();};form.querySelector('[data-close]').onclick=finish;
 $('overlay').onclick=e=>{if(e.target===$('overlay'))finish();};
 refresh();
}

function usageModeDialog(preserve=false){
 if(!modeSelectionView)send('cloudSetupVisible',{value:true});
 modeSelectionView=true;cloudSetupView=false;integrationView=false;
 const r=integrations.reminders||{},n=integrations.notes||{},busy=!!r.running||!!n.running||!!integrations.cloud?.connecting,current=integrations.cloud?.mode||'local';
 const form=dialog('选择使用方式',`<p class="hint">两种方式都可以管理今天和长期任务。</p><button type="button" id="mode-local" class="layout-action mode-choice" ${busy?'disabled':''}><span><strong>仅在本机使用</strong><small>无需登录和云端授权，任务保存在这台 Mac。</small></span>${icons.chevron}</button><button type="button" id="mode-cloud" class="layout-action mode-choice"><span><strong>连接 iCloud</strong><small>与 iPhone / iPad 提醒事项同步，可选每月备忘录。</small></span>${icons.chevron}</button>${state.cloudSetupSeen?`<p class="hint">当前：${current==='icloud'?'iCloud 同步':'仅在本机使用'}。切换到本机模式会停止后续同步，已有云端记录保留。</p>`:''}${busy?'<p class="hint" role="status">正在同步，完成后可选择本机模式。</p>':''}`,`<button type="button" id="mode-close">关闭</button>`,preserve);
 $('mode-local').onclick=()=>{localModePending=true;send('useLocal');};
 $('mode-cloud').onclick=()=>{modeSelectionView=false;cloudSetup();};
 $('mode-close').onclick=closeDialog;form.onsubmit=e=>e.preventDefault();
}

function cloudSetup(preserve=false){
 if(!cloudSetupView)send('cloudSetupVisible',{value:true});
 cloudSetupView=true;integrationView=false;
 const c=integrations.cloud||{},r=integrations.reminders||{},n=integrations.notes||{},busy=!!c.connecting,ready=!!c.ready||(!busy&&r.enabled&&(!cloudNotesWanted||n.enabled&&n.archiveOnly&&n.status==='已归档'));
 const selected=$('cloud-account')?.value,accounts=c.accountOptions||(n.accounts||[]).filter(a=>a.isICloud);
 const form=dialog('连接 iPhone / iPad',`<p class="hint">在 Mac 和手机上登录同一 Apple 账户，并开启 iCloud 提醒事项。</p><div class="cloud-step"><span>1</span><div><strong>连接 iCloud</strong><p class="hint">授权后，会创建「念念 · 每日」和「念念 · 长期」。</p></div></div><div class="cloud-step"><span>2</span><div><strong>手机直接勾选</strong><p class="hint">在 iPhone 的「提醒事项」找到这两个列表，两边都可以添加、改名和完成。</p></div></div><label class="dock-option"><input type="checkbox" id="cloud-notes" ${cloudNotesWanted?'checked':''} ${busy||ready?'disabled':''}> 同时保存每月备忘录</label>${busy?`<p class="sync-status" role="status">${esc(c.phase||'正在连接')}…<br><small>如果出现系统授权，请点允许。</small></p>`:''}${c.error?`<p class="hint sync-error" role="status">${esc(c.error)}</p>`:''}${c.needsAccount?`<label for="cloud-account">${c.accountKind==='reminders'?'保存任务的账户':'保存月度记录的账户'}</label><select id="cloud-account">${accounts.map(a=>`<option value="${esc(a.id)}" ${a.id===selected?'selected':''}>${esc(a.name)}</option>`).join('')}</select><button type="button" id="cloud-select" class="layout-action">使用这个账户</button>`:''}${ready?`<p class="sync-status" role="status">已连接。现在在手机勾选一项，稍等片刻确认念念也更新。</p>`:''}<p class="hint">念念运行时约每 15 秒检查，另有 iCloud 同步时间。可以收起成悬浮球继续同步。</p><button type="button" id="cloud-help" class="layout-action">查看苹果的 iCloud 设置说明 ${icons.arrow}</button>`,ready?`<button type="submit" class="primary">开始使用</button>`:`<button type="button" id="cloud-later">稍后设置</button>${!c.needsAccount?`<button type="submit" class="primary" ${busy?'disabled':''}>${c.error?'重试连接':'连接 iCloud'}</button>`:''}`,preserve);
 if($('cloud-notes'))$('cloud-notes').onchange=e=>{cloudNotesWanted=e.target.checked;};
 $('cloud-help').onclick=()=>send('openCloudHelp');
 if($('cloud-later'))$('cloud-later').onclick=closeDialog;
 if($('cloud-select'))$('cloud-select').onclick=()=>send('cloudSelectAccount',{accountId:$('cloud-account').value,service:c.accountKind});
 form.onsubmit=e=>{e.preventDefault();if(ready)closeDialog();else send('cloudConnect',{notesWanted:cloudNotesWanted});};
}

function integrationSettings(){
 if(integrations.cloud?.mode==='local'){integrationView=false;const form=dialog('本机模式',`<p class="hint">任务保存在这台 Mac，当前不连接 iCloud。今天、长期任务、悬浮球和外观设置都可正常使用。</p><button type="button" id="local-mode-settings" class="layout-action">更改使用方式 ${icons.arrow}</button><label>Agent · 标准 MCP</label><p class="hint">本机 Agent 仍可通过 MCP 操作任务。</p><button type="button" id="local-mcp" class="layout-action">打开连接配置 ${icons.folder}</button>`,`<button type="submit" class="primary">完成</button>`);$('local-mode-settings').onclick=()=>usageModeDialog();$('local-mcp').onclick=()=>send('openMCP');form.onsubmit=e=>{e.preventDefault();closeDialog();};return;}
 const priorScroll=$('overlay').querySelector('.dialog-body')?.scrollTop||0,priorFocus=document.activeElement?.id,wasOpen=integrationView;
 integrationView=true;
 const r=integrations.reminders||{},n=integrations.notes||{},accounts=(n.accounts||[]).filter(a=>a.isICloud),selected=$('notes-account')?.value;
 const form=dialog('同步与 Agent',`<button type="button" id="cloud-setup" class="layout-action">使用方式 · iCloud 同步 ${icons.arrow}</button><label>提醒事项 · 双向同步</label><p class="hint">iCloud「念念 · 每日」和「念念 · 长期」。两边均可新增、改名、勾选；打开念念时约每 15 秒同步。</p><div role="status" class="sync-status">${esc(r.status||'未连接')}${r.running?'…':''}</div>${r.error?`<p class="hint sync-error">${esc(r.error)}</p>`:''}<div class="size-options">${!r.enabled?`<button type="button" id="reminders-enable" ${r.running?'disabled':''}>连接提醒事项</button>`:`<button type="button" id="reminders-sync" ${r.running?'disabled':''}>立即同步</button><button type="button" id="reminders-disable" ${r.running?'disabled':''}>停用</button>`}<button type="button" id="reminders-open">打开提醒事项</button></div>${r.conflicts?.length?`<p class="hint">两边同时修改了：${esc([...new Set(r.conflicts.map(c=>c.title))].join('、'))}</p><div class="size-options"><button type="button" data-reminders-resolve="local">冲突处保留念念</button><button type="button" data-reminders-resolve="remote">冲突处保留提醒事项</button></div>`:''}<label>备忘录 · ${n.archiveOnly?'每月记录':'原有同步'}</label><p class="hint">${n.archiveOnly?'每月一篇，保存每日任务与长期任务的完成状态。这里用于回顾，不参与任务修改。':'连接提醒事项后，备忘录自动改为每月归档。'}</p><div role="status" class="sync-status">${esc(n.status||'未启用')}${n.running?'…':''}</div>${n.error?`<p class="hint sync-error">${esc(n.error)}</p>`:''}${!n.enabled?`<button type="button" id="notes-accounts" class="layout-action" ${n.running?'disabled':''}>读取 iCloud 账户</button>${accounts.length?`<select id="notes-account" aria-label="iCloud 账户">${accounts.map(a=>`<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</select><button type="button" id="notes-enable" class="layout-action">启用月度记录</button>`:''}`:`<div class="size-options"><button type="button" id="notes-sync" ${n.running?'disabled':''}>${n.archiveOnly?'立即归档':'立即同步'}</button><button type="button" id="notes-disable">停用</button></div>`}<p class="hint">删除任务可在念念中恢复。从念念移除的提醒事项会保留在「念念 · 已移除」。本地任务文件与月度记录仍保留，退出念念后下次打开继续同步。</p><label>Agent · 标准 MCP</label><p class="hint">Agent 的任务修改也会同步到提醒事项。不绑定模型，无需 API Key。</p><button type="button" id="mcp-folder" class="layout-action">打开连接配置 ${icons.folder}</button>`,`<button type="button" id="back-settings">返回</button><button type="submit" class="primary">完成</button>`,wasOpen);
 if(wasOpen){form.querySelector(".dialog-body").scrollTop=priorScroll;if(priorFocus&&$(priorFocus))$(priorFocus).focus({preventScroll:true});}
 form.onsubmit=e=>{e.preventDefault();closeDialog();};
 if($('reminders-enable'))$('reminders-enable').onclick=()=>send('remindersEnable');
 if($('reminders-sync'))$('reminders-sync').onclick=()=>send('remindersSync');
 if($('reminders-disable'))$('reminders-disable').onclick=()=>send('remindersDisable');
 $('reminders-open').onclick=()=>send('openReminders');
 form.querySelectorAll('[data-reminders-resolve]').forEach(b=>b.onclick=()=>send('remindersResolve',{strategy:b.dataset.remindersResolve}));
 $('cloud-setup').onclick=()=>usageModeDialog();
 $('back-settings').onclick=help;$('mcp-folder').onclick=()=>send('openMCP');
 if($('notes-accounts'))$('notes-accounts').onclick=()=>send('notesAccounts');
 if($('notes-enable'))$('notes-enable').onclick=()=>send('notesEnable',{accountId:$('notes-account').value});
 if($('notes-sync'))$('notes-sync').onclick=()=>send('notesSync');
 if($('notes-disable'))$('notes-disable').onclick=()=>send('notesDisable');
 form.querySelectorAll('[data-resolve]').forEach(b=>b.onclick=()=>send('notesResolve',{strategy:b.dataset.resolve}));
}

$('content').onclick=e=>{
  if(Date.now()<sortClickUntil){e.preventDefault();return;}
  const button=e.target.closest('[data-action]');if(!button)return;
  const action=button.dataset.action,id=button.closest('[data-id]')?.dataset.id;
  if(action==='toggle'){commit(Nian.toggle(state.tasks,id));}
  if(action==='step')stepDialog(id);if(action==='edit')editDialog(id);
  if(action==='rotate'){spotOffset++;render();}if(action==='done'){showDone=!showDone;render();}
  if(action==='go-long'){switchTab('long');$('new-task').focus();}
};
$('tab-daily').onclick=()=>switchTab('daily');$('tab-long').onclick=()=>switchTab('long');$('tab-watch').onclick=()=>switchTab('watch');
$('pin').innerHTML=icons.pin;$('collapse').innerHTML=icons.close;$('settings').innerHTML=icons.more;
document.querySelector('.add-button').innerHTML=icons.plus;
$('pin').onclick=()=>{const next=!state.pinned;if(native)send('pin');else{state.pinned=next;localStorage.setItem('niannian-preview',JSON.stringify(state));render();}};
$('collapse').onclick=()=>{if(native)send('collapse');else toast('Mac 应用中，点击这里收起为悬浮球');};
$('settings').onclick=help;
$('composer').onsubmit=e=>{e.preventDefault();if(saving)return;const text=$('new-task').value.trim();if(!text)return;if(tab==='long'){longDialog(text);return;}commit(tab==='watch'?Nian.watch(state.tasks,text):Nian.add(state.tasks,text,'daily'));$('new-task').value='';$('new-task').focus();};
document.addEventListener('keydown',e=>{
  if(e.isComposing)return;
  if(document.body.classList.contains('layout-editing')&&e.altKey&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();const moves={ArrowLeft:[-10,0],ArrowRight:[10,0],ArrowUp:[0,10],ArrowDown:[0,-10]};send('movePanel',{dx:moves[e.key][0],dy:moves[e.key][1]});return;}
  if(e.key==='Escape'&&sortSession){e.preventDefault();cancelTaskSort();return;}
  if(e.key==='Escape'){e.preventDefault();if(!$('overlay').hidden)closeDialog();else send('collapse');}
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='n'){e.preventDefault();if($('overlay').hidden)$('new-task').focus();}
  if((e.metaKey||e.ctrlKey)&&(e.key==='1'||e.key==='2')&&$('overlay').hidden){e.preventDefault();switchTab(e.key==='1'?'daily':'long');}
});
// Keep unfinished tasks through midnight; completed history remains in the data file.
setInterval(()=>{if(lastDay!==Nian.day()){lastDay=Nian.day();spotOffset=0;render();}},15000);
render();send('ready');

$('finish-layout').onclick=()=>send('finishLayout');
let resizeSession=null,resizeFrame=0;
const grip=$('resize-grip');
grip.onpointerdown=e=>{if(e.button!==0)return;e.preventDefault();resizeSession={id:e.pointerId,x:e.screenX,y:e.screenY,w:innerWidth,h:innerHeight};grip.setPointerCapture(e.pointerId);send('beginLayout');};
grip.onpointermove=e=>{if(!resizeSession||e.pointerId!==resizeSession.id)return;const w=resizeSession.w+e.screenX-resizeSession.x,h=resizeSession.h+e.screenY-resizeSession.y;cancelAnimationFrame(resizeFrame);resizeFrame=requestAnimationFrame(()=>send('resize',{width:w,height:h}));};
function endResize(e){if(!resizeSession||e.pointerId!==resizeSession.id)return;cancelAnimationFrame(resizeFrame);send('resize',{width:resizeSession.w+e.screenX-resizeSession.x,height:resizeSession.h+e.screenY-resizeSession.y});if(grip.hasPointerCapture(e.pointerId))grip.releasePointerCapture(e.pointerId);resizeSession=null;}
grip.onpointerup=endResize;grip.onpointercancel=e=>{if(resizeSession&&e.pointerId===resizeSession.id)resizeSession=null;};
grip.onclick=e=>{if(e.detail===0)help();};

// Pointer sorting keeps the task's check/edit controls as ordinary clicks.
function reorderTasks(id,targetId,after){
 if(saving||!loaded)return;
 const tasks=Nian.reorder(state.tasks,id,targetId,after);
 if(tasks.every((t,i)=>t.id===state.tasks[i].id))return;
 savedTasks=state.tasks;state={...state,tasks};render();
 if(native){saving=true;send('reorder',{id,targetId,after});}
 else{try{localStorage.setItem('niannian-preview',JSON.stringify(state));}catch(e){state.tasks=savedTasks;render();toast('无法保存顺序');}}
}
function cancelTaskSort(){
 const session=sortSession;if(!session)return;sortSession=null;
 cancelAnimationFrame(session.frame);session.ghost?.remove();
 document.querySelectorAll('.sort-source,.sort-before,.sort-after').forEach(el=>el.classList.remove('sort-source','sort-before','sort-after'));
 document.body.classList.remove('sorting-tasks');
 if($('content').hasPointerCapture(session.pointerId))$('content').releasePointerCapture(session.pointerId);
}
function updateTaskSort(){
 const session=sortSession;if(!session?.active)return;
 const content=$('content'),box=content.getBoundingClientRect();
 const rows=Array.from(content.querySelectorAll('.task')).filter(el=>{
  const task=state.tasks.find(t=>t.id===el.dataset.id);
  return task&&task.id!==session.id&&task.kind===session.kind&&!!task.watchOnly===session.watchOnly&&!!task.completedAt===session.done;
 });
 rows.forEach(row=>row.classList.remove('sort-before','sort-after'));
 session.ghost.style.left=(session.x-session.offsetX)+'px';session.ghost.style.top=(session.y-session.offsetY)+'px';
 let target=null,distance=Infinity;
 if(session.x>=box.left-30&&session.x<=box.right+30&&session.y>=box.top-35&&session.y<=box.bottom+35){
  rows.forEach(row=>{const r=row.getBoundingClientRect(),d=Math.abs(session.y-(r.top+r.height/2));if(d<distance){target=row;distance=d;}});
 }
 session.targetId=null;
 if(target){const r=target.getBoundingClientRect();session.after=session.y>r.top+r.height/2;session.targetId=target.dataset.id;target.classList.add(session.after?'sort-after':'sort-before');}
 const speed=session.y<box.top+34?-7:session.y>box.bottom-34?7:0;
 if(speed&&session.x>=box.left&&session.x<=box.right)content.scrollTop+=speed;
 session.frame=requestAnimationFrame(updateTaskSort);
}
$('content').addEventListener('pointerdown',e=>{
 if(e.button!==0||saving||!$('overlay').hidden||document.body.classList.contains('layout-editing'))return;
 const row=e.target.closest('.task');if(!row)return;
 const handle=e.target.closest('[data-sort-handle]');if(e.target.closest('button,input,a')&&!handle)return;
 const task=state.tasks.find(t=>t.id===row.dataset.id);if(!task)return;
 cancelTaskSort();const rect=row.getBoundingClientRect();
 sortSession={id:task.id,kind:task.kind,done:!!task.completedAt,watchOnly:!!task.watchOnly,pointerId:e.pointerId,startX:e.clientX,startY:e.clientY,x:e.clientX,y:e.clientY,offsetX:e.clientX-rect.left,offsetY:e.clientY-rect.top,row,active:false};
 $('content').setPointerCapture(e.pointerId);e.preventDefault();
});
$('content').addEventListener('pointermove',e=>{
 const session=sortSession;if(!session||session.pointerId!==e.pointerId)return;
 session.x=e.clientX;session.y=e.clientY;
 if(!session.active&&Math.hypot(session.x-session.startX,session.y-session.startY)>=6){
  session.active=true;const rect=session.row.getBoundingClientRect();
  const ghost=session.row.cloneNode(true);ghost.removeAttribute('data-id');ghost.setAttribute('aria-hidden','true');ghost.classList.add('sort-ghost');ghost.classList.remove('sort-source','sort-before','sort-after');ghost.style.width=rect.width+'px';
  document.body.appendChild(ghost);session.ghost=ghost;session.row.classList.add('sort-source');document.body.classList.add('sorting-tasks');window.getSelection()?.removeAllRanges();updateTaskSort();
 }
});
$('content').addEventListener('pointerup',e=>{
 const session=sortSession;if(!session||session.pointerId!==e.pointerId)return;
 const {id,targetId,after,active}=session;cancelTaskSort();
 if(active){sortClickUntil=Date.now()+350;if(targetId)reorderTasks(id,targetId,after);}
});
$('content').addEventListener('pointercancel',cancelTaskSort);
$('content').addEventListener('lostpointercapture',()=>{if(sortSession)cancelTaskSort();});
window.addEventListener('blur',cancelTaskSort);
$('content').addEventListener('keydown',e=>{
 const handle=e.target.closest('[data-sort-handle]');if(!handle||!['ArrowUp','ArrowDown'].includes(e.key))return;
 e.preventDefault();const id=handle.closest('.task').dataset.id,task=state.tasks.find(t=>t.id===id);
 const rows=Array.from($('content').querySelectorAll('.task')).filter(row=>{const t=state.tasks.find(t=>t.id===row.dataset.id);return t.kind===task.kind&&!!t.watchOnly===!!task.watchOnly&&!!t.completedAt===!!task.completedAt;});
 const index=rows.findIndex(row=>row.dataset.id===id),next=rows[index+(e.key==='ArrowUp'?-1:1)];
 if(next){reorderTasks(id,next.dataset.id,e.key==='ArrowDown');$('content').querySelector(`[data-id="${CSS.escape(id)}"] [data-sort-handle]`)?.focus();}
});
