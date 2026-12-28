'use strict';
const $ = id => document.getElementById(id);
const pending = new Map();
let sequence = 0, initialized = false, threadId = null, hostTheme = null, canDraft = false;
let state = null, category = '全部', scope = 'all';
let categorySource = null, categoryRevision = 0, writeBusy = false;
let theme = 'auto', themeTransition = null;
const media = matchMedia('(prefers-color-scheme: dark)');

function request(method, params) {
  if (parent === window) return Promise.reject(Error('请从 Codex 聊天打开常用提示词。'));
  const id = 'prompt-' + (++sequence);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(Error('宿主响应超时。')); }, 10000);
    pending.set(id, {resolve, reject, timer});
    parent.postMessage({jsonrpc:'2.0', id, method, params}, '*');
  });
}
function effectiveTheme() {
  return theme === 'auto' ? hostTheme || (media.matches ? 'dark' : 'light') : theme;
}
function applyTheme() {
  const root = document.documentElement;
  if (themeTransition || root.dataset.theme === effectiveTheme()) return;
  const paint = () => {
    root.dataset.theme = effectiveTheme();
    themeIcon();
  };
  // Don't animate initial host negotiation or loading a saved preference.
  if (!$('loading').hidden || document.hidden || !document.startViewTransition) {
    paint();
    return;
  }
  const origin = qs('#appearance-dialog[open] input:checked') || $('themeSwitch');
  const rect = origin.getBoundingClientRect();
  const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  root.style.setProperty('--theme-origin', x+'px '+y+'px');
  root.style.setProperty('--theme-radius', Math.ceil(radius)+'px');
  themeTransition = document.startViewTransition(paint);
  themeTransition.finished.then(() => {
    themeTransition = null;
    // Coalesce rapid changes without cutting to a half-painted snapshot.
    applyTheme();
  });
}
function hostContext(context) {
  if (['light','dark'].includes(context?.theme)) hostTheme = context.theme;
  applyTheme();
}
window.addEventListener('message', event => {
  const m = event.data;
  if (event.source !== parent || m?.jsonrpc !== '2.0') return;
  const ticket = pending.get(m.id);
  if (ticket && !m.method) {
    clearTimeout(ticket.timer); pending.delete(m.id);
    if (m.error) ticket.reject(Error(m.error.message)); else ticket.resolve(m.result);
  } else if (m.method === 'ui/notifications/tool-result' && m.params?.structuredContent &&
             Object.hasOwn(m.params.structuredContent,'threadId')) {
    const owner=m.params.structuredContent.threadId || null;
    if(threadId!==owner){
      insertionEpoch++;
      clearFill();
      if($('argument-dialog').open)$('argument-dialog').close();
    }
    threadId=owner;
    if (state) readyMessage();
  } else if (m.method === 'ui/notifications/host-context-changed') {
    hostContext(m.params);
  } else if (m.method === 'ui/resource-teardown') {
    threadId = null; initialized = false; readyMessage();
    insertionEpoch++;
    clearFill();
    if($('argument-dialog').open)$('argument-dialog').close();
    if (m.id != null) parent.postMessage({jsonrpc:'2.0',id:m.id,result:{}},'*');
  }
});
media.addEventListener('change',applyTheme);
let noticeTimer
function message(text,retry=false,tone=''){
  clearTimeout(noticeTimer)
  clearFill()
  $('notice').textContent=text
  $('retry').hidden=!retry
  $('feedback').hidden=!text
  if(text&&!retry)noticeTimer=setTimeout(()=>$('feedback').hidden=true,tone==='error'?4500:1800)
}
function readyMessage(){
  $('fallback').hidden=available()
}
function themeIcon(){
  const dark=document.documentElement.dataset.theme==='dark'
  const b=$('themeSwitch')
  if(b.dataset.dark===String(dark))return
  b.dataset.dark=String(dark)
  b.innerHTML=icon(dark?'sun':'moon',18)
  b.title=dark?'切换到浅色模式':'切换到深色模式'
  b.setAttribute('aria-label',b.title)
}
function oldSlots(next){
  const valid=new Set(next.prompts.map(p=>p.id))
  if(state)return slots.map(id=>valid.has(id)?id:null)
  const saved=next.prompts.filter(p=>p.saved).map(p=>p.id)
  return [...new Set([...saved,...next.recent.filter(id=>valid.has(id))]),...Array(6).fill(null)].slice(0,6)
}
function adopt(next){
  const order=next.supportsSlots?next.homeSlots:oldSlots(next)
  const layoutChanged=slots.some((id,i)=>order[i]!==id)
  const changed=!state||state.revision!==next.revision
  const historyChanged=!state||state.recent.join('|')!==next.recent.join('|')
  if(drag&&(changed||layoutChanged)){
    blockPointerClick=true
    finishSort(false)
  }
  state=next
  slots=order.slice()
  theme=state.appearance
  applyTheme()
  $('loading').hidden=true
  $('legacy').hidden=!!next.supportsSlots
  $('addPrompt').disabled=$('showAll').disabled=$('themeSwitch').disabled=false
  $('fallback').hidden=available()
  if(!filterCategories().includes(category))category='全部'
  if(changed||layoutChanged){
    rebuildIndex()
    if(mode==='home'){
      if(layoutChanged||!board.children.length||slots.some((id,i)=>{
        const button=board.children[i]
        return (button.dataset.use||null)!==id || (id &&
          (button.title!==find(id).body||button.querySelector('.label').textContent!==find(id).title))
      }))renderBoard()
      recent()
    }else filter(false)
  }else if(historyChanged&&mode==='home')recent(true)
}
function rebuildIndex(){
  prompts=state.prompts
  byId=new Map(prompts.map(p=>[p.id,p]))
  for(const [name,group] of Object.entries(state.templateCollections||{})){
    for(const p of group)byId.set(p.id,{...p,category:name,template:true})
  }
  // Preserve a prompt's color after reordering, even when several share a category.
  tones.clear()
  const free=new Set(palette.keys())
  for(const id of slots.filter(Boolean).sort()){
    const preferred=glyphFor(find(id))[0]
    const tone=free.has(preferred)?preferred:free.values().next().value
    tones.set(id,tone)
    free.delete(tone)
  }
  const picker=$('pick-category')
  picker.replaceChildren(...filterCategories().map(c=>new Option(c==='全部'?'全部分类':categoryLabel(c),c)))
  picker.value=category
}
function failed(error){message(error.message,false,'error')}
function saveLayout(next){
  if(!state.supportsSlots){
    message('请重启 Codex 加载新版服务，当前排序仅在此面板生效。',false,'error')
    return Promise.resolve()
  }
  return change('set_slots',{slots:next}).catch(async error=>{
    slots=state.homeSlots.slice()
    refresh()
    await reload()
    throw error
  })
}
function renderBoard(){
  board.innerHTML=slots.map((id,i)=>id?single(find(id),i+1):'<button class="key blank" data-slot="'+i+'">'+icon('plus',18)+'添加常用 '+(i+1)+'</button>').join('')
}
function recent(historyOnly=false){
  const items=recentPrompts()
  $('recentHeader').hidden=!items.length
  $('moreHistory').hidden=items.length<=4
  const list=$('recent'),visible=items.slice(0,4)
  // Keep the pressed button, its focus and its confirmation when usage changes the order.
  if(historyOnly){
    const entries=Array.from(list.children)
    const byPrompt=new Map(entries.map(entry=>[entry.firstElementChild.dataset.use,entry]))
    if(entries.length===visible.length&&visible.every(p=>byPrompt.has(p.id))){
      const before=entries.map(entry=>entry.getBoundingClientRect().top)
      const focused=document.activeElement
      visible.forEach((p,i)=>{
        const entry=byPrompt.get(p.id),at=list.children[i]
        if(entry===at)return
        if(list.moveBefore)list.moveBefore(entry,at)
        else list.insertBefore(entry,at)
      })
      if(list.contains(focused)&&document.activeElement!==focused)focused.focus({preventScroll:true})
      if(!quietMotion.matches)entries.forEach((entry,i)=>{
        entry.getAnimations().find(a=>a.id==='recent-move')?.cancel()
        const dy=before[i]-entry.getBoundingClientRect().top
        if(Math.abs(dy)>1)entry.animate([{transform:translate(0,dy)},{transform:'none'}],
          {id:'recent-move',duration:230,easing:'cubic-bezier(.22,1,.36,1)'})
      })
      return
    }
  }
  list.innerHTML=visible.map(row).join('')
}
function filtered(){
  const q=input.value.trim().toLowerCase()
  const list=scope==='recent'?recentPrompts().filter(p=>vacancy<0||!p.template):prompts
  return list.filter(p=>(scope!=='saved'||p.saved)&&(category==='全部'||category===p.category)&&[p.title,p.body,categoryLabel(p.category)].join(' ').toLowerCase().includes(q))
}
function filter(reset=true){
  if(!state)return
  const list=filtered()
  const heading=vacancy>=0?'选择位置 '+(vacancy+1)+' 的提示词':input.value.trim()?'搜索结果':scope==='recent'?'最近使用':scope==='saved'?'我的收藏':'全部提示词'
  $('scope').value=scope
  $('results').innerHTML='<h2>'+heading+'<small>'+list.length+' 条</small><span>'+(vacancy<0?'点击星标设为常用':'点击条目添加')+'</span></h2>'+
    (list.length?list.map(row).join(''):'<div class="empty">没有匹配的提示词</div>')
  cursor=0
  $('results').querySelector('[data-use]')?.classList.add('current')
  if(reset)window.scrollTo(0,0)
}
function refresh(){
  if(!state)return
  if(mode!=='home'){filter();return}
  renderBoard()
  recent()
}
function toggle(b){
  const id=b.dataset.star,i=slots.indexOf(id)
  if(!find(id)||writeBusy)return
  const replace=async j=>{
    if(writeBusy)return
    if(i>=0)slots[i]=null
    if(j>=0)slots[j]=id
    try{
      if(sheet.open)sheet.close()
      await saveLayout(slots.slice())
      if(j>=0){home();board.children[j].focus({preventScroll:true})}
      else filter(false)
    }catch(err){failed(err)}
  }
  if(vacancy>=0){void replace(vacancy);return}
  if(i>=0){void replace(-1);return}
  const j=slots.indexOf(null)
  if(j>=0){void replace(j);return}
  reveal('将「'+find(id).title+'」放在哪？','<p>替换后，原提示词仍可在「全部」中找到。</p><div id="replace">'+slots.map((v,i)=>'<button class="choice" data-index="'+i+'">'+esc(find(v).title)+cap(i+1)+'</button>').join('')+'</div>')
  $('replace').onclick=e=>{const k=e.target.closest('button');if(k)void replace(+k.dataset.index)}
}

let readTicket = 0;
async function dataCall(action, data = {}) {
  const result = await request('tools/call', {name:'prompts_collection',arguments:{action,data}});
  if (result?.isError || !Array.isArray(result?.structuredContent?.prompts))
    throw Error(result?.content?.[0]?.text || '读取收藏失败。');
  return result.structuredContent;
}
async function reload() {
  const ticket=++readTicket;
  try {
    const data=await dataCall('list');
    if (ticket===readTicket && !writeBusy) adopt(data);
  } catch(error) { message(error.message,true); }
}
async function change(action,data,revision=state?.revision) {
  if (writeBusy) throw Error('正在保存，请稍后重试。');
  writeBusy=true;
  ++readTicket;
  try { adopt(await dataCall(action,{...data,revision})); }
  finally { writeBusy=false; }
}
function inlineError(dialog, error) {
  let line=dialog.querySelector('.inline-error');
  if (!line) { line=el('p','inline-error'); line.setAttribute('role','alert'); dialog.prepend(line); }
  line.textContent=error.message;
}
function clearError(dialog) {dialog.querySelector('.inline-error')?.remove();}
function el(tag,cls,text) {
  const node=document.createElement(tag);
  if(cls)node.className=cls;
  if(text!=null)node.textContent=text;
  return node;
}
function button(label,act,cls='text-action'){
  const node=el('button',cls,label);node.type='button';node.onclick=act;return node;
}
function available(){return initialized && canDraft && !!threadId;}
let insertionQueue=Promise.resolve(), insertionEpoch=0;
function insert(p,forceCopy=false,trigger=null) {
  if(document.hidden)return;
  clearFill();
  if(trigger)pressPrompt(trigger);
  const owner=threadId, epoch=insertionEpoch, draft=available();
  const current=()=>!document.hidden && owner===threadId && epoch===insertionEpoch && draft===available();
  insertionQueue=insertionQueue.then(async()=>{
    if(!current())return;
    const copy=forceCopy||!draft;
    const body=await resolvePrompt(p,owner,current,copy);
    if(body!==null && current())await insertOne(p.id,body,copy,current,trigger);
  }).catch(error=>{if(current())message(error.message);});
}
async function insertOne(id,body,copy,current,trigger) {
  if(copy){
    try{await navigator.clipboard.writeText(body);message('已复制正文。');}
    catch{message('复制未成功，请检查剪贴板权限后重试。',false,'error');}
    return;
  }
  try {
    const result=await request('ui/message',{role:'user',content:[{type:'text',text:body}],
        _meta:{'openai/message':{target:'active',send:false}}});
    if(result?.isError)throw Error('宿主拒绝了填入请求。');
  } catch(error){
    if(current()){
      insertionEpoch++;message(error.message+' 请检查当前对话框后再试。',false,'error');
    }
    return;
  }
  if(current())confirmFill(trigger);
  try{await change('use',{id});}
  catch{if(current())message('已填入对话框。最近使用记录更新失败。',true);}
}
function categoryLabel(name){
  return name || (state.categories.includes('未分类')?'未分类（系统）':'未分类');
}
function recentPrompts(){
  return state.recent.map(id=>byId.get(id)).filter(Boolean);
}
function filterCategories(){
  const names=['全部',...state.categories];
  if(state.prompts.some(p=>p.category===''))names.push('');
  return names;
}
const variableNames=['当前仓库','当前分支','选择分支','任务名'];
const variablePattern=new RegExp('\\{('+variableNames.join('|')+')\\}','g');
function expandVariables(body,values){
  return body.replace(variablePattern,(token,name)=>values[name]||token);
}
async function resolvePrompt(prompt,owner,current,copy){
  const fields=new Set(Array.from(prompt.body.matchAll(variablePattern),match=>match[1]));
  if(!fields.size)return prompt.body;
  let repo=null,context='';
  if(fields.has('当前仓库') || fields.has('当前分支') || fields.has('选择分支')){
    const reply=await request('tools/call',{name:'prompts_git_context',arguments:{}});
    if(!current())return null;
    if(!reply?.isError)repo=reply?.structuredContent;
    if(repo && owner && owner!==repo.threadId)throw Error('聊天已切换，请重新选择提示词。');
    context=repo?repo.name+' · '+(repo.branch||'分离的 HEAD'):
      reply?.content?.[0]?.text||'无法读取当前仓库。';
    if(!repo && (fields.has('当前仓库')||fields.has('当前分支')))throw Error(context);
    if(fields.has('当前分支') && !repo.branch)throw Error('当前工作区处于分离的 HEAD，无法填入分支名。');
  }
  const values={'当前仓库':repo?.name,'当前分支':repo?.branch};
  if(!fields.has('选择分支') && !fields.has('任务名'))return expandVariables(prompt.body,values);
  const dialog=$('argument-dialog'),form=$('argument-form');
  form.reset();
  $('argument-title').textContent=prompt.title;
  $('argument-context').textContent=context;$('argument-context').hidden=!context;
  $('branch-field').hidden=!fields.has('选择分支');$('task-field').hidden=!fields.has('任务名');
  $('branch-options').replaceChildren(...(repo?.branches||[]).map(b=>new Option(b,b)));
  $('argument-accept').textContent=copy?'复制':'填入对话框';
  const preview=()=>{
    values['选择分支']=$('branch-value').value.trim();
    values['任务名']=$('task-value').value.trim();
    $('argument-preview').textContent=expandVariables(prompt.body,values);
    $('argument-accept').disabled=(fields.has('选择分支')&&!values['选择分支']) ||
      (fields.has('任务名')&&!values['任务名']);
  };
  preview();form.oninput=preview;
  return new Promise(resolve=>{
    let body=null;
    form.onsubmit=e=>{
      e.preventDefault();
      if($('argument-accept').disabled)return;
      body=expandVariables(prompt.body,values);dialog.close();
    };
    $('argument-cancel').onclick=()=>dialog.close();
    dialog.onclose=()=>resolve(body);
    dialog.showModal();
    (fields.has('选择分支')?$('branch-value'):$('task-value')).focus();
  });
}
function openBulk(prompts){
  const dialog=$('bulk-dialog'),form=$('bulk-form'),all=$('bulk-all'),items=$('bulk-items');
  const operation=$('bulk-operation'),target=$('bulk-target'),apply=$('bulk-apply');
  const revision=state.revision;
  form.reset();
  const checks=prompts.map(p=>{
    const label=el('label','check-row'),input=el('input');
    input.type='checkbox';input.value=p.id;
    label.append(input,el('span','',p.title),el('small','',categoryLabel(p.category)));
    return label;
  });
  items.replaceChildren(...checks);
  const inputs=Array.from(items.querySelectorAll('input'));
  const placeholder=new Option('选择目标分类','');placeholder.disabled=true;
  target.replaceChildren(placeholder,...[...state.categories,''].map(c=>new Option(categoryLabel(c),c)));
  target.selectedIndex=0;
  function update(){
    const count=inputs.filter(input=>input.checked).length;
    all.checked=count===inputs.length;all.indeterminate=count>0&&!all.checked;
    $('bulk-count').textContent='已选 '+count+' / '+inputs.length+' 条';
    $('bulk-target-label').hidden=operation.value!=='move';
    apply.disabled=!count || !operation.value || (operation.value==='move' && target.selectedIndex===0);
    apply.textContent=operation.value==='delete'?'删除所选…':'应用';
  }
  all.onchange=()=>{for(const input of inputs)input.checked=all.checked;};
  form.onchange=update;
  dialog.oncancel=e=>{if(form.inert)e.preventDefault();};
  form.onsubmit=async e=>{
    e.preventDefault();if(apply.disabled || form.inert)return;
    const ids=inputs.filter(input=>input.checked).map(input=>input.value);
    const data={ids,operation:operation.value};
    if(data.operation==='delete'){
      confirmDeletion({title:'删除所选提示词',detail:'永久删除选中的 '+ids.length+' 条提示词及其最近使用记录？',
                       action:'bulk_prompts',data,revision});
      return;
    }
    if(data.operation==='move')data.category=target.value;
    form.inert=true;
    try{
      await change('bulk_prompts',data,revision);
      message('已处理 '+ids.length+' 条提示词。');
    }catch(err){await reload();message(err.message,true);}
    finally{form.inert=false;dialog.close();}
  };
  update();dialog.showModal();
}
function confirmDeletion({title,detail,action,data,revision,categoryCount=0}){
  const dialog=$('delete-dialog'),yes=$('delete-yes'),cancel=$('delete-cancel');
  const cascade=$('cascade-check'),isCategory=action==='delete_category';
  cascade.checked=false;
  $('cascade-option').hidden=!isCategory || categoryCount===0;
  $('delete-title').textContent=title;
  $('delete-detail').textContent=detail;
  cascade.onchange=()=>{
    $('delete-detail').textContent=cascade.checked?'永久删除分类「'+data.category+'」、其中的 '+categoryCount+' 条提示词及其最近使用记录？':detail;
  };
  cancel.onclick=()=>dialog.close();
  dialog.oncancel=e=>{if(yes.disabled)e.preventDefault();};
  yes.onclick=async()=>{
    yes.disabled=cancel.disabled=cascade.disabled=true;
    try{
      await change(action,isCategory?{...data,deletePrompts:cascade.checked}:data,revision);
      dialog.close();
      if(isCategory)manageRows();
      else $(action==='bulk_prompts'?'bulk-dialog':'item-menu').close();
      if(isCategory)message(cascade.checked?'已删除分类和 '+categoryCount+' 条提示词。':'已删除分类。');
      else message(action==='bulk_prompts'?'已删除 '+data.ids.length+' 条提示词。':'已删除提示词。');
    }catch(err){
      await reload();
      dialog.close();
      if(isCategory){
        manageRows();inlineError($('manage'),err);
      }else{
        $(action==='bulk_prompts'?'bulk-dialog':'item-menu').close();message(err.message,true);
      }
    }finally{yes.disabled=cancel.disabled=cascade.disabled=false;}
  };
  dialog.showModal();cancel.focus();
}
function categoryDialog(old=null){
  categorySource=old;categoryRevision=state.revision;
  $('cat-title').textContent=old?'重命名分类':'新建分类';
  $('category-form').querySelector('.primary').textContent=old?'保存':'创建分类';
  $('cat-name').value=old||'';$('cat-error').hidden=true;$('category-dialog').showModal();
}
function manageRows(){
  const box=$('category-list');box.replaceChildren();
  state.categories.forEach((c,i)=>{
    const row=el('div','manage-row');row.append(el('span','',c),button('改名',()=>categoryDialog(c)));
    for(const step of [-1,1]){
      const b=button(step<0?'↑':'↓',async()=>{
        try{await change('move_category',{category:c,step});manageRows();}
        catch(err){inlineError($('manage'),err);await reload();manageRows();}
      });
      b.disabled=i+step<0||i+step>=state.categories.length;
      b.setAttribute('aria-label',(step<0?'上移':'下移')+c);row.append(b);
    }
    const remove=button('删除',()=>{
      const count=state.prompts.filter(p=>p.category===c).length;
      const destination=c==='未分类'?'未分类':categoryLabel('');
      const detail='确认删除分类「'+c+'」？'+(count?'其中的 '+count+' 条提示词将保留在「'+destination+'」。':'');
      confirmDeletion({title:'删除分类',detail,action:'delete_category',data:{category:c},revision:state.revision,categoryCount:count});
    },'danger');
    remove.setAttribute('aria-label','删除分类「'+c+'」');row.append(remove);box.append(row);
  });
}
$('add-category').onclick=()=>{if(state){clearError($('manage'));manageRows();$('manage').showModal();}};
$('manage-add').onclick=() => categoryDialog();

$('cat-cancel').onclick=()=>$('category-dialog').close();
$('category-form').onsubmit=async e=>{
  e.preventDefault();const name=$('cat-name').value.trim();
  try{
    await change(categorySource?'rename_category':'add_category',{name,category:categorySource},categoryRevision);
    $('category-dialog').close();

    if($('manage').open)manageRows();
  }catch(err){$('cat-error').textContent=err.message;$('cat-error').hidden=false;await reload();categoryRevision=state.revision;}
};
$('appearance-open').onclick=()=>{
  if(!state)return;
  const dialog=$('appearance-dialog');clearError(dialog);
  const input=dialog.querySelector('input[value="'+theme+'"]');input.checked=true;dialog.showModal();input.focus();
};
$('appearance-dialog').onchange=async e=>{
  try{await change('appearance',{mode:e.target.value});}
  catch(err){inlineError($('appearance-dialog'),err);$('appearance-dialog').querySelector('input[value="'+theme+'"]').checked=true;}
};

/*
ISC License

Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2022.

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

*/
const iconPaths={
  "sun": "<circle cx=\"12\" cy=\"12\" r=\"4\" />\n  <path d=\"M12 2v2\" />\n  <path d=\"M12 20v2\" />\n  <path d=\"m4.93 4.93 1.41 1.41\" />\n  <path d=\"m17.66 17.66 1.41 1.41\" />\n  <path d=\"M2 12h2\" />\n  <path d=\"M20 12h2\" />\n  <path d=\"m6.34 17.66-1.41 1.41\" />\n  <path d=\"m19.07 4.93-1.41 1.41\" />",
  "moon": "<path d=\"M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z\" />",
  "plus": "<path d=\"M5 12h14\" />\n  <path d=\"M12 5v14\" />",
  "replace": "<path d=\"M14 4a2 2 0 0 1 2-2\" />\n  <path d=\"M16 10a2 2 0 0 1-2-2\" />\n  <path d=\"M20 2a2 2 0 0 1 2 2\" />\n  <path d=\"M22 8a2 2 0 0 1-2 2\" />\n  <path d=\"m3 7 3 3 3-3\" />\n  <path d=\"M6 10V5a3 3 0 0 1 3-3h1\" />\n  <rect x=\"2\" y=\"14\" width=\"8\" height=\"8\" rx=\"2\" />",
  "list": "<path d=\"M3 12h.01\" />\n  <path d=\"M3 18h.01\" />\n  <path d=\"M3 6h.01\" />\n  <path d=\"M8 12h13\" />\n  <path d=\"M8 18h13\" />\n  <path d=\"M8 6h13\" />",
  "user": "<path d=\"M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2\" />\n  <circle cx=\"12\" cy=\"7\" r=\"4\" />",
  "text": "<path d=\"M17 6.1H3\" />\n  <path d=\"M21 12.1H3\" />\n  <path d=\"M15.1 18H3\" />",
  "move": "<path d=\"M12 2v20\" />\n  <path d=\"m15 19-3 3-3-3\" />\n  <path d=\"m19 9 3 3-3 3\" />\n  <path d=\"M2 12h20\" />\n  <path d=\"m5 9-3 3 3 3\" />\n  <path d=\"m9 5 3-3 3 3\" />",
  "delete": "<path d=\"M10 5a2 2 0 0 0-1.344.519l-6.328 5.74a1 1 0 0 0 0 1.481l6.328 5.741A2 2 0 0 0 10 19h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2z\" />\n  <path d=\"m12 9 6 6\" />\n  <path d=\"m18 9-6 6\" />",
  "scroll": "<path d=\"M19 17V5a2 2 0 0 0-2-2H4\" />\n  <path d=\"M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3\" />",
  "sheet": "<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\" ry=\"2\" />\n  <line x1=\"3\" x2=\"21\" y1=\"9\" y2=\"9\" />\n  <line x1=\"3\" x2=\"21\" y1=\"15\" y2=\"15\" />\n  <line x1=\"9\" x2=\"9\" y1=\"9\" y2=\"21\" />\n  <line x1=\"15\" x2=\"15\" y1=\"9\" y2=\"21\" />",
  "key": "<path d=\"m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4\" />\n  <path d=\"m21 2-9.6 9.6\" />\n  <circle cx=\"7.5\" cy=\"15.5\" r=\"5.5\" />",
  "corner-down-left": "<polyline points=\"9 10 4 15 9 20\" />\n  <path d=\"M20 4v7a4 4 0 0 1-4 4H4\" />",
  "file-search": "<path d=\"M14 2v4a2 2 0 0 0 2 2h4\" />\n  <path d=\"M4.268 21a2 2 0 0 0 1.727 1H18a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v3\" />\n  <path d=\"m9 18-1.5-1.5\" />\n  <circle cx=\"5\" cy=\"14\" r=\"3\" />",
  "list-checks": "<path d=\"m3 17 2 2 4-4\" />\n  <path d=\"m3 7 2 2 4-4\" />\n  <path d=\"M13 6h8\" />\n  <path d=\"M13 12h8\" />\n  <path d=\"M13 18h8\" />",
  "shield-check": "<path d=\"M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z\" />\n  <path d=\"m9 12 2 2 4-4\" />",
  "megaphone": "<path d=\"m3 11 18-5v12L3 14v-3z\" />\n  <path d=\"M11.6 16.8a3 3 0 1 1-5.8-1.6\" />",
  "git-branch": "<line x1=\"6\" x2=\"6\" y1=\"3\" y2=\"15\" />\n  <circle cx=\"18\" cy=\"6\" r=\"3\" />\n  <circle cx=\"6\" cy=\"18\" r=\"3\" />\n  <path d=\"M18 9a9 9 0 0 1-9 9\" />",
  "git-commit-horizontal": "<circle cx=\"12\" cy=\"12\" r=\"3\" />\n  <line x1=\"3\" x2=\"9\" y1=\"12\" y2=\"12\" />\n  <line x1=\"15\" x2=\"21\" y1=\"12\" y2=\"12\" />",
  "messages-square": "<path d=\"M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z\" />\n  <path d=\"M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1\" />",
  "files": "<path d=\"M20 7h-3a2 2 0 0 1-2-2V2\" />\n  <path d=\"M9 18a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7l4 4v10a2 2 0 0 1-2 2Z\" />\n  <path d=\"M3 7.6v12.8A1.6 1.6 0 0 0 4.6 22h9.8\" />",
  "list-ordered": "<path d=\"M10 12h11\" />\n  <path d=\"M10 18h11\" />\n  <path d=\"M10 6h11\" />\n  <path d=\"M4 10h2\" />\n  <path d=\"M4 6h1v4\" />\n  <path d=\"M6 18H4c0-1 2-2 2-3s-1-1.5-2-1\" />",
  "message-square-text": "<path d=\"M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z\" />\n  <path d=\"M13 8H7\" />\n  <path d=\"M17 12H7\" />",
  "star": "<path d=\"M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z\" />",
  "ellipsis": "<circle cx=\"12\" cy=\"12\" r=\"1\" />\n  <circle cx=\"19\" cy=\"12\" r=\"1\" />\n  <circle cx=\"5\" cy=\"12\" r=\"1\" />",
  "x": "<path d=\"M18 6 6 18\" />\n  <path d=\"m6 6 12 12\" />",
  "variable": "<path d=\"M8 21s-4-3-4-9 4-9 4-9\" />\n  <path d=\"M16 3s4 3 4 9-4 9-4 9\" />\n  <line x1=\"15\" x2=\"9\" y1=\"9\" y2=\"15\" />\n  <line x1=\"9\" x2=\"15\" y1=\"9\" y2=\"15\" />",
  "braces": "<path d=\"M8 3H7a2 2 0 0 0-2 2v5a2 2 0 0 1-2 2 2 2 0 0 1 2 2v5c0 1.1.9 2 2 2h1\" />\n  <path d=\"M16 21h1a2 2 0 0 0 2-2v-5c0-1.1.9-2 2-2a2 2 0 0 1-2-2V5a2 2 0 0 0-2-2h-1\" />",
  "chevron-left": "<path d=\"m15 18-6-6 6-6\" />",
  "search": "<circle cx=\"11\" cy=\"11\" r=\"8\" />\n  <path d=\"m21 21-4.3-4.3\" />",
  "focus": "<circle cx=\"12\" cy=\"12\" r=\"3\" />\n  <path d=\"M3 7V5a2 2 0 0 1 2-2h2\" />\n  <path d=\"M17 3h2a2 2 0 0 1 2 2v2\" />\n  <path d=\"M21 17v2a2 2 0 0 1-2 2h-2\" />\n  <path d=\"M7 21H5a2 2 0 0 1-2-2v-2\" />",
  "check": "<path d=\"M4 12l5 5L20 6\" />"
};
function icon(name,size=18){if(!iconPaths[name])console.warn("missing icon",name);return '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+(iconPaths[name]||"")+"</svg>"}
function esc(v){return String(v).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'", "&#39;")}

const qs=selector=>document.querySelector(selector)
const board=$('board'),input=$('query')
let slots=Array(6).fill(null),prompts=[],byId=new Map(),mode='home',cursor=0
const find=id=>byId.get(id)
  const palette=[
    ['#e8f3ff','#cee4ff','#226fe4','#113d76'],
    ['#f2edff','#e4d9ff','#7e50db','#43247e'],
    ['#fff1df','#ffdfb9','#e66b13','#783604'],
    ['#def9f2','#bcefe3','#07977f','#0f5148'],
    ['#ffedf1','#ffd6df','#dd4166','#80253f'],
    ['#e9edff','#d6deff','#525fd6','#273877']
  ]

 function reveal(title,html){
   qs('#caption').textContent=title;content.innerHTML=html;if(!sheet.open)sheet.showModal();sheet.scrollTop=0;
 }

applyTheme()

function exchange(from,to,keyboard=false){
 if(writeBusy){message("正在保存，请稍后再移动。");return}
 if(from===to||!slots[from]||to<0||to>=slots.length)return
 const id=slots[from]
 slots[from]=slots[to];slots[to]=id
 const announcement=find(id).title+' 已移至位置 '+(to+1)
 void saveLayout(slots.slice()).catch(failed)
 refresh()
 const moved=board.children[to]
 if(keyboard){moved.focus({preventScroll:true});moved.scrollIntoView({block:'nearest'})}
 $('sortStatus').textContent=announcement
 if(keyboard&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
   for(const index of [from,to]){
     for(const part of board.children[index].querySelectorAll('.glyph,.label')){
       part.animate([{opacity:.45,transform:'translateY(-3px)'},{opacity:1,transform:'none'}],{duration:165,easing:'ease-out'})
     }
   }
 }
}
let drag=null,blockPointerClick=false
const quietMotion=matchMedia('(prefers-reduced-motion: reduce)')
function pressPrompt(trigger){
 if(quietMotion.matches)return
 // Use the individual scale property so hover and drag keep their own transforms.
 const line=trigger.classList.contains('line')
 const id=line?'line-press':'card-press'
 trigger.getAnimations().find(a=>a.id===id)?.cancel()
 trigger.animate([
   {scale:line?'.984':'.965',easing:'cubic-bezier(.18,.85,.3,1)',offset:0},
   {scale:line?'1.004':'1.012',easing:'ease-out',offset:.62},
   {scale:'1'}
 ],{id,duration:line?200:240})
}
function clearFill(){
 $('fillStatus').replaceChildren()
 $('promptViews').querySelector('.fill-mark')?.remove()
}
function confirmFill(trigger){
 message('')
 if(trigger?.isConnected&&!trigger.closest('[inert]')&&!drag?.preview){
   const mark=el('span','fill-mark')
   mark.setAttribute('aria-hidden','true')
   mark.innerHTML=icon('check',16)
   trigger.querySelector('.glyph').append(mark)
 }
 const note=el('span','fill-note')
 note.innerHTML=icon('check',16)+'已填入<span>Codex</span>'
 $('fillStatus').append(note)
 note.onanimationend=()=>{if(note.isConnected)clearFill()}
}
function translate(x,y){return 'translate3d('+x+'px,'+y+'px,0)'}
function movePreview(x,y,releasing=false){
 const d=drag
 if(!d?.preview)return
 d.x=x;d.y=y
 const root=board.getBoundingClientRect()
 const left=Math.max(10,Math.min(innerWidth-d.width-10,x-d.grabX))
 const top=Math.max(9,Math.min(innerHeight-d.height-9,y-d.grabY-(d.touch?26:10)))
 d.preview.style.transform=translate(left,top)
 // The pointer is tested against the six resting positions, not the moving cards.
 const rx=x-root.x,ry=y-root.y
 let next=d.boxes.findIndex(r=>rx>=r.x&&ry>=r.y&&rx<r.x+r.w&&ry<r.y+r.h)
 if(y<qs('header').getBoundingClientRect().bottom||y>=$('statusBar').getBoundingClientRect().top)next=-1
 if(next<0&&!releasing&&rx>=0&&rx<root.width&&ry>=0&&ry<root.height)return
 if(next<0||next===d.from)next=d.from
 if(next===d.to)return
 if(d.target){
   d.target.style.removeProperty('translate')
   d.target.classList.remove('destination')
   const num=d.target.querySelector('kbd')
   if(num)num.textContent=d.to+1
 }
 d.to=next
 const a=d.boxes[d.from],b=d.boxes[next]
 const dx=b.x-a.x,dy=b.y-a.y
 d.source.style.translate=dx+'px '+dy+'px'
 d.source.querySelector('kbd').textContent=next+1
 d.target=next===d.from?null:board.children[next]
 if(d.target){
   d.target.classList.add('destination')
   const num=d.target.querySelector('kbd')
   if(num)num.textContent=d.from+1
   d.target.style.translate=(-dx)+'px '+(-dy)+'px'
 }
}
function beginSort(){
 const d=drag
 if(!d||d.preview)return
 clearFill()
 document.documentElement.classList.add('sorting')
 board.classList.add('sorting')
 for(const card of board.children){
   card.classList.remove('landing')
   card.getAnimations().forEach(a=>a.cancel())
 }
 const root=board.getBoundingClientRect()
 d.boxes=Array.from(board.children,card=>{
   const r=card.getBoundingClientRect()
   return {x:r.x-root.x,y:r.y-root.y,w:r.width,h:r.height}
 })
 const slot=d.boxes[d.from]
 d.grabX=d.x-root.x-slot.x;d.grabY=d.y-root.y-slot.y
 d.width=slot.w;d.height=slot.h;d.to=d.from
 const preview=document.createElement('div')
 preview.className='sort-preview'
 preview.inert=true
 preview.style.width=d.width+'px';preview.style.height=d.height+'px'
 const shape=getComputedStyle(d.source)
 const face=d.source.cloneNode(true)
 face.removeAttribute('aria-keyshortcuts')
 face.removeAttribute('title')
 for(const prop of ['--corner-size','--corner-inset','padding','border-radius','font-size']){
   face.style.setProperty(prop,shape.getPropertyValue(prop))
 }
 const tilt=d.grabX<d.width/2?2.4:-2.4
 face.style.setProperty('--tilt',tilt+'deg')
 preview.append(face);$('sortLayer').append(preview)
 d.preview=preview;d.face=face
 d.source.classList.add('origin')
 d.title=d.source.title;d.source.removeAttribute('title')
 blockPointerClick=true
 movePreview(d.x,d.y)
 if(!quietMotion.matches)face.animate([
   {transform:'scale(.985)',boxShadow:'0 1px 3px #0001'},
   {transform:'rotate('+tilt+'deg) scale(1.055)',boxShadow:getComputedStyle(face).boxShadow}
 ],{duration:185,easing:'cubic-bezier(.2,.86,.3,1.28)'})
}
function finishSort(drop){
 const d=drag
 if(!d)return
 drag=null
 clearTimeout(d.timer)
 if(!d.preview)return
 if(drop&&writeBusy)message('正在保存，请稍后再移动。')
 const to=drop&&!writeBusy?d.to:d.from
 const moving=d.preview.getBoundingClientRect()
 const style=getComputedStyle(d.face)
 const lift=style.transform,shadow=style.boxShadow
 const positions=new Map()
 for(const card of board.children){
   if(card!==d.source&&card.dataset.use)positions.set(card.dataset.use,card.getBoundingClientRect())
 }
 d.preview.remove()
 document.documentElement.classList.remove('sorting')
 d.source.classList.remove('origin')
 d.source.title=d.title
 d.source.style.removeProperty('translate')
 d.source.querySelector('kbd').textContent=d.from+1
 if(d.target){
   d.target.classList.remove('destination')
   d.target.style.removeProperty('translate')
   const num=d.target.querySelector('kbd')
   if(num)num.textContent=d.to+1
 }
 board.classList.remove('sorting')
 if(to!==d.from)exchange(d.from,to)
 else for(const card of board.children)card.getAnimations().forEach(a=>a.cancel())
 if(quietMotion.matches||document.hidden)return
 // Commit first so shortcuts and subsequent clicks never wait on an animation.
 const landed=board.children[to]
 landed.classList.add('landing')
 for(const card of board.children){
   const start=card===landed?moving:positions.get(card.dataset.use)
   if(!start)continue
   const end=card.getBoundingClientRect()
   const x=start.left-end.left,y=start.top-end.top
   if(card!==landed){
     if(Math.hypot(x,y)>1)card.animate([{transform:translate(x,y)},{transform:'none'}],{duration:200,easing:'cubic-bezier(.2,.78,.2,1)'})
     continue
   }
   const rest=getComputedStyle(card).boxShadow
   const animation=card.animate([
     {transform:translate(x,y)+(lift==='none'?'':' '+lift),boxShadow:shadow,easing:'cubic-bezier(.22,.72,.28,1)'},
     {transform:'scale(.982)',boxShadow:rest,offset:.68,easing:'ease-out'},
     {transform:'scale(1)',boxShadow:rest}
   ],{duration:265})
   animation.finished.then(()=>card.classList.remove('landing'),()=>card.classList.remove('landing'))
 }
}
document.addEventListener('pointerdown',e=>{
 if(e.isPrimary)blockPointerClick=false
 if(drag&&drag.id!==e.pointerId)finishSort(false)
},true)
board.addEventListener('pointerdown',e=>{
 const source=e.target.closest('.key[data-use]')
 if(!source||!e.isPrimary||e.button!==0||drag)return
 const touch=e.pointerType==='touch'
 drag={source,from:Array.from(board.children).indexOf(source),id:e.pointerId,x:e.clientX,y:e.clientY,touch}
 source.setPointerCapture(e.pointerId)
 if(touch)drag.timer=setTimeout(beginSort,320)
})
board.addEventListener('pointermove',e=>{
 if(!drag||e.pointerId!==drag.id)return
 if(!drag.preview){
   if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<(drag.touch?10:6))return
   if(drag.touch){blockPointerClick=true;finishSort(false);return}
   beginSort()
 }
 movePreview(e.clientX,e.clientY)
})
board.addEventListener('touchmove',e=>{
 if(drag?.preview&&e.cancelable)e.preventDefault()
},{passive:false})
board.addEventListener('pointerup',e=>{
 if(!drag||e.pointerId!==drag.id)return
 if(drag.preview)movePreview(e.clientX,e.clientY,true)
 finishSort(true)
})
for(const type of ['lostpointercapture','pointercancel']){
 board.addEventListener(type,e=>{if(drag?.id===e.pointerId)finishSort(false)})
}
board.addEventListener('contextmenu',e=>{if(drag?.touch)e.preventDefault()})
document.addEventListener('click',e=>{
 if(blockPointerClick&&e.detail>0){e.preventDefault();e.stopImmediatePropagation();blockPointerClick=false}
},true)
window.addEventListener('blur',()=>finishSort(false))
window.addEventListener('resize',()=>finishSort(false))
document.addEventListener('visibilitychange',()=>{if(document.hidden)finishSort(false)})
window.addEventListener('scroll',()=>{if(drag?.preview)movePreview(drag.x,drag.y)},{passive:true})

const sheet=$('sheet'),content=$('content')
// Only reserve a gutter when locking a page that already has a classic scrollbar.
document.addEventListener('beforetoggle',e=>{
 if(e.newState!=='open'||!e.target.matches('dialog')||qs('dialog:modal'))return
 const root=document.documentElement
 root.classList.toggle('has-scrollbar',innerWidth>root.clientWidth)
},true)
const hot=n=>n?' aria-describedby="sortHelp" aria-keyshortcuts="'+n+'"':''
const cap=n=>n?'<kbd aria-hidden="true">'+n+'</kbd>':''
function single(p,n){
 const [preferred,svg]=glyphFor(p),idx=tones.get(p.id)??preferred
 const [light,base,accent,ink]=palette[idx]
 return '<button data-tone="'+idx+'" data-use="'+esc(p.id)+'" class="'+(n?'key':'line')+'" title="'+esc(p.body)+'" aria-label="复用'+esc(p.title)+'"'+hot(n)+' style="--light:'+light+';--base:'+base+';--accent:'+accent+';--ink:'+ink+'">'+
 cap(n)+'<span class="glyph">'+(n?svg:svg.replace(/(width|height)="[0-9]+"/g,'$1="18"'))+'</span><span class="label">'+esc(p.title)+'</span>'+
 (n?'':'<span class="excerpt">'+esc(p.body.replace(/\s+/g,' '))+'</span><small>'+esc(categoryLabel(p.category))+'</small>'+(mode==='home'?icon('corner-down-left',15):''))+'</button>'
}

let vacancy=-1
function view(m,nextScope='all'){
 if(mode!==m){
   const leaving=mode==='home'?$('home'):$('library')
   leaving.style.setProperty('--scroll',window.scrollY+'px')
 }
 scope=nextScope;category='全部';$('scope').value=scope;$('pick-category').value=category
 mode=m
 $('homeActions').inert=$('home').inert=m!=='home'
 $('finder').inert=$('library').inert=m==='home'
 input.value=''
 refresh()
 window.scrollTo(0,0)
 if(m==='all')input.focus({preventScroll:true})
}
function home(){vacancy=-1;view('home')}

const tones=new Map()
function glyphFor(p){
  const rules=[
    [/审查|检查代码|评审/,'file-search',1],
    [/验证|测试|检查|清单/,'list-checks',3],
    [/风险|安全|回归/,'shield-check',4],
    [/发布|公告|更新说明/,'megaphone',2],
    [/分支|合并/,'git-branch',5],
    [/提交|Git/i,'git-commit-horizontal',5],
    [/需求|讨论|确认/,'messages-square',0],
    [/总结|整理|文档/,'files',2],
    [/步骤|计划|任务/,'list-ordered',3]
  ]
  const hit=rules.find(([re])=>re.test(p.title))
  const tone=hit?.[2]??Array.from(p.id).reduce((v,c)=>(v*31+c.codePointAt(0))%6,0)
  return [tone,icon(hit?.[1]||'message-square-text',22)]
}
function row(p){
  const active=slots.includes(p.id)
  const star='<button class="star" data-star="'+esc(p.id)+'" aria-pressed="'+active+'" aria-label="'+(active?'移出常用':'加入常用')+esc(p.title)+'">'+icon('star',18)+'</button>'
  const more='<button class="more" data-more="'+esc(p.id)+'" title="查看与管理" aria-label="管理'+esc(p.title)+'">'+icon('ellipsis',18)+'</button>'
  return '<div class="entry">'+single(p)+(mode==='home'?'':(p.template?'':star)+more)+'</div>'
}
function itemMenu(p){
  const dialog=$('item-menu')
  clearError(dialog)
  $('item-name').textContent=p.title
  $('item-body').textContent=p.body
  const revision=state.revision
  const closeThen=act=>()=>{dialog.close();act()}
  const opts=$('item-options')
  opts.replaceChildren(button(available()?'填入当前对话框':'复制正文', closeThen(()=>insert(p)),'primary'))
  if(available())opts.append(button('复制正文',closeThen(()=>insert(p,true))))
  if(!p.template){
    opts.append(button('编辑或更改分类',closeThen(()=>createPrompt(p))))
    opts.append(button(p.saved?'移出我的收藏':'加入我的收藏',closeThen(()=>change('favorite',{id:p.id},revision).catch(failed))))
  }
  opts.append(button('复制为新提示词',closeThen(()=>createPrompt(p,true))))
  if(!p.template)opts.append(button('删除提示词',()=>confirmDeletion({
    title:'删除提示词',detail:'确认永久删除「'+p.title+'」？这条提示词也会从最近使用中移除。',
    action:'delete_prompt',data:{id:p.id},revision
  }),'danger'))
  dialog.showModal()
}
$('moreHistory').onclick=()=>view('all','recent')
$('scope').onchange=e=>{scope=e.target.value;filter()}
$('pick-category').onchange=e=>{category=e.target.value;filter()}
$('toolsOpen').onclick=()=>{
  $('bulk-open').disabled=!filtered().some(p=>!p.template)
  $('tools').showModal()
}
// Return focus to the launcher before the next modal records its trigger.
$('tools').querySelector('nav').addEventListener('click',e=>{
  if(e.target.closest('button'))$('tools').close()
},true)
$('bulk-open').onclick=()=>openBulk(filtered().filter(p=>!p.template))
for(const dialog of document.querySelectorAll('dialog.aux:not(#delete-dialog)')){
  const close=button('',()=>dialog.requestClose?dialog.requestClose():dialog.close(),'dismiss round')
  close.innerHTML=icon('x',18)
  close.setAttribute('aria-label','关闭')
  dialog.append(close)
}
$('toolsOpen').innerHTML=icon('ellipsis',18)
$('themeSwitch').onclick=async()=>{
  if(!state||writeBusy)return
  const next=effectiveTheme()==='dark'?'light':'dark'
  try{await change('appearance',{mode:next})}catch(err){failed(err)}
}

let unfinished=null
function createPrompt(original=null,copy=false){
 if(!state)return
 const editing=original&&!copy
 const p=original||unfinished
 let revision=state.revision
 const categories=new Set(state.categories)
 reveal(editing?'编辑提示词':copy?'复制为新提示词':'新建提示词',$('captureTemplate').innerHTML)
 const form=$('capture'),body=$('promptBody'),name=$('promptName'),cat=$('category'),pin=$('pinPrompt'),slot=$('pinSlot'),note=$('slotNote'),variable=$('variable')
 const error=$('captureError')
 body.value=p?.body||''
 name.value=p?.title||''
 const selected=p?.category??(category==='全部'?state.lastCaptureCategory:category)
 cat.replaceChildren(...['',...categories].map(c=>new Option(categoryLabel(c),c)))
 cat.value=categories.has(selected)?selected:''
 const previous=editing?slots.indexOf(p.id):-1
 const suggested=previous>=0?previous:vacancy>=0?vacancy:slots.indexOf(null)
 pin.checked=previous>=0||vacancy>=0
 let saved=false
 sheet.onclose=()=>{
   if(!editing)unfinished=!saved&&(name.value||body.value)?{title:name.value,body:body.value,category:cat.value}:null
   sheet.onclose=null
 }
 function saving(on){
   form.inert=on
   $('close').disabled=on
   sheet.oncancel=on?e=>e.preventDefault():null
 }
 function warn(text){error.textContent=text;error.hidden=!text}
 variable.parentElement.insertAdjacentHTML('afterbegin',icon('braces',15))
 $('saveUse').insertAdjacentHTML('beforeend',icon('corner-down-left',16))
 for(const field of variableNames)variable.add(new Option('{'+field+'}',field))
 const action=$('categoryAction'),editor=$('categoryEditor'),field=$('categoryName'),create=$('createCategory'),warning=$('categoryWarning')
 const addLabel=icon('plus',15)+'新建分类'
 action.innerHTML=addLabel
 function validateCategory(){
   const value=field.value.trim()
   const duplicate=['全部','未分类',...categories].some(c=>c.toLowerCase()===value.toLowerCase())
   const message=Array.from(value).length>40?'分类名称最多 40 个字':duplicate?'这个名称已被使用，请换一个名称。':''
   warning.textContent=message;warning.hidden=!message
   field.setAttribute('aria-invalid',String(!!message))
   create.disabled=!value||!!message
   return create.disabled?'':value
 }
 function editCategory(open){
   cat.hidden=open;editor.hidden=!open;field.value=''
   $('categoryLabel').htmlFor=open?'categoryName':'category'
   action.innerHTML=open?'取消':addLabel
   action.setAttribute('aria-expanded',String(open))
   validateCategory();sync()
   if(open)field.focus();else cat.focus({preventScroll:true})
 }
 action.onclick=()=>editCategory(editor.hidden)
 field.oninput=validateCategory

 create.onclick=async()=>{
   const value=validateCategory()
   if(!value||writeBusy)return
   saving(true)
   try{
     await change('add_category',{name:value},revision)
     revision=state.revision
     categories.add(value);cat.add(new Option(value,value));cat.value=value
     saving(false)
     editCategory(false)
   }catch(err){
     warning.textContent=err.message;warning.hidden=false
   }finally{saving(false)}
 }
 form.onkeydown=e=>{
   if(editor.hidden||e.isComposing||e.keyCode===229)return
   if(e.key==='Escape'){e.preventDefault();editCategory(false)}
   else if(e.key==='Enter'&&e.target===field){e.preventDefault();if(!e.repeat)create.click()}
 }
 slot.add(new Option('选择首页位置',''))
 slots.forEach((id,i)=>slot.add(new Option((i+1)+'　'+(id?find(id).title:'空位'),String(i))))
 if(suggested>=0)slot.value=String(suggested)
 function sync(){
   $('slotField').hidden=!pin.checked
   const old=slot.value!==''&&find(slots[Number(slot.value)])
   note.hidden=!old||old.id===p?.id
   note.textContent=old?'「'+old.title+'」将移出常用，仍可在「全部」中找到。':''
   $('saveUse').disabled=$('savePrompt').disabled=!editor.hidden||!body.value.trim()||(pin.checked&&slot.value==='')
 }
 variable.onchange=()=>{
   if(!variable.value)return
   body.setRangeText('{'+variable.value+'}',body.selectionStart,body.selectionEnd,'end')
   variable.value='';body.focus();sync()
 }
 form.oninput=sync
 form.onchange=sync

 form.onsubmit=async e=>{
   e.preventDefault()
   if($('savePrompt').disabled||writeBusy)return
   const immediately=e.submitter===$('saveUse')
   const owner=threadId,epoch=insertionEpoch
   const idx=pin.checked?Number(slot.value):null
   const data={body:body.value,title:name.value.trim()||body.value.trim().split(/\r?\n/)[0],category:cat.value,slot:idx}
   if(editing)data.id=p.id
   saving(true)
   try{
     await change(editing?'edit':'create',data,revision)
     const result=editing?find(p.id):state.prompts[0]
     if(!state.supportsSlots){
       if(previous>=0)slots[previous]=null
       if(idx!==null)slots[idx]=result.id
     }
     saved=true
     sheet.close()
     vacancy=-1
     if(!editing||idx!==null||immediately)view(idx!==null||immediately?'home':'all')
     else refresh()
     if(immediately&&owner===threadId&&epoch===insertionEpoch)insert(result)
     else if(immediately)message('已保存。对话已切换，请重新选择提示词。')
     else message('已保存到本机。')
   }catch(err){
     warn(err.message)
     if(!editing){
       await reload()
       if(state.revision!==revision){
         revision=state.revision
         pin.checked=false
         slot.replaceChildren(new Option('选择首页位置',''),...slots.map((id,i)=>new Option((i+1)+'　'+(id?find(id).title:'空位'),String(i))))
         sync()
       }
     }
   }finally{saving(false)}
 }
 sync();body.focus();$('fields').scrollTop=0
}

$('addPrompt').innerHTML=icon('plus',21)
$('addPrompt').onclick=()=>createPrompt()

$('back').innerHTML=icon('chevron-left',20)
$('showAll').innerHTML=icon('search',17)+'全部'+cap('/')
qs('#finder .search-shell').innerHTML=icon('search',18)
new ResizeObserver(([entry])=>{
  $('finder').style.setProperty('--pill',entry.borderBoxSize[0].inlineSize+'px')
}).observe($('showAll'),{box:'border-box'})
$('close').innerHTML=icon('x')
$('close').onclick=()=>sheet.close()
$('back').onclick=()=>{home();$('showAll').focus({preventScroll:true})}
$('showAll').onclick=()=>view('all')

input.oninput=()=>filter()
qs('main').onclick=e=>{
 const b=e.target.closest('button')
 if(!b)return
 const d=b.dataset
 if(d.use){
   const p=find(d.use)
   if(!p)return
   if(mode==='all'&&!b.classList.contains('current')){
     qs('#results .current')?.classList.remove('current')
     b.classList.add('current')
     cursor=Array.from($('results').querySelectorAll('[data-use]')).indexOf(b)
   }
   if(vacancy>=0&&!p.template)toggle({dataset:{star:p.id}})
   else insert(p,false,b)
 }else if(d.more)itemMenu(find(d.more))
 else if(d.star)toggle(b)
 else if(d.slot!=null){vacancy=+d.slot;view('all')}
}
document.addEventListener('keydown',e=>{
 if(!state||document.querySelector('dialog[open]')||e.isComposing||e.keyCode===229)return
 if(drag){
   if(e.key==='Escape'){e.preventDefault();blockPointerClick=true;finishSort(false)}
   return
 }
 if(e.shiftKey&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!sheet.open&&mode==='home'&&e.target.matches('#board .key[data-use]')){
   const n=Number(getComputedStyle(board).getPropertyValue('--cols'))||1
   const step={ArrowUp:-n,ArrowDown:n,ArrowLeft:-1,ArrowRight:1}[e.key]
   if(!step)return
   e.preventDefault()
   const index=Array.from(board.children).indexOf(e.target)
   if((e.key==='ArrowLeft'&&index%n===0)||(e.key==='ArrowRight'&&index%n===n-1))return
   if(!e.repeat)exchange(index,index+step,true)
   return
 }
 if(e.ctrlKey||e.altKey||e.metaKey||e.shiftKey)return
 const k=e.key, typing=e.target.matches('input,textarea,select')||e.target.isContentEditable
 if(k==='Escape'){
   if(mode==='all'){e.preventDefault();$('back').click()}
   return
 }
 if(typing&&e.target!==input)return
 if(!typing&&k==='/'){e.preventDefault();if(mode==='all')input.focus();else view('all');return}
 if(!typing&&mode==='home'&&/^[1-6]$/.test(k)){
   e.preventDefault()
   if(e.repeat)return
   const b=$('board').querySelector('[aria-keyshortcuts="'+k+'"]')
   b?.focus({preventScroll:true});b?.scrollIntoView({block:'nearest'});b?.click()
   return
 }
 const items=Array.from((mode==='home'?$('home'):$('results')).querySelectorAll('[data-use], [data-slot]'))
 if(k==='Enter'){
   if(e.repeat){e.preventDefault();return}
   if(e.target===input||e.target===document.body){e.preventDefault();items[e.target===input?cursor:0]?.click()}
   return
 }
 if(!items.length||!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(k))return
 const vertical=k==='ArrowUp'||k==='ArrowDown'
 if(!vertical&&(typing||mode!=='home'))return
 e.preventDefault()
 const i=typing?cursor:items.indexOf(e.target)
 const cols=Number(getComputedStyle($('board')).getPropertyValue('--cols'))||1
 let step=vertical&&mode==='home'&&i>=0&&i<slots.length?cols:1
 if(k==='ArrowUp'||k==='ArrowLeft')step*=-1
 cursor=i<0?0:(i+step+items.length)%items.length
 qs('#results .current')?.classList.remove('current')
 const b=items[cursor]
 if(typing)b.classList.add('current');else b.focus({preventScroll:true})
 b.scrollIntoView({block:'nearest'})
})

document.addEventListener('visibilitychange',()=>{if(initialized&&!document.hidden&&!document.querySelector('dialog[open]'))reload();});
window.addEventListener('focus',()=>{if(initialized&&!document.querySelector('dialog[open]'))reload();});
async function start(){
  try {
    if(!initialized){
      const info=await request('ui/initialize',{protocolVersion:'2026-01-26',appInfo:{name:'mogoo-codex-prompts',version:document.documentElement.dataset.version},appCapabilities:{}});
      canDraft=!!info?.hostCapabilities?.experimental?.['openai/message'];hostContext(info?.hostContext);
      initialized=true;parent.postMessage({jsonrpc:'2.0',method:'ui/notifications/initialized'},'*');
    }
    await reload();
    if(state)readyMessage();
    void updateRequest('auto');
  }catch(e){message(e.message,true);}
}
let updateInfo = null, updateQueue = Promise.resolve(), confirmedTarget = null, updateTimer = null;
function renderUpdate(info) {
  updateInfo = info;
  if (confirmedTarget && (!info.canInstall || confirmedTarget !== info.latest)) confirmedTarget = null;
  const button = $('version-open');
  button.textContent = info.installing ? '更新中…' : info.pending ? '等待生效' :
    info.available ? '新版 v' + info.latest : 'v' + info.running;
  const versions = ['运行中 v' + info.running, 'GitHub 最新 ' + (info.latest ? 'v' + info.latest : '待确认')];
  if (info.installed && info.installed !== info.running) versions.push('已安装 v' + info.installed);
  if (info.snapshot && info.snapshot !== info.running) versions.push('市场快照 v' + info.snapshot);
  $('update-versions').textContent = versions.join(' · ');
  $('update-status').textContent = info.installing ? '正在通过 Codex 安装…' :
    info.pending ? '新版已安装，新开聊天或重启 Codex 后生效。' :
    info.checking ? '正在检查 GitHub 标签…' : info.installError || info.error ||
    (info.dismissed ? '已忽略此版本。' : info.available ?
      (info.currentRelease ? '有新版本可用。' : '最新标签与安装分支尚未同步。') :
      info.latest ? '当前版本已是最新。' : info.checked ? 'GitHub 暂无稳定版标签。' : '尚未检查版本。');
  $('update-auto').checked = info.auto;
  $('update-check').disabled = info.checking || info.installing || !!confirmedTarget;
  $('update-dismiss').hidden = !info.available || info.installing || !!confirmedTarget;
  $('update-install').hidden = !info.canInstall || !!confirmedTarget;
  $('update-confirm').hidden = !confirmedTarget;
  $('update-manual').hidden = !(info.available && info.currentRelease || info.installError) || info.installing;
  $('update-commands').textContent = info.commands.join('\n');
}
function updateRequest(action, data = {}) {
  updateQueue = updateQueue.then(() => fetchUpdate(action, data));
  return updateQueue;
}
async function fetchUpdate(action, data) {
  if (!initialized) return;
  clearTimeout(updateTimer);
  try {
    const reply = await request('tools/call', {name:'prompts_update', arguments:{action, data}});
    if (reply?.isError || !reply?.structuredContent?.running) throw Error(reply?.content?.[0]?.text || '无法读取更新状态。');
    renderUpdate(reply.structuredContent);
  } catch (err) {
    $('update-status').textContent = err.message;
  } finally {
    if (initialized && !document.hidden && (updateInfo?.checking || updateInfo?.installing || $('update-dialog').open))
      updateTimer = setTimeout(() => updateRequest('status'), updateInfo?.checking || updateInfo?.installing ? 1000 : 5000);
  }
}
$('statusVersion').onclick = $('version-open').onclick = () => {
  $('update-dialog').showModal();
  void updateRequest('status');
};
$('update-dialog').onclose = () => { confirmedTarget = null; if (updateInfo) renderUpdate(updateInfo); };
$('update-auto').onchange = async e => {
  const enabled = e.target.checked;
  await updateRequest('configure', {enabled});
  if (enabled) void updateRequest('auto');
};
$('update-check').onclick = () => updateRequest('check');
$('update-dismiss').onclick = () => updateRequest('dismiss', {target:updateInfo.latest});
$('update-install').onclick = () => {
  confirmedTarget = updateInfo.latest;
  $('update-question').textContent = '确认更新到 v' + confirmedTarget + '？新版将在新聊天中生效。';
  renderUpdate(updateInfo);
  $('update-cancel').focus();
};
$('update-cancel').onclick = () => { confirmedTarget = null; renderUpdate(updateInfo); $('update-install').focus(); };
$('update-yes').onclick = () => {
  const target = confirmedTarget;
  confirmedTarget = null;
  void updateRequest('install', {target, confirmed:true});
};
$('update-copy').onclick = async () => {
  try { await navigator.clipboard.writeText($('update-commands').textContent); $('update-status').textContent = '已复制更新命令。'; }
  catch { $('update-status').textContent = '可选中命令后手动复制。'; }
};
$('update-notes').onclick = async e => {
  if (parent === window) return;
  e.preventDefault();
  const url = e.currentTarget.href;
  try {
    const reply = await request('ui/open-link', {url});
    if (reply?.isError) throw Error();
  } catch { $('update-status').textContent = '更新记录：' + url; }
};
document.addEventListener('visibilitychange', () => {
  if (initialized && !document.hidden) void updateRequest('auto');
});
$('retry').onclick=start;
start();
