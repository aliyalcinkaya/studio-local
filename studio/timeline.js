// Subtitle times use the same 24 fps frame clock as the waveform. End is exclusive.
let subtitleDrag=null, editingSubtitle=-1
const subtitleAt=f=>edit.subtitles.findIndex(s=>s.start<=f&&f<s.end)
const clamp=(n,min,max)=>Math.min(max,Math.max(min,n))
const menu=$('trackMenu')
function showSubtitle(){
 const index=subtitleAt(frame)
 const label=$('subtitleText')
 const text=edit.subtitles[index]?.text||''
 if(label.textContent!==text)label.textContent=text
 label.hidden=!text
 const last=$('subtitles').querySelector('[aria-current]')
 const current=$('subtitles').children[index]
 if(last!==current){
  last?.removeAttribute('aria-current')
  current?.setAttribute('aria-current','true')
 }
 const action=index<0?'Add subtitle':'Edit subtitle'
 $('subtitleTool').title=action+' at playhead'
 $('subtitleTool').setAttribute('aria-label',action)
}
function positionSubtitle(btn,sub){
 btn.style.left=100*sub.start/edit.frames+'%'
 btn.style.width=100*(sub.end-sub.start)/edit.frames+'%'
 btn.title=time(sub.start)+' – '+time(sub.end)+' · '+sub.text
}
function paintSubtitles(){
 const lane=$('subtitles')
 lane.hidden=$('subtitleIcon').hidden=!edit.subtitles.length
 lane.replaceChildren(...edit.subtitles.map((sub,index)=>{
  const btn=document.createElement('button')
  btn.className='subtitle';btn.dataset.sub=index
  const title=document.createElement('span')
  title.textContent=sub.text
  btn.append(title)
  for(const side of ['start','end']){
   const handle=document.createElement('i')
   handle.dataset.edge=side
   handle.title='Drag subtitle '+side
   btn.append(handle)
  }
  positionSubtitle(btn,sub)
  btn.onclick=e=>{
   if(e.detail===0){stop();seek(sub.start);openSubtitle(index)}
  }
  return btn
 }))
}
function openSubtitle(index=subtitleAt(frame)){
 stop()
 const sub=edit.subtitles[index]
 const next=edit.subtitles.find(s=>s.start>frame)
 const start=sub?.start??frame
 if(start>=edit.frames){notify('Move the playhead before the end of the recording.');return}
 const end=sub?.end??Math.min(start+72,next?.start??edit.frames)
 editingSubtitle=index
 $('subtitleHeading').textContent=sub?'Edit subtitle':'Add subtitle'
 $('saveSubtitle').textContent=sub?'Save subtitle':'Add subtitle'
 $('deleteSubtitle').hidden=!sub
 $('subtitleInput').value=sub?.text||''
 $('subtitleIn').value=time(start)
 $('subtitleOut').value=time(end)
 $('subtitleMessage').textContent='Times follow the music, even when shots move.'
 $('subtitleDialog').showModal()
 $('subtitleInput').focus()
}
$('subtitleTool').onclick=()=>openSubtitle()
function commitSubtitles(subs,at){
 remember()
 edit.subtitles=subs
 $('subtitleDialog').close()
 paintSubtitles();paintCuts();seek(at);save()
}
function removeSubtitle(index){
 commitSubtitles(edit.subtitles.filter((_,i)=>i!==index),frame)
}
$('deleteSubtitle').onclick=()=>removeSubtitle(editingSubtitle)
$('subtitleForm').onsubmit=e=>{
 e.preventDefault()
 const text=$('subtitleInput').value.split(/\r?\n/).map(l=>l.trim()).filter(Boolean).join('\n')
 const start=parseTime($('subtitleIn').value),end=parseTime($('subtitleOut').value)
 const subs=edit.subtitles.filter((_,i)=>i!==editingSubtitle)
 const hint=$('subtitleMessage')
 if(!text){hint.textContent='Enter subtitle text.';return}
 if(start===null||end===null||start>=end||end>edit.frames){
  hint.textContent='Use an In before Out, between 00:00.00 and '+time(edit.frames)+'.';return
 }
 const overlap=subs.find(s=>s.start<end&&s.end>start)
 if(overlap){hint.textContent='Overlaps a subtitle at '+time(overlap.start)+' – '+time(overlap.end)+'.';return}
 subs.push({text,start,end})
 commitSubtitles(subs.sort((a,b)=>a.start-b.start),start)
}
const lane=$('subtitles')
lane.onpointerdown=e=>{
 const btn=e.target.closest('.subtitle')
 if(!btn||e.button!==0||e.ctrlKey||!e.isPrimary)return
 e.stopPropagation()
 stop()
 const index=+btn.dataset.sub
 const {start,end}=edit.subtitles[index]
 subtitleDrag={btn,index,start,end,x:e.clientX,side:e.target.dataset.edge,initial:snapshot()}
 lane.setPointerCapture(e.pointerId)
}
lane.onpointermove=e=>{
 const d=subtitleDrag
 if(!d||(!d.moved&&Math.abs(e.clientX-d.x)<3))return
 d.moved=true
 const {index,start,end,side,btn}=d
 const delta=Math.round((e.clientX-d.x)*edit.frames/track.getBoundingClientRect().width)
 const min=edit.subtitles[index-1]?.end??0,max=edit.subtitles[index+1]?.start??edit.frames
 const sub=edit.subtitles[index]
 if(side==='start')sub.start=clamp(start+delta,min,end-1)
 else if(side==='end')sub.end=clamp(end+delta,start+1,max)
 else{
  const shift=clamp(delta,min-start,max-end)
  sub.start=start+shift;sub.end=end+shift
 }
 positionSubtitle(btn,sub)
 seek(side==='end'?sub.end-1:sub.start)
}
lane.onlostpointercapture=e=>{
 if(!subtitleDrag)return
 const {index,start,end,moved,initial}=subtitleDrag
 subtitleDrag=null
 const sub=edit.subtitles[index]
 if(!moved){seek(start);openSubtitle(index);return}
 if(start!==sub.start||end!==sub.end){
  remember(initial)
  save()
 }
}
lane.onpointercancel=()=>{
 if(!subtitleDrag)return
 const {index,start,end,initial}=subtitleDrag
 Object.assign(edit.subtitles[index],{start,end})
 subtitleDrag=null
 paintSubtitles();seek(initial.frame)
}

// The context menu uses the shot under the pointer.
function closeMenu(){menu.hidden=true}
document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target))closeMenu()},true)
window.addEventListener('blur',closeMenu)
window.addEventListener('resize',closeMenu)
document.addEventListener('scroll',e=>{if(!menu.contains(e.target))closeMenu()},true)
function menuKeys(e){
 if(e.key==='Escape'||e.key==='Tab'){
  if(e.currentTarget===menu)closeMenu()
  else if(e.key==='Tab')e.currentTarget.hidePopover()
  return
 }
 if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return
 e.preventDefault();e.stopPropagation()
 const list=[...e.currentTarget.querySelectorAll('button:enabled')]
 const pos=list.indexOf(document.activeElement)
 const next=e.key==='Home'?0:e.key==='End'?list.length-1:pos+(e.key==='ArrowDown'?1:-1)
 list[(next+list.length)%list.length].focus()
}
menu.onkeydown=picker.onkeydown=$('projectMenu').onkeydown=menuKeys
$('projectMenu').ontoggle=e=>{
 if(e.newState==='open'&&$('projectMenu').matches(':popover-open')){
  closeMenu()
  $('saveAs').focus({preventScroll:true})
 }
}
$('projectMenu').addEventListener('click',e=>{
 if(e.target.closest('button'))$('projectMenu').hidePopover()
},true)
$('songTool').onclick=e=>trackTools(e,true)
$('songTool').oncontextmenu=e=>trackTools(e,true)
songName.onclick=e=>edit.soundtrack?trackTools(e,true):openSongs()
track.oncontextmenu=e=>trackTools(e,!!e.target.closest('#audio'))
function trackTools(e,onSong){
 $('projectMenu').hidePopover()
 if(!edit||loading||drag||subtitleDrag)return
 e.preventDefault()
 stop()
 const keyboard=e.type==='click'||(e.clientX===0&&e.clientY===0)
 const header=document.createElement('div')
 menu.replaceChildren(header)
 function action(label,command,{danger=false,disabled=false}={}){
  const btn=document.createElement('button')
  btn.type='button';btn.textContent=label;btn.setAttribute('role','menuitem')
  btn.classList.toggle('danger',danger)
  btn.disabled=typeof command==='string'?$(command).disabled:disabled
  btn.onclick=()=>{
   closeMenu()
   if(typeof command==='string')$(command).click()
   else command()
  }
  menu.append(btn)
 }
 const divider=()=>menu.append(document.createElement('hr'))
 if(onSong){
  header.textContent=edit.soundtrack||'Song'
  header.title=header.textContent
  const disabled=!edit.soundtrack
  action('Select all',selectSong,{disabled})
  action('Replace',openSongs,{disabled})
  action('Delete',()=>changeSong({name:'',frames:0,peaks:[]}),{danger:true,disabled})
  action('Add new',disabled?openSongs:pickSong)
  if(keyboard){placeMenu();return}
  divider()
 }
 const shot=e.target.closest('.shot,[data-gap]')
 const chip=e.target.closest('.subtitle')
 let f=Math.min(edit.frames-1,timelineFrame(e))
 if(shot){
  const i=Number(shot.dataset.shot??shot.dataset.gap)
  f=keyboard?edit.cuts[i]:clamp(f,edit.cuts[i],end(i)-1)
 }else if(chip){
  const sub=edit.subtitles[+chip.dataset.sub]
  f=keyboard?sub.start:clamp(f,sub.start,sub.end-1)
 }
 if(!onSong)seek(f)
 const index=subtitleAt(f)
 const onShot=!!e.target.closest('#strip')
 const gap=isGap(items[active])
 if(!onSong)header.textContent=(onShot?(gap?'Gap':'Shot '+pad(active+1)):chip?'Subtitle':'Timeline')+'   ·   '+time(f)
 const split=()=>{seek(f);insert(f)}
 if(onShot){
  action('Split here',split,{disabled:!canInsert(f,shotAt(f))})
  action('Add shot',addShot,{disabled:!gap&&!canInsert()})
  action('Duplicate shot',()=>insert(null),{disabled:!canInsert()})
  divider()
  action('Add media',pickMedia)
  action('Compare takes','takes')
  divider()
 }else if(!chip){
  action('Play from here',()=>{seek(f);toggle()})
  action('Split shot here',split,{disabled:!canInsert(f,shotAt(f))})
  divider()
 }
 action(index<0?'Add subtitle here':'Edit subtitle',()=>{seek(f);openSubtitle(index)})
 if(chip)action('Delete subtitle',()=>removeSubtitle(index),{danger:true})
 else if(onShot)action('Delete shot',deleteShot,{danger:true,disabled:gap})
 else{
  divider()
  action('Zoom in','more');action('Zoom out','less');action('Fit whole song','fit')
 }
 placeMenu()
 function placeMenu(){
  const rect=e.target.getBoundingClientRect()
  menu.hidden=false
  menu.style.left=clamp(keyboard?rect.left:e.clientX,6,document.documentElement.clientWidth-menu.offsetWidth-6)+'px'
  menu.style.top=clamp(keyboard?rect.bottom:e.clientY,6,innerHeight-menu.offsetHeight-6)+'px'
  menu.querySelector('button:enabled')?.focus({preventScroll:true})
 }
}
$('help').onclick=()=>{stop();$('helpDialog').showModal()}
