/* Passage practice shares Lexa's source, selection and library. Device history
   is scoped to the active learner. The authored draft never awards a tier. */
var readingDialog, readingActive, readingBusy=false;
function readingOwner(){return nabuClient.session.user?.id||'guest';}
function readingSlot(kind){return 'nabu:lexa-reading:'+readingOwner()+':'+kind;}
function readingLocal(kind,value,session=false){
  try{
    const storage=session?sessionStorage:localStorage,key=readingSlot(kind);
    if(value===undefined)return JSON.parse(storage.getItem(key)||'null');
    if(value===null)storage.removeItem(key);else storage.setItem(key,JSON.stringify(value));
  }catch{return null;}
}
function readingBack(origin){
  const T=state.texts.find(t=>t.id===origin.document);
  if(!T || !N.positionAnchorCurrent(origin.revision,T) || T.text.slice(origin.start,origin.end)!==origin.surface){
    nabuStatus='Text changed. Open the current passage and select a word again.';nabuBar();return;
  }
  state.view=T.id;editing=false;render();
  for(const [li,line] of tlines.entries()){
    const x=line.segs.find(s=>s.w&&s.start===origin.start&&s.end===origin.end);
    if(!x)continue;
    select(keyOf(x.s,T.lang),x.n,li);
    const button=$('#sheet [data-n="'+x.n+'"]');
    if(button){
      button.focus({preventScroll:true});
      if(Number.isFinite(origin.top))window.scrollBy(0,button.getBoundingClientRect().top-origin.top);
      button.scrollIntoView({block:'nearest'});
    }
    return;
  }
  nabuStatus='The saved word boundary changed. Select the word in the current passage.';nabuBar();
}
function readingCurrent(model){
  const T=state.texts.find(t=>t.id===model.origin.document);
  return model.epoch===nabuClient.epoch && model.owner===readingOwner() && T &&
    N.positionAnchorCurrent(model.origin.revision,T) && T.text.slice(model.origin.start,model.origin.end)===model.origin.surface;
}
function readingOptions(items){
  return items.map(item=>'<option value="'+esc(item.id)+'">'+esc(item.title)+'</option>').join('');
}
function readingFilter(){
  const code=$('#reading-language').value;
  const normalize=value=>value.normalize('NFC').toLocaleLowerCase(code);
  const query=normalize($('#reading-search').value.trim());
  const items=readings(code,$('#reading-kind').value).filter(item=>normalize(item.title).includes(query));
  $('#reading-item').innerHTML=readingOptions(items);
  $('#reading-count').textContent=items.length?items.length+' available':'No matching entries';
  $('[data-reading="open"]').disabled=!items.length;
}
function readingMenu(code=N.languageCode(cur()?.language)||'en',kind='passages'){
  const available=readings(code,kind),last=readingLocal('last:'+code);
  const langs=N.languages.map(l=>'<option value="'+esc(l.code)+'"'+(l.code===code?' selected':'')+'>'+esc(l.name)+'</option>').join('');
  nabuDialog('Read and practise','<label>Passage language <select id="reading-language">'+langs+'</select></label>'+
    '<label>Collection <select id="reading-kind"><option value="passages">Passages</option><option value="words"'+(kind==='words'?' selected':'')+'>Word bank</option></select></label>'+
    '<label>Find a reading <input id="reading-search" type="search" dir="auto" autocomplete="off"></label>'+
    '<label>Reading <select id="reading-item" dir="'+dirOf(N.scriptOf(code))+'">'+readingOptions(available)+'</select></label>'+
    '<span class="small" id="reading-count" aria-live="polite">'+available.length+' available</span>'+
    '<button class="btn primary" data-reading="open">Open passage</button>'+
    '<button class="btn" data-reading="history">Practice history</button>'+
    (last?'<button class="btn" data-reading="fresh">Check in a new sentence</button>':'')+
    '<p class="small">Authored draft passages. Responses are saved on this device. Formal assessment is off.</p>');
}
async function readingHistory(code){
  const epoch=nabuClient.epoch,owner=readingOwner();
  let rows;
  try{const db=await openReadingHistory();try{rows=await recentReadingAttempts(db,owner,code);}finally{db.close();}}
  catch{if(epoch===nabuClient.epoch)nabuDialog('Practice history','<p>Device history is unavailable.</p>');return;}
  if(epoch!==nabuClient.epoch || owner!==readingOwner() || !$('#reading-language') || $('#reading-language').value!==code)return;
  const items=rows.map(a=>{
    const r=a.responses[0];
    const result=r?(r.correct?'Correct':'Incorrect')+(r.independent?' · first response without help':' · first response with support'):
      a.closed==='skipped'?'Skipped':a.closed==='compared'?'Compared with the meaning':a.closed==='closed'?'Closed without an answer':'Unfinished';
    return '<li><bdi>'+esc(a.origin.surface)+'</bdi> · '+esc(result)+(a.responses.length>1?' · '+(a.responses.length-1)+' retries':'')+'</li>';
  }).join('');
  nabuDialog('Practice history',items?'<ul>'+items+'</ul>':'<p>No practice recorded on this device for this language yet.</p>');
}
function readingOpen(){
  const code=$('#reading-language').value,item=readings(code,$('#reading-kind').value).find(i=>i.id===$('#reading-item').value);
  if(!item)return;
  const language=N.languages.find(l=>l.code===code).name;
  let T=state.texts.find(t=>t.readingItem===item.id && t.text===item.text && t.language===language);
  if(!T){
    T=blank({id:'reading-'+crypto.randomUUID(),title:item.title,text:item.text,language,lang:N.scriptOf(language,item.text)});
    T.readingItem=item.id;
    try{N.inspectSnapshot({...state,texts:[...state.texts,T]});}
    catch{nabuDialogError(Error('This reading would exceed the library limit for texts or total size. Open a reading already in your library, or export your library and free space before adding another.'));return;}
    state.texts.push(T);
  }
  state.view=T.id;editing=false;nabuClose();save();render();
}
function readingOrigin(T,r){
  return {document:T.id,revision:N.positionAnchor(T),start:r.start,end:r.end,unit:'utf16',surface:T.text.slice(r.start,r.end),
    scalarStart:[...T.text.slice(0,r.start)].length,scalarEnd:[...T.text.slice(0,r.end)].length,
    top:$('#sheet [data-n="'+sel.n+'"]')?.getBoundingClientRect().top};
}
async function readingStart(fresh,chosen){
  if(readingBusy||readingActive)return;
  const code=fresh?$('#reading-language').value:N.languageCode(cur().language);
  const origin=fresh?readingLocal('last:'+code):readingOrigin(cur(),nabuSelectedRange());
  if(!origin)return;
  const T=state.texts.find(t=>t.id===origin.document), target=T&&(chosen?bankSenses(code,origin.surface).some(c=>c.id===chosen)&&wordReading(chosen,code):targetFor(T,origin));
  if(!target||!N.positionAnchorCurrent(origin.revision,T)||fresh&&target.id!=='book'){
    if(fresh)readingLocal('last:'+code,null);
    nabuClose();readingBack(origin);return;
  }
  const output=nabuOutput(),options=makeOptions(target,output);
  const a={id:crypto.randomUUID(),owner:readingOwner(),origin,code,itemId:target.id,
    promptId:'reading-v1:'+code+':'+target.id+':'+(fresh?'followup':'guided'),fresh,output,
    mode:options.length?'reading-recognition':'self-review',quality:'authored-draft',assessmentEvidenceCreated:false,
    support:fresh?[]:['card-available'],responses:[],opened:Date.now()};
  const m={epoch:nabuClient.epoch,owner:a.owner,origin,target,options,attempt:a,db:null,unsaved:false};
  readingBusy=true;
  try{
    try{m.db=await openReadingHistory();await startReadingAttempt(m.db,a);}
    catch{m.unsaved=true;a.support.push('history-unavailable');}
    if(!readingCurrent(m)){m.db?.close();return;}
    nabuClose();readingActive=m;
    readingLocal('interrupted',{id:a.id,origin},true);
    if(!readingDialog){
      readingDialog=document.createElement('dialog');readingDialog.className='reading-check';readingDialog.setAttribute('aria-labelledby','reading-heading');
      document.body.append(readingDialog);
      readingDialog.addEventListener('cancel',e=>{e.preventDefault();readingAction('close');});
      readingDialog.addEventListener('keydown',e=>e.stopPropagation());
    }
    for(let i=options.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[options[i],options[j]]=[options[j],options[i]];}
    readingDraw();readingDialog.showModal();readingDialog.querySelector('button')?.focus();
  }finally{readingBusy=false;}
}
function readingDraw(){
  const m=readingActive,a=m.attempt,pack=readingPacks[a.code],r=a.responses.at(-1);
  const showAnswer=a.support.includes('hint')||!!r,meaning=m.target.meaning(a.output);
  const source=a.fresh?pack.fresh:state.texts.find(t=>t.id===m.origin.document).text;
  const word=a.fresh?pack.freshWord:m.target.scope,at=a.fresh?source.indexOf(word):source.lastIndexOf(word,m.origin.start);
  const stimulus=at<0?esc(source):esc(source.slice(0,at))+'<mark>'+esc(word)+'</mark>'+esc(source.slice(at+word.length));
  const direction=dirOf(N.scriptOf(a.code,source));
  const btn=(action,label,lang)=>'<button class="btn" data-reading="'+action+'"'+(lang?' lang="'+esc(lang)+'" dir="'+dirOf(N.scriptOf(lang,label))+'"':'')+'>'+esc(label)+'</button>';
  readingDialog.innerHTML='<h2 id="reading-heading">Reading practice</h2><p lang="'+esc(a.code)+'" dir="'+direction+'">'+stimulus+'</p>'+
    '<p>'+ (m.target.category?'Which meaning matches the word-bank entry you chose?':m.options.length?'What does the marked word mean here?':'Recall the meaning of the marked expression, then compare.')+'</p>'+
    (showAnswer?'<p class="reading-feedback" role="status" dir="auto">'+(r?(r.correct?'Correct':'Incorrect')+(r.independent?' on the first try without help.':' with support.')+' ':'')+'<bdi lang="'+esc(a.output)+'">'+esc(meaning)+'</bdi></p>':'')+
    ((!r||a.retry)&&m.options.length?m.options.map(o=>btn('answer-'+o.id,o.label,a.output)).join(''):'')+
    (!r&&!showAnswer?btn('hint',m.options.length?'Hint':'Show meaning'):'')+
    (r&&!r.correct&&!a.retry?btn('retry','Try again'):'')+
    (!r?btn('skip','Skip'):'')+btn('close','Back to text')+
    '<p class="small">'+(m.unsaved?'Session only · history unavailable.':'Draft practice · saved on this device.')+'</p>';
}
async function readingAction(action){
  const m=readingActive;if(!m||readingBusy)return;
  const end=action==='close'||action==='skip';
  if(!readingCurrent(m)){
    readingDialog.close();m.db?.close();readingActive=null;
    nabuStatus='Account or source changed. Open the passage and select again.';nabuBar();return;
  }
  readingBusy=true;
  const update=a=>{
    if(a.closed)return;
    if(end){a.closed=a.responses.length?'answered':action==='skip'?'skipped':a.support.includes('hint')?'compared':'closed';a.finished=Date.now();}
    else if(action==='hint'&&!a.responses.length&&!a.support.includes('hint'))a.support.push('hint');
    else if(action==='retry'&&a.responses.length)a.retry=true;
    else if(action.startsWith('answer-')&&m.options.some(o=>'answer-'+o.id===action))gradeChoice(a,action.slice(7));
  };
  try{
    try{if(!m.db||m.unsaved)throw Error();m.attempt=await changeReadingAttempt(m.db,m.attempt.id,m.owner,update);}
    catch{m.unsaved=true;if(!m.attempt.support.includes('history-unavailable'))m.attempt.support.push('history-unavailable');update(m.attempt);}
    if(!readingCurrent(m)){readingDialog.close();readingActive=null;m.db?.close();return;}
    if(!end){readingDraw();readingDialog.querySelector('button')?.focus();return;}
    if(m.target.id==='book'&&!m.attempt.fresh&&m.attempt.responses.length&&!m.unsaved)readingLocal('last:'+m.attempt.code,m.origin);
    readingLocal('interrupted',null,true);readingDialog.close();m.db?.close();readingActive=null;readingBack(m.origin);
  }finally{readingBusy=false;}
}
document.addEventListener('click',e=>{
  const a=e.target.closest('[data-reading]')?.dataset.reading;
  if(!a)return;
  if(a==='menu')readingMenu();
  else if(a==='sense')readingStart(false,e.target.closest('[data-sense]').dataset.sense).catch(nabuDialogError);
  else if(a==='open')readingOpen();
  else if(a==='history')readingHistory($('#reading-language').value).catch(nabuDialogError);
  else if(a==='guided'||a==='fresh')readingStart(a==='fresh').catch(nabuDialogError);
  else readingAction(a).catch(nabuDialogError);
});
document.addEventListener('input',e=>{if(e.target.id==='reading-search')readingFilter();});
document.addEventListener('change',e=>{if(['reading-language','reading-kind'].includes(e.target.id)){const id=e.target.id;readingMenu($('#reading-language').value,$('#reading-kind').value);document.getElementById(id)?.focus();}});
window.NabuLexa.ready.finally(async()=>{
  const p=readingLocal('interrupted',undefined,true);if(!p)return;
  readingLocal('interrupted',null,true);
  const owner=readingOwner(),epoch=nabuClient.epoch;
  try{const db=await openReadingHistory();try{await changeReadingAttempt(db,p.id,owner,a=>{if(!a.closed)a.closed='interrupted';});}finally{db.close();}}catch{}
  if(epoch===nabuClient.epoch&&owner===readingOwner())readingBack(p.origin);
});
