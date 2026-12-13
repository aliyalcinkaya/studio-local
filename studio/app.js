const $ = id => document.getElementById(id)
const paths = {
 frame:'M2 5h20v14H2zM5 11V8h4m10 5v3h-4',
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3c-1 0-1 1-1 2m0 3v.1',
 beat:'M2 12h5l3-8 4 16 3-8h5',
 speaker:'M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8M19 5q7 7 0 14',
 muted:'M3 9h4l5-5v16l-5-5H3zM16 9l6 6m0-6-6 6',
 copy:'M9 9h12v12H9zM5 15H3V3h12v2',
 cc:'M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2zM10 9H8q-2 0-2 3t2 3h2M18 9h-2q-2 0-2 3t2 3h2',
 text:'M5 7V4h14v3M12 4v16M8 20h8',
 folder:'M3 19V5h7l2 3h9v11z', export:'M12 15V3m-5 5 5-5 5 5M4 14v6h16v-6',
 arrow:'M6 18 18 6M7 6h11v11',close:'M5 5l14 14M5 19 19 5',
 play:'M6 4v16l13-8z',pause:'M6 4h4v16H6zM14 4h4v16h-4z',
 prev:'M6 5v14M18 5v14L8 12z',next:'M18 5v14M6 5v14l10-7z',
 start:'M4 5v14m15-14L9 12l10 7',loop:'M17 2l4 4-4 4M3 11V9q0-3 3-3h15M7 22l-4-4 4-4m14-1v2q0 3-3 3H3',
 full:'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6',music:'M9 17V6l12-3v11M9 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0m12-3a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
 undo:'M3 11l6-6m-6 6 6 6m-6-6h12q6 0 6 7',layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5'
}
const icon = key => `<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" fill="${['play','pause','prev','next'].includes(key)?'currentColor':'none'}" aria-hidden="true"><path d="${paths[key]}"/></svg>`
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon))
let items=[], guideItems=[], redo=[], zoom=1, revision, editId, pending=0, unsaved=false
const viewport=$('viewport')
let edit, story, library, active=-1, frame=0, running=false, looping=false, anchor, undo=[], loading=false, saving=Promise.resolve()
const sound=$('sound'), movie=$('movie'), track=document.querySelector('.track')
const pad=n=>String(n).padStart(2,'0')
function media(path){
 return path+'?v='+(library.media[path]||'')
}
function art(style,n){
 const path='Art/'+style+'/'+pad(n)+'.png'
 return library.media[path]?media(path):blackFrame
}
const trackID=song=>library.tracks[song]||'silent'
const storageKey=location.pathname
const time=(f,exact=true)=>pad(Math.floor(f/1440))+':'+pad(Math.floor(f/24)%60)+(exact?'.'+pad(Math.round(f%24*100/24)):'')
const end=i=>edit.cuts[i+1]??edit.frames
const shotAt=f=>edit.cuts.findLastIndex(v=>v<=f)
const isGap=item=>item.selected==='gap'
// Keep only a transparent drop target for empty time, never a numbered shot.
function emptySpace(index){
 const space=document.createElement('div')
 space.dataset.gap=index
 return space
}
function shotCount(){
 const n=items.filter(item=>!isGap(item)).length
 return n+(n===1?' shot':' shots')
}
// Allow one retry if several keyframe requests briefly exhaust local sockets.
document.addEventListener('error', event=>{
 const img=event.target
 if(img.tagName==='IMG' && img.src && img.dataset.retried!==img.src){
  img.dataset.retried=img.src
  setTimeout(()=>{if(!img.naturalWidth && img.src===img.dataset.retried)img.src=img.src},300)
 }
},true)
let timer
function notify(message){
 $('toast').textContent=message; $('toast').hidden=false
 clearTimeout(timer); timer=setTimeout(()=>$('toast').hidden=true,5000)
}
async function api(path, data){
 const res=await fetch(path,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})
 const result=await res.json()
 if(!res.ok) throw Error(result.error||'Unable to process the edit.')
 return result
}
function save(){
 const snapshot=structuredClone(edit)
 pending++
 $('status').textContent='Saving…'
 saving=saving.then(async()=>{
  const saved=await api('save',{...snapshot,revision})
  revision=saved.revision
  unsaved=false
  $('status').textContent='Saved locally'
 }).catch(e=>{
  $('status').textContent='Not saved'
  unsaved=true
  notify(e.message)
 }).finally(()=>pending--)
}
window.addEventListener('beforeunload',event=>{
 if(unsaved||pending||$('busy').open){event.preventDefault();event.returnValue=''}
})
function drawPeaks(canvas,peaks,color){
 const ctx=canvas.getContext('2d')
 const w=canvas.width=Math.min(16000,canvas.clientWidth*2), h=canvas.height=canvas.clientHeight*2
 if(!peaks?.length||!w)return
 let max=0
 for(const peak of peaks)max=Math.max(max,peak)
 if(!max)return
 ctx.fillStyle=color
 for(let x=0;x<w;x+=4){
  const start=Math.floor(x/w*peaks.length), stop=Math.ceil((x+4)/w*peaks.length)
  let level=0
  for(let j=start;j<Math.min(stop,peaks.length);j++)level=Math.max(level,peaks[j])
  if(!level)continue
  const size=Math.max(2,level*h/max)
  ctx.fillRect(x,(h-size)/2,3,size)
 }
}
function paintCuts(){
 const handles=$('strip').querySelectorAll('.cut')
 $('strip').querySelectorAll('.shot,[data-gap]').forEach((shot,i)=>{
  const left=100*edit.cuts[i]/edit.frames+'%'
  shot.style.left=left
  shot.style.width=100*(end(i)-edit.cuts[i])/edit.frames+'%'
  if(!isGap(items[i]))shot.title=items[i].title+' · '+time(edit.cuts[i])+' – '+time(end(i))
  if(i)handles[i-1].style.left=left
 })
 refreshClipAudio()
 $('undo').disabled=!undo.length
 $('redo').disabled=!redo.length
}
function paintBoard(){
 items=edit.structure
 $('count').textContent=shotCount()
 paintPanels()
 paintArtDirection()
 $('strip').replaceChildren()
 items.forEach((item,i)=>{
  const gap=isGap(item)
  if(i){
   const edge=document.createElement('div')
   edge.className='cut';edge.dataset.index=i
   edge.hidden=gap&&isGap(items[i-1])
   edge.title=gap?'Drag end of '+items[i-1].title:'Drag start of '+item.title
   $('strip').append(edge)
  }
  if(gap){
   $('strip').append(emptySpace(i))
   return
  }
  const title=item.title,view=visual(item)
  const shot=document.createElement('button')
  shot.className='shot'
  shot.setAttribute('aria-keyshortcuts','Delete Backspace')
  shot.dataset.shot=i; shot.draggable=true
  shot.setAttribute('aria-label',pad(i+1)+' '+title)
  const img=new Image()
  img.src=view.thumb; img.alt=''; img.draggable=false
  img.classList.toggle('reverse',view.reverse)
  const number=document.createElement('b'),label=document.createElement('span')
  number.textContent=pad(i+1);label.textContent=title
  shot.append(img,number,label)
  $('strip').append(shot)
 })
 paintCuts()
 paintSubtitles()
 show(true)
}
function follow(){
 const x=frame/edit.frames*track.clientWidth
 if(x<viewport.scrollLeft||x>viewport.scrollLeft+viewport.clientWidth-1)
  viewport.scrollLeft=x-viewport.clientWidth*.25
}
function drawTimeline(){
 if(!edit)return
 track.style.width=zoom*100+'%'
 const perSecond=track.clientWidth*24/edit.frames
 const step=[.5,1,2,5,10,15,20,30,60,120,300,600].find(s=>s*perSecond>=(s<1?84:62))||1200
 $('ruler').style.setProperty('--tick',step*perSecond/5+'px')
 $('ruler').replaceChildren()
 for(let t=0;t*24<edit.frames;t+=step){
  if(t && t*perSecond>track.clientWidth-23)break
  const label=document.createElement('span')
  label.style.left=100*t*24/edit.frames+'%'
  label.textContent=time(t*24,step<1)
  $('ruler').append(label)
 }
 $('less').disabled=zoom===1
 $('more').disabled=zoom===16
 $('fit').textContent=zoom===1?'Fit':zoom+'×'
 drawSong()
 drawClipAudio()
}
function setZoom(value){
 zoom=Math.min(16,Math.max(1,value))
 drawTimeline()
 viewport.scrollLeft=frame/edit.frames*track.clientWidth-viewport.clientWidth*.35
}
$('less').onclick=()=>setZoom(zoom/2)
$('more').onclick=()=>setZoom(zoom*2)
$('fit').onclick=()=>setZoom(1)
function show(force=false){
 showSubtitle()
 updateTempo()
 $('time').textContent=time(frame)
 $('head').style.left=100*frame/edit.frames+'%'
 const i=shotAt(frame)
 if(force||active!==i){
  active=i
  const item=items[i]
  const view=visual(item),clip=view.video
  const gap=isGap(item)
  $('startShot').hidden=gap||!!view.video||view.still!==blackFrame||running
  $('startMusic').hidden=!!edit.soundtrack
  $('still').src=view.still
  $('still').classList.toggle('reverse',view.reverse)
  $('still').alt=gap?'Gap':item.title
  movie.pause(); movie.hidden=true
  movie.onloadedmetadata=null
  if(clip){
   movie.onloadedmetadata=()=>{movie.hidden=false; syncClip()}
   movie.src=clip
  }else movie.removeAttribute('src')
  paintTakes(item)
  $('counter').textContent=gap?'':'SHOT '+pad(i+1)+' / '+items.length
  $('badge').textContent=(clip?'Motion  ·  ':'')+((end(i)-edit.cuts[i])/24).toFixed(2)+' s'
  $('title').disabled=$('notes').disabled=gap
  $('title').value=gap?'Gap':item.title
  $('notes').value=gap?'Drop media into the empty space or choose a replacement in Takes.':edit.notes[i]
  $('promptLabel').parentElement.hidden=gap
  $('notes').scrollTop=0
  $('copyPrompt').disabled=gap||!edit.notes[i].trim()
  $('start').value=time(edit.cuts[i]); $('end').value=time(end(i))
  $('start').disabled=i===0; $('end').disabled=i===items.length-1
  markPanel(i)
  document.querySelectorAll('.shot').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.shot===i))

 }
 syncClip()
}
function syncClip(){
 if(!movie.hidden && movie.duration){
  syncVideo(movie,selectedTake(items[active]),frame-edit.cuts[active],end(active)-edit.cuts[active])
 }
}
function seek(f,force=false){
 frame=Math.max(0,Math.min(edit.frames,Math.round(f)))
 anchor=performance.now()-frame*1000/24
 seekSong()
 show(force)
 syncVideoAudio(true)
 if(!drag)follow()
}
function stop(){
 running=false; sound.pause();stopVideoAudio()
 if(items[active]&&!isGap(items[active])&&$('still').getAttribute('src')===blackFrame&&!movie.getAttribute('src'))$('startShot').hidden=false
 $('play').innerHTML=icon('play'); $('play').setAttribute('aria-label','Play')
 cancelAnimationFrame(tick.id)
}
function tick(){
 if(!running)return
 const f=Math.floor(playbackPosition()*24)
 if(looping&&f>=end(active))seek(edit.cuts[active])
 else if(f>=edit.frames){stop(); seek(edit.frames); return}
 else if(frame!==f){frame=f;show();follow()}
 syncVideoAudio()
 tick.id=requestAnimationFrame(tick)
}
function toggle(){
 if(!edit||loading)return
 if(running)return stop()
 if(frame>=edit.frames)seek(0)
 running=true
 $('startShot').hidden=true
 enableVideoAudio()
 $('play').innerHTML=icon('pause');$('play').setAttribute('aria-label','Pause')
 anchor=performance.now()-frame*1000/24
 seekSong()
 tick()
}
function remember(previous=snapshot()){
 undo.push(previous); if(undo.length>80)undo.shift()
 redo=[]; $('undo').disabled=false; $('redo').disabled=true
}
function retime(index,value){
 const min=edit.cuts[index-1]+1, max=end(index)-1
 edit.cuts[index]=Math.min(max,Math.max(min,value))
 paintCuts()
}
function parseTime(value){
 const parts=value.trim().match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/)
 if(!parts||(parts[1]&&Number(parts[2])>=60))return null
 const n=Math.round((Number(parts[1]||0)*60+Number(parts[2]))*24)
 return Number.isSafeInteger(n)?n:null
}
function timingInput(el,offset){
 el.onchange=()=>{
  const i=active, idx=i+offset
  const n=parseTime(el.value)
  if(n===null){notify('Use minutes and seconds, e.g. 01:04.50');show(true);return}
  stop();remember();retime(idx,n);seek(edit.cuts[i],true);save()
 }
 el.onkeydown=e=>{if(e.key==='Enter')el.blur()}
}
timingInput($('start'),0);timingInput($('end'),1)
let drag=null
function timelineFrame(e){
 const rect=track.getBoundingClientRect()
 return Math.max(0,Math.min(edit.frames,Math.round((e.clientX-rect.left)*edit.frames/rect.width)))
}
function move(e){
 if(!drag)return
 const f=timelineFrame(e)
 if(drag.index){
  retime(drag.index,f)
  seek(edit.cuts[drag.index],true)
 }else seek(f)
}
track.onpointerdown=e=>{
 if(e.target.closest('button')||!edit||e.button!==0||e.ctrlKey)return
 stop();track.setPointerCapture(e.pointerId)
 drag={index:Number(e.target.dataset.index)||0}
 if(drag.index){remember();e.target.classList.add('active')}
 else move(e)
}
track.onpointermove=move
track.onlostpointercapture=()=>{if(drag?.index){document.querySelector('.cut.active')?.classList.remove('active');save()}drag=null}
$('undo').onclick=()=>restore(undo,redo)
$('redo').onclick=()=>restore(redo,undo)
$('reset').onclick=()=>{stop();remember();edit.cuts=[...edit.baseline];paintCuts();show(true);save()}
for(const field of ['notes','title']){
 const el=$(field)
 let typing=false
 el.onfocus=()=>{stop();typing=false}
 el.onblur=()=>{if(field==='title')el.value=items[active].title;typing=false}
 el.oninput=()=>{
  if(field==='title'&&!el.value.trim())return
  if(!typing){remember();typing=true}
  if(field==='notes'){
   edit.notes[active]=el.value
   $('copyPrompt').disabled=!el.value.trim()
  }else{
   items[active].title=el.value
   const shot=$('strip').querySelector('[data-shot="'+active+'"]')
   shot.querySelector('span').textContent=el.value
   shot.setAttribute('aria-label',pad(active+1)+' '+el.value)
   paintCuts()
  }
  save()
 }
}
$('start').onfocus=stop
$('end').onfocus=stop
$('styles').onclick=async e=>{
 const key=e.target.closest('button')?.dataset.style
 if(!key||key===edit.style||loading)return
 stop()
 try{
  await saving
  if(unsaved)throw Error('Use Save as new cut to keep unsaved work before switching styles.')
  const song=edit.song
  const result=await api('styles',{song})
  if(song!==edit.song||loading)return
  const last=sessionStorage.getItem(styleStorage(song,key))
  const resume=library.variants.some(c=>c.song===song&&c.style===key&&c.version===last)
  await loadSong(song,resume?last:(key===result.originalStyle?'original':'style-'+key),frame)
 }catch(err){notify(err.message)}
}
$('strip').onclick=e=>{
 const btn=e.target.closest('button')
 if(btn){btn.focus({preventScroll:true});seek(edit.cuts[+btn.dataset.shot])}
}
$('play').onclick=toggle
$('screen').onclick=e=>{if(!e.target.closest('#startShot'))toggle()}
$('startMusic').onclick=()=>pickSong()
$('startPicture').onclick=()=>pickMedia()
$('first').onclick=()=>seek(0)
$('prev').onclick=()=>seek(edit.cuts[Math.max(0,active-1)])
$('next').onclick=()=>seek(edit.cuts[Math.min(items.length-1,active+1)])
$('loop').onclick=()=>{$('loop').setAttribute('aria-pressed',looping=!looping);syncVideoAudio(true)}
$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.querySelector('.monitor').requestFullscreen()
document.onkeydown=e=>{
 if(!edit||loading||!$('trackMenu').hidden||document.querySelector('dialog[open]')||e.target.matches('input,textarea,select,#moreActions,#homeLink,#switchProject,#shotPrompt')||e.target.closest('#takeStrip,.takeTools,#copyPrompt')||document.querySelector('header :popover-open'))return
 if(e.metaKey||e.ctrlKey){
  if(e.code==='KeyZ'){e.preventDefault();$(e.shiftKey?'redo':'undo').click()}
  return
 }
 if(['Delete','Backspace'].includes(e.key)||['Delete','Backspace'].includes(e.code)){
  if(e.defaultPrevented||e.isComposing||e.altKey||e.shiftKey||blocked()||e.target.isContentEditable||e.target===$('tempo'))return
  // Zoom and playback controls can hold focus while the playhead selects a shot.
  // Song, subtitle and text controls own their own deletion.
  const panel=e.target.closest('.panel')
  if(!panel&&e.target!==document.body&&!e.target.closest('#strip,.controls,.tools'))return
  e.preventDefault()
  if(!e.repeat)deleteShot(panel&&!running?Number(panel.dataset.shot):active)
  return
 }
 const key={Space:'play',ArrowLeft:'prev',ArrowRight:'next',Home:'first'}[e.code]
 if(key){
  e.preventDefault();$(key).click()
  if(key!=='play'&&e.target.closest('.panel,.shot')){
   const current=e.target.closest('.panel')?'#panels [aria-current]':'#strip [aria-pressed=true]'
   const target=document.querySelector(current)
   if(target)target.focus({preventScroll:true})
   else e.target.blur()
  }
 }
}
document.querySelectorAll('[data-folder]').forEach(b=>b.onclick=()=>api('folder',{target:b.dataset.folder}).catch(e=>notify(e.message)))
const aspectDialog=$('aspectDialog'),aspectRatio=$('aspectRatio'),framing=$('framing')
function setFrame(target,ratio,mode){
 const [w,h]=ratio.split(':').map(Number)
 target.style.setProperty('--ratio',w/h)
 target.style.setProperty('--framing',mode==='fill'?'cover':'contain')
}
function previewFrame(){
 setFrame($('framePreview'),aspectRatio.value,framing.value)
}
aspectRatio.onchange=framing.onchange=previewFrame
$('aspect').onclick=async()=>{
 stop()
 if(await renaming===false)return
 aspectRatio.replaceChildren(...Object.keys(library.sizes).map(r=>new Option(r,r)))
 aspectRatio.value=library.project.aspectRatio
 framing.value=library.project.framing
 // Freeze the selected source at its current playback position before trying a crop.
 const canvas=$('framePreview').querySelector('canvas')
 const video=!movie.hidden&&movie.readyState>=2
 const source=video?movie:$('still')
 const w=video?movie.videoWidth:source.naturalWidth,h=video?movie.videoHeight:source.naturalHeight
 canvas.width=Math.min(w,960)
 canvas.height=w?Math.round(canvas.width*h/w):0
 canvas.classList.toggle('reverse',source.classList.contains('reverse'))
 if(w&&h)canvas.getContext('2d').drawImage(source,0,0,canvas.width,canvas.height)
 previewFrame()
 aspectDialog.showModal()
}
$('cancelAspect').onclick=()=>aspectDialog.close()
$('aspectForm').onsubmit=e=>{
 e.preventDefault()
 aspectDialog.close()
 if(aspectRatio.value!==library.project.aspectRatio||framing.value!==library.project.framing)
  saveProject('project-frame',{aspectRatio:aspectRatio.value,framing:framing.value})
}
$('export').onclick=()=>{
 stop()
 const {aspectRatio,framing}=library.project
 const resolution=$('resolution'),last=resolution.value
 const labels={'720':'720p','1080':'1080p','2160':'4K UHD'}
 resolution.replaceChildren(...Object.entries(library.sizes[aspectRatio]).map(([id,[w,h]])=>
  new Option((aspectRatio==='16:9'?labels[id]+' · ':'')+w+' × '+h,id,false,id===last)))
 if(!$('mp4').disabled)$('progress').textContent=''
 $('summary').textContent=[story.styles[edit.style][0],aspectRatio,framing==='fill'?'Fill':'Fit',shotCount(),edit.soundtrack||'No song',time(edit.frames,!!(edit.frames%24))].join('  ·  ')
 $('encoding').textContent='24 fps · H.264'+(edit.soundtrack?' with the selected song':(!videoLane.hidden&&!edit.videoAudioMuted?' with video audio':' · Silent'))
 if(!videoLane.hidden)$('summary').textContent+=edit.videoAudioMuted?'  ·  Video audio muted':'  ·  Video audio on'
 $('subtitleExport').hidden=!edit.subtitles.length
 $('blend').disabled=!library.blender||$('mp4').disabled
 $('blendInfo').textContent=library.blender?'Editable strips, notes and shot markers':'Install Blender and restart Studio to enable'
 $('outputs').showModal()
}
for(const kind of ['blend','mp4'])$(kind).onclick=async()=>{
 const options=document.querySelectorAll('.choice,#resolution')
 options.forEach(b=>b.disabled=true)
 $('progress').textContent=kind==='mp4'?'Rendering video…':'Building the Blender timeline…'
 try{
  const file=await api(kind,{...edit,resolution:$('resolution').value,projectRevision:library.project.revision})
  $('progress').textContent='Saved in Exports / '+file.split('/').slice(-2).join(' / ')
 }catch(e){$('progress').textContent=e.message}
 finally{options.forEach(b=>b.disabled=false);$('blend').disabled=!library.blender}
}
const styleStorage=(song,key)=>storageKey+'style:'+trackID(song)+':'+key
async function loadSong(song,version,at=0){
 if(loading)return
 stop();loading=true;switchProject.disabled=$('moreActions').disabled=true;document.querySelector("main").inert=true
 const guide=story.guides?.[song]
 const available=guide?.inserts?.length
 const last=sessionStorage.getItem(storageKey+'cut:'+trackID(song))
 if(version?.startsWith('cut-')&&!library.variants.some(v=>v.song===song&&v.version===version)){
  try{library=await api('library')}catch(err){notify(err.message)}
 }
 version=version||last||(available?'pov':'original')
 if(!['original','pov'].includes(version)&&!Object.keys(story.styles).some(k=>version==='style-'+k)&&!library.variants.some(v=>v.song===song&&v.version===version))version=available?'pov':'original'
 const same=song===edit?.song
 try{
  await saving
  if(unsaved)throw Error('Save conflict. Use Save as new cut to keep your changes.')
  let project
  try{project=await api('load',{song,version})}
  catch(err){
   if(version!=='pov'||!err.message.includes('no matching POV')) throw err
   project=await api('load',{song,version:'original'})
   notify('POV cut unavailable. Opened the original cut.')
  }
  ;({edit,items:guideItems,revision,editId}=project)
  undo=[];redo=[]; $('status').textContent=''
  switchProject.title='Switch project or cut · '+cutLabel()
  $('total').textContent=time(edit.frames,!!(edit.frames%24))
  frame=Math.max(0,Math.min(edit.frames,at))
  if(!same)zoom=1
  setSongSource({name:edit.soundtrack,frames:project.songFrames,peaks:project.peaks})
  paintBoard();drawTimeline();follow()
  sessionStorage.setItem(storageKey+'track',trackID(song))
  sessionStorage.setItem(storageKey+'cut:'+trackID(song),edit.version)
  sessionStorage.setItem(styleStorage(song,edit.style),edit.version)
  if(location.search&&!same){
   const z=Number(new URLSearchParams(location.search).get('zoom'))
   if([1,2,4,8,16].includes(z))setZoom(z)
  }
  updateViewUrl()
 }catch(e){
  notify(e.message)
  if(!edit&&song){loading=false;await loadSong('','original')}
 }finally{loading=false;switchProject.disabled=$('moreActions').disabled=!edit;document.querySelector("main").inert=false}
}
async function refresh(){
 if(blocked())return
 const startRevision=revision, projectRevision=library?.project.revision
 const next=await api('library')
 if(blocked()||pending||unsaved||startRevision!==revision||projectRevision!==library?.project.revision)return
 const changed=edit && next.revisions[editId] && next.revisions[editId]!==revision
 const newImages=library && JSON.stringify(library.media)!==JSON.stringify(next.media)
 if((changed||newImages)&&(running||document.activeElement.matches('textarea,input')))return
 if(changed && (!edit.song||next.songs.includes(edit.song))){
  await loadSong(edit.song,edit.version,frame)
  if(!unsaved&&revision===next.revisions[editId])$('status').textContent='Updated from disk'
 }
 if($('status').textContent==='Studio offline')$('status').textContent=''
 if(JSON.stringify(next)===JSON.stringify(library))return
 if(renaming||document.activeElement===projectName)return
 library=next
 displayProject(next.project)
 if(!edit){
  const requested=new URLSearchParams(location.search).get('track')||sessionStorage.getItem(storageKey+'track')
  const last=requested==='silent'?'':next.songs.find(song=>next.tracks[song]===requested)
  const preferred=Object.keys(story.guides||{}).find(s=>next.songs.includes(s))
  const params=new URLSearchParams(location.search)
  await loadSong(last===''||next.songs.includes(last)?last:preferred||next.songs[0]||'',params.get('cut'),Math.round((Number(params.get('at'))||0)*24))
 }else{
  if(newImages)paintBoard()
 }
}
window.addEventListener('resize',()=>{drawTimeline();if(edit)follow()})
async function init(){
 story=await api('story.json')
 await refresh()
 let syncing=false
 const sync=async()=>{
  if(document.hidden||syncing)return
  syncing=true
  try{await refresh()}catch{$('status').textContent='Studio offline'}finally{syncing=false}
 }
 setInterval(sync,4000)
 document.addEventListener('visibilitychange',sync)
 window.addEventListener('focus',sync)
}


const projectName=$('projectName')
let renaming=null
function displayProject(info){
 projectName.value=info.name
 document.title='Editor · Studio'
 projectName.disabled=false
 $('aspectValue').textContent=info.aspectRatio
 setFrame(document.documentElement,info.aspectRatio,info.framing)
 if(onBoard())$('sheetFormat').textContent=sheetFormat()
}
projectName.onfocus=()=>{projectName.select()}
projectName.onkeydown=e=>{
 if(e.isComposing)return
 if(e.key==='Escape')projectName.value=library.project.name
 if(e.key==='Escape'||e.key==='Enter'){e.preventDefault();projectName.blur()}
}
projectName.onblur=()=>{
 const name=projectName.value.trim()
 if(!name||name===library.project.name){
  if(!name)notify('Enter a project name.')
  displayProject(library.project)
  return
 }
 saveProject('project-name',{name})
}
function saveProject(path,changes){
 projectName.disabled=$('aspect').disabled=$('export').disabled=true
 pending++
 renaming=api(path,{...changes,revision:library.project.revision}).then(info=>{
  library.project=info
  displayProject(info)
  if(path==='project-frame')notify('Project updated · '+info.aspectRatio+' · '+(info.framing==='fill'?'Fill':'Fit'))
 }).catch(async err=>{
  notify(err.message)
  try{library.project=(await api('library')).project}catch{}
  displayProject(library.project)
  return false
 }).finally(()=>{pending--;renaming=null;$('aspect').disabled=$('export').disabled=false})
}
$('homeLink').onclick=async e=>{
 if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return
 e.preventDefault()
 if(loading)return
 stop()
 const [,nameSaved]=await Promise.all([saving,renaming])
 if(nameSaved===false)return
 if(unsaved||pending){notify('Use Save as new cut to keep your changes before leaving.');return}
 if(edit){
  const params=new URLSearchParams(location.search)
  params.set('at',(frame/24).toFixed(2))
  params.set('zoom',String(zoom))
  sessionStorage.setItem(storageKey+'resume',params.toString())
 }
 location.assign($('homeLink').href)
}
async function showProjects(){
 const projects=await api('projects')
 $('welcome').hidden=projects.length>0
 $('newProject').hidden=!projects.length
 const open=[...$('projects').querySelectorAll('details')].map(item=>item.open)
 $('projects').replaceChildren(...projects.map((project,index)=>{
  const card=projectCard(project)
  card.querySelector('details').open=!!open[index]
  return card
 }))
}
$('newProject').onclick=$('firstProject').onclick=()=>{
 $('newName').value=''
 $('projectDialog').showModal()
}
$('cancelProject').onclick=()=>$('projectDialog').close()
$('createProject').onsubmit=async event=>{
 event.preventDefault()
 const name=$('newName').value.trim()
 if(!name){$('newName').focus();return}
 $('createButton').disabled=true
 try{
  const {id}=await api('new-project',{name})
  location.assign('/p/'+id+'/')
 }catch(err){$('projectDialog').close();notify(err.message)}
 finally{$('createButton').disabled=false}
}
function projectCard({id,name,songs,cuts,tracks}){
 const card=document.createElement('article')
 const base='/p/'+id+'/'
 const resume=new URLSearchParams(sessionStorage.getItem(base+'resume')||'')
 const saved=sessionStorage.getItem(base+'track')
 const song=saved==='silent'?'':songs.find(s=>tracks[s]===saved)??cuts[0]?.song??songs[0]??''
 const track=tracks[song]||'silent'
 const cut=sessionStorage.getItem(base+'cut:'+track)
 const latest=cuts.find(c=>c.song===song&&c.version===cut)||cuts.find(c=>c.song===song)
 const url=new URLSearchParams({track})
 if(cut||latest)url.set('cut',cut||latest.version)
 if(resume.get('track')===track&&resume.get('cut')===cut)
  for(const key of ['view','at','zoom'])if(resume.has(key))url.set(key,resume.get(key))
 const link=document.createElement('a')
 link.className='projectLink'
 link.href=base+'?'+url
 const picture=latest?.cover||cuts.find(c=>c.cover)?.cover
 const cover=picture?new Image():document.createElement('div')
 if(picture){cover.alt='';cover.src=base+picture}
 else{cover.className='cover';cover.innerHTML=icon('layers')}
 const title=document.createElement('h2'),count=document.createElement('small')
 title.textContent=name
 count.textContent=songs.length+' recording'+(songs.length===1?'':'s')+' · '+cuts.length+' saved cut'+(cuts.length===1?'':'s')
 title.append(count)
 const arrow=document.createElement('i')
 arrow.innerHTML=icon('arrow')
 link.append(cover,title,arrow)
 card.append(link)
 const list=document.createElement('details'),summary=document.createElement('summary')
 summary.textContent='Recordings and cuts'
 list.append(summary)
 for(const track of [...songs,'']){
  const row=document.createElement('div'),recording=document.createElement('a')
  recording.textContent=track||'Silent preview'
  recording.href=base+'?'+new URLSearchParams({track:tracks[track]||'silent'})
  row.append(recording)
  for(const savedCut of cuts.filter(c=>c.song===track)){
   const item=document.createElement('a')
   item.textContent=savedCut.name
   item.title=savedCut.shots+' shots'
   item.href=base+'?'+new URLSearchParams({track:tracks[track]||'silent',cut:savedCut.version})
   row.append(item)
  }
  list.append(row)
 }
 card.append(list)
 return card
}
