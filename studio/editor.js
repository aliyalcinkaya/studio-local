// Structure belongs to a cut. Sources stay in Media even after an undo or delete.
let moving=null,picking=false
function blocked(){
 return loading||$('projectPicker').matches(':popover-open')||drag||picking||moving!==null||!$('trackMenu').hidden||subtitleDrag||document.querySelector('dialog[open]')
}
function cutLabel(){
 return edit.name||(edit.version==='pov'?'POV cut':'Original cut')
}
const picker=$('projectPicker'),switchProject=$('switchProject')
$('allProjects').onclick=()=>{picker.hidePopover();$('homeLink').click()}
function positionPicker(){
 const rect=switchProject.getBoundingClientRect()
 picker.style.left=clamp(rect.left,6,document.documentElement.clientWidth-picker.offsetWidth-6)+'px'
 picker.style.top=rect.bottom+4+'px'
 picker.style.maxHeight=Math.max(80,innerHeight-rect.bottom-12)+'px'
}
window.addEventListener('resize',()=>{if(picker.matches(':popover-open'))positionPicker()})
picker.ontoggle=async e=>{
 if(e.newState!=='open'||!picker.matches(':popover-open'))return
 closeMenu()
 stop()
 const list=$('projectChoices')
 list.replaceChildren()
 positionPicker()
 try{
  await Promise.all([saving,renaming])
  const projects=await api('projects')
  if(!picker.matches(':popover-open'))return
  for(const project of projects){
   const heading=document.createElement('strong')
   heading.textContent=project.name
   list.append(heading)
   const songs=new Set([edit.song,...project.cuts.map(c=>c.song)])
   for(const song of songs){
    const choices=new Map(project.cuts.filter(c=>c.song===song).map(c=>[c.version,c.name]))
    if(song===edit.song){
     const guide=story.guides?.[song]
     if(guide?.inserts&&guide.frames===edit.frames)choices.set('pov','POV cut')
     choices.set('original','Original cut')
     choices.set(edit.version,cutLabel())
    }
    const group=document.createElement('div'),label=document.createElement('small')
    label.textContent=song||'Silent preview'
    group.setAttribute('role','group')
    group.setAttribute('aria-label',label.textContent)
    group.append(label)
    for(const [version,name] of choices){
     const current=song===edit.song&&version===edit.version
     const button=document.createElement('button')
     button.setAttribute('role','menuitemradio')
     button.setAttribute('aria-checked',current)
     button.textContent=name
     button.title=name
     button.onclick=()=>{
      picker.hidePopover()
      if(!current)loadSong(song,version,song===edit.song?frame:0)
     }
     group.append(button)
    }
    list.append(group)
   }
  }
  list.querySelector('[aria-checked=true]')?.focus({preventScroll:true})
  list.scrollTop=0
 }catch(err){picker.hidePopover();notify(err.message)}
}
$('saveAs').onclick=()=>{
 if(!edit||loading)return
 stop()
 $('cutName').value=(cutLabel().slice(0,70)+' copy')
 $('forkStatus').textContent=''
 $('newCut').showModal()
 $('cutName').select()
}
$('nameForm').onsubmit=async event=>{
 event.preventDefault()
 const name=$('cutName').value.trim()
 if(!name){$('forkStatus').textContent='Enter a name for this cut.';return}
 const button=$('nameForm').querySelector('button')
 button.disabled=true
 $('newCut').oncancel=e=>e.preventDefault()
 try{
  await saving
  const cut=await createCut(edit,name)
  unsaved=false
  $('newCut').close()
  await loadSong(edit.song,cut.version,frame)
  if(edit.version===cut.version)notify('Editing '+cut.name)
 }catch(err){$('forkStatus').textContent=err.message}
 finally{button.disabled=false;$('newCut').oncancel=null}
}
async function createCut(data,name){
 const cut=await api('save-as',{...data,newName:name})
 library.variants.push({...cut,song:data.song,style:data.style})
 return cut
}
function snapshot(){return {edit:structuredClone(edit),frame,songSource}}
function restore(from,to){
 if(!from.length)return
 stop()
 to.push(snapshot())
 const previous=from.pop()
 ;({edit,frame}=previous)
 if(previous.songSource!==songSource)setSongSource(previous.songSource)
 else drawBeats()
 paintBoard();seek(frame);save()
}
function changed(index,structural=false){
 if(structural)edit.baseline=[...edit.cuts]
 frame=edit.cuts[index]
 paintBoard();seek(frame);save()
}
function canInsert(at=null,index=active){
 if(isGap(items[index]))return false
 const start=edit.cuts[index], stopAt=end(index)
 return items.length<500 && (at===null ? stopAt-start>=2 : at>start && at<stopAt)
}
function insert(at,template){
 if(!canInsert(at))return
 const i=active, length=end(i)-edit.cuts[i]
 stop();remember()
 const item=template?{key:template.key,title:template.title,takes:[],selected:'auto'}:structuredClone(items[i])
 const boundary=at??edit.cuts[i]+Math.floor(length/2)
 if(at!==null){
  // Preserve source time on both sides of the split, including alternate takes.
  items[i].takes.forEach((take,n)=>{
   if(!take.duration)return
   const rate=take.rate||(take.end-take.start)*24/length
   const split=take.start+(at-edit.cuts[i])*rate/24
   const next=item.takes[n]
   if(split<take.end){
    take.end=split;next.start=split
   }else{
    next.start=Math.max(take.start,take.end-.00001)
    next.rate=1
   }
  })
 }
 items.splice(i+1,0,item)
 edit.cuts.splice(i+1,0,boundary)
 edit.notes.splice(i+1,0,template?template.note:edit.notes[i])
 changed(i+1,true)
}
function addShot(){
 stop()
 const gap=isGap(items[active])
 if(guideItems.length===1&&art(edit.style,1)===blackFrame){
  if(!gap)return insert(null,guideItems[0])
  return pickMedia()
 }
 $('addShot').querySelector('p').textContent=gap?'Choose artwork to fill this gap. The timing stays the same.':'Choose starting artwork for the second half of this shot. You can replace it with your own still or clip.'
 $('gallery').replaceChildren(...guideItems.map(template=>{
  const btn=document.createElement('button'),img=new Image()
  img.src=art(edit.style,template.key);img.alt=''
  img.classList.toggle('reverse',template.reverse)
  btn.append(img,template.title)
  btn.onclick=()=>{
   $('addShot').close()
   if(!gap)return insert(null,template)
   remember()
   Object.assign(items[active],{key:template.key,title:template.title,selected:'auto'})
   edit.notes[active]=template.note
   changed(active)
  }
  return btn
 }))
 $('addShot').showModal()
}
function deleteShot(index=active){
 if(!items[index]||isGap(items[index]))return
 stop();remember()
 // Clear the picture, never the timing slot. Retain source takes for recovery.
 items[index].selected='gap'
 if(index!==active)frame=edit.cuts[index]
 paintBoard();seek(frame);save()
}
function reorder(from,slot){
 if(slot===from||slot===from+1)return
 stop();remember()
 const lengths=edit.cuts.map((cut,i)=>end(i)-cut)
 const target=slot>from?slot-1:slot
 for(const list of [items,edit.notes,lengths])list.splice(target,0,list.splice(from,1)[0])
 let cursor=0
 lengths.forEach((length,i)=>{edit.cuts[i]=cursor;cursor+=length})
 changed(target,true)
}
function dropTarget(event){
 if(moving===null&&event.target.closest('#audio'))return $('audio')
 const shot=event.target.closest('.shot,.panel,[data-gap]')
 if(shot)return shot
 if(event.target.closest('.cut')){
  const rect=track.getBoundingClientRect()
  const index=shotAt((event.clientX-rect.left)*edit.frames/rect.width)
  return $('strip').querySelector('[data-shot="'+index+'"],[data-gap="'+index+'"]')
 }
 if(event.target.closest('#screen')&&moving===null)return $('screen')
}
function clearDrag(){
 document.querySelectorAll('.over,.before,.after').forEach(el=>el.classList.remove('over','before','after'))
}
$('panels').ondragstart=$('strip').ondragstart=e=>{
 const shot=e.target.closest('.shot,.panel')
 if(!shot)return
 stop()
 moving=Number(shot.dataset.shot)
 e.dataTransfer.effectAllowed='move'
 e.dataTransfer.setData('text/plain',shot.getAttribute('aria-label'))
}
document.addEventListener('dragend',()=>{moving=null;clearDrag()})
document.addEventListener('dragleave',clearDrag)
document.addEventListener('dragover',e=>{
 if(moving===null&&!e.dataTransfer.types.includes('Files'))return
 e.preventDefault()
 clearDrag()
 const el=dropTarget(e)
 if(!el||!edit||loading||document.querySelector('dialog[open]')){e.dataTransfer.dropEffect='none';return}
 e.dataTransfer.dropEffect=moving===null?'copy':'move'
 const rect=el.getBoundingClientRect()
 el.classList.add(moving===null?'over':e.clientX<rect.left+rect.width/2?'before':'after')
})
document.addEventListener('drop',e=>{
 if(moving===null&&!e.dataTransfer.files.length)return
 e.preventDefault()
 const el=dropTarget(e)
 clearDrag()
 const from=moving
 moving=null
 if(!el||!edit||loading||document.querySelector('dialog[open]'))return
 if(el===$('audio'))return importSong(e.dataTransfer.files)
 const index=el===$('screen')?active:Number(el.dataset.shot??el.dataset.gap)
 if(from===null)importFiles([...e.dataTransfer.files],index)
 else{
  const rect=el.getBoundingClientRect()
  reorder(from,index+Number(e.clientX>=rect.left+rect.width/2))
 }
})
function selectedTake(item,id=item.selected){return item.takes.find(t=>t.id===id)}
function takeOptions(item){
 if(item.key==='panel')return item.takes
 const options=art(edit.style,item.key)===blackFrame?[]:[{id:'art',name:'Storyboard still'}]
 if(library.motion[edit.style].includes(item.key))options.push({id:'auto',name:'Motion folder · '+item.key+'.mp4'})
 if(!item.takes.length&&!options.length)return [{id:'auto',name:'Empty shot'}]
 return options.concat(item.takes)
}
const blackFrame='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"><rect width="16" height="9"/></svg>')
function visual(item,id=item.selected){
 if(id==='gap')return {thumb:blackFrame,still:blackFrame,video:null,reverse:false}
 const take=selectedTake(item,id)
 if(take){
  const path='Media/'+take.id+'/',thumb=path+'thumb.jpg'
  return {thumb,still:take.duration?thumb:path+'still.png',video:take.duration?path+'preview.mp4':null,reverse:false}
 }
 const still=art(edit.style,item.key)
 const legacy=id==='auto'&&library.motion[edit.style].includes(item.key)
 return {thumb:still,still,reverse:item.key==='10',video:legacy?media('Motion/'+edit.style+'/'+item.key+'.mp4'):null}
}
function syncVideo(el,take,offset,length){
 if(!el?.duration)return
 const start=take?.start||0, limit=take?.end||el.duration
 const rate=take?.rate||(limit-start)*24/length
 const desired=Math.min(el.duration-.00001,Math.max(start,limit-.00001),start+Math.min(offset,length-1)*rate/24)
 if(Math.abs(el.currentTime-desired)>.00001)el.currentTime=Math.max(0,desired)
}
function pickMedia(){
 stop();picking=true;$('upload').click()
}
$('moreTakes').onclick=pickMedia
$('upload').oncancel=()=>{picking=false}
$('upload').onchange=()=>{
 picking=false
 const files=[...$('upload').files]
 $('upload').value=''
 if(files.length)importFiles(files,active)
}
$('busy').oncancel=e=>e.preventDefault()
async function uploadTake(file,path='import'){
 if(file.size>2*1024**3)throw Error('Choose a file up to 2 GB.')
 const res=await fetch(path,{method:'POST',headers:{'Content-Type':'application/octet-stream','X-Studio-File':encodeURIComponent(file.name)},body:file})
 const result=await res.json()
 if(!res.ok)throw Error(result.error||'Could not read this file.')
 return result
}
async function importFiles(files,index){
 stop()
 $('compare').close()
 $('busy').showModal()
 const takes=[],errors=[]
 try{
  for(const file of files){
   $('importing').textContent=file.name+' · Making a local preview…'
   try{
    takes.push(await uploadTake(file))
   }catch(e){errors.push(file.name+' · '+e.message)}
  }
  if(takes.length){
   remember()
   items[index].takes.push(...takes)
   items[index].selected=takes[0].id
   changed(index)
  }
 }finally{$('busy').close()}
 notify(errors.length?errors.join(' / '):'Added '+takes.length+' to shot '+pad(index+1)+'. Open Takes to compare.')
}

const takeStrip=$('takeStrip')
function updateTakeArrows(){
 const max=takeStrip.scrollWidth-takeStrip.clientWidth
 $('takeArrows').hidden=max<=1
 $('takeLeft').disabled=takeStrip.scrollLeft<1
 $('takeRight').disabled=takeStrip.scrollLeft>=max-1
}
function revealTake(){
 const current=takeStrip.querySelector('[aria-pressed=true]')
 if(!current||!takeStrip.clientWidth)return
 const left=current.offsetLeft,right=left+current.offsetWidth
 if(left<takeStrip.scrollLeft)takeStrip.scrollLeft=left
 else if(right>takeStrip.scrollLeft+takeStrip.clientWidth)takeStrip.scrollLeft=right-takeStrip.clientWidth
 updateTakeArrows()
}
new ResizeObserver(revealTake).observe(takeStrip)
takeStrip.onscroll=updateTakeArrows
for(const [key,direction] of [['takeLeft',-1],['takeRight',1]]){
 $(key).onclick=()=>takeStrip.scrollBy({left:direction*(takeStrip.firstElementChild.offsetWidth+6),behavior:'smooth'})
}
function paintTakes(item){
 const options=takeOptions(item)
 $('takes').textContent='Takes · '+options.length
 takeStrip.hidden=isGap(item)
 if(takeStrip.hidden){
  takeStrip.replaceChildren()
  $('takeArrows').hidden=true
  return
 }
 const current=options.find(t=>t.id===item.selected)||options[0]
 const buttons=options.map((take,index)=>{
  const view=visual(item,take.id)
  const button=document.createElement('button')
  button.title=take.name
  button.setAttribute('aria-label','Take '+(index+1)+' · '+take.name)
  button.setAttribute('aria-pressed',take===current)
  const image=new Image()
  image.src=view.thumb;image.alt='';image.draggable=false
  image.classList.toggle('reverse',view.reverse)
  button.append(image)
  if(view.video)button.insertAdjacentHTML('beforeend',icon('play'))
  button.onclick=()=>{
   if(take===current)return
   const keyboard=button.matches(':focus-visible')
   useTake(take.id)
   if(keyboard)takeStrip.children[index].focus({preventScroll:true})
  }
  return button
 })
 takeStrip.replaceChildren(...buttons)
 revealTake()
}
function paintSourcePrompt(item,id){
 const prompts=story.prompts
 const key=id==='art'?prompts.art[edit.style+'/'+item.key]:prompts.takes[id]
 const text=prompts.text[key]
 const sheet=key?.endsWith('/board')||key?.endsWith('-sheet')||key==='contact-studies'
 $('sourceLabel').textContent=!text?'Original prompt':sheet?'Original sheet prompt':candidate?.duration?'Source image prompt':'Original image prompt'
 $('shotPrompt').textContent=text||'No prompt saved for this take.'
 $('shotPrompt').scrollTop=0
 $('copySource').hidden=!text
}
async function copyPrompt(text){
 try{
  await navigator.clipboard.writeText(text)
  notify('Prompt copied')
 }catch{notify('Select the prompt text and copy it manually.')}
}
$('copyPrompt').onclick=()=>copyPrompt([edit.notes[active],styleDirection(edit.style),sheetFormat()].filter(Boolean).join('\n\n'))
$('copySource').onclick=()=>copyPrompt($('shotPrompt').textContent)

let candidate,comparison
const span=()=>end(active)-edit.cuts[active]
function preview(id,choice){
 const {video,still,reverse}=visual(items[active],choice)
 const el=document.createElement(video?'video':'img')
 if(video){
  el.muted=true;el.playsInline=true;el.onloadedmetadata=updatePreview
 }else{
  el.classList.toggle('reverse',reverse);el.alt=''
 }
 el.src=video||still
 $(id).replaceChildren(el)
}
function pausePreview(){
 cancelAnimationFrame(comparison)
 comparison=null
 $('previewPlay').innerHTML=icon('play')
 $('previewPlay').setAttribute('aria-label','Play comparison')
}
function updatePreview(){
 const offset=Number($('position').value)
 $('positionTime').textContent=time(offset)+' / '+time(span())
 syncVideo($('current').querySelector('video'),selectedTake(items[active]),offset,span())
 syncVideo($('candidate').querySelector('video'),candidate,offset,span())
}
$('position').oninput=()=>{pausePreview();updatePreview()}
$('previewPlay').onclick=()=>{
 if(comparison)return pausePreview()
 if(+$('position').value>=span()-1)$('position').value=0
 const start=performance.now()-Number($('position').value)*1000/24
 $('previewPlay').innerHTML=icon('pause')
 $('previewPlay').setAttribute('aria-label','Pause comparison')
 function play(){
  const f=Math.floor((performance.now()-start)*24/1000)
  $('position').value=Math.min(span()-1,f)
  updatePreview()
  if(f>=span()-1)pausePreview()
  else comparison=requestAnimationFrame(play)
 }
 play()
}
$('compare').onclose=()=>{
 pausePreview()
 $('current').replaceChildren();$('candidate').replaceChildren()
}
function adjust(){
 const start=$('sourceIn').valueAsNumber, end=$('sourceOut').valueAsNumber
 const fit=$('autoRate').getAttribute('aria-pressed')==='true'
 const rate=fit?0:$('rate').valueAsNumber
 const valid=start>=0&&end>start&&end<=candidate.duration&&(fit||(rate>=.05&&rate<=16))
 $('use').disabled=!valid
 if(!valid){
  $('result').textContent='Choose a range within '+candidate.duration.toFixed(3)+' s and speed from 0.05× to 16×.'
  return
 }
 Object.assign(candidate,{start,end,rate})
 const length=span()/24, delta=(end-start)/rate-length
 const info=fit?'Fit · '+((end-start)/length).toFixed(3)+'×':Math.abs(delta)<.001?'Exact fit':
   delta>0?'Stops at '+(start+length*rate).toFixed(3)+' s in source':'Holds last frame for '+(-delta).toFixed(2)+' s'
 $('result').textContent='Source '+candidate.duration.toFixed(3)+' s · '+info+' · Later cuts stay in place.'
 updatePreview()
}
for(const field of ['sourceIn','sourceOut','rate']){
 $(field).oninput=()=>{
  if(field==='rate')$('autoRate').setAttribute('aria-pressed',false)
  adjust()
 }
}
$('autoRate').onclick=()=>{
 $('autoRate').setAttribute('aria-pressed',true)
 $('rate').value='';$('rate').placeholder='Auto'
 adjust()
}
function choose(){
 pausePreview()
 const id=$('choices').value
 candidate=structuredClone(selectedTake(items[active],id))
 paintSourcePrompt(items[active],id)
 preview('candidate',id)
 $('position').value=0
 $('trim').hidden=!candidate?.duration
 $('scrub').hidden=!$('compare').querySelector('video')
 $('use').disabled=false
 if(candidate?.duration){
  $('sourceIn').value=candidate.start
  $('sourceOut').value=candidate.end
  $('rate').value=candidate.rate||''
  $('rate').placeholder='Auto'
  $('autoRate').setAttribute('aria-pressed',!candidate.rate)
  adjust()
 }else{
  $('result').textContent=id==='auto'?'Motion folder clips fit the shot. Add the clip as media for independent trim and speed.':'The still fills the shot.'
  updatePreview()
 }
}
$('choices').onchange=choose
$('takes').onclick=()=>{
 stop()
 const item=items[active], options=takeOptions(item)
 if(!item.takes.length&&art(edit.style,item.key)===blackFrame)return pickMedia()
 const current=isGap(item)?{id:'gap',name:'Gap'}:options.find(t=>t.id===item.selected)||options[0]
 $('takeTitle').textContent=isGap(item)?'Takes':pad(active+1)+' · '+item.title
 $('takeHelp').textContent=(span()/24).toFixed(2)+' s in this cut · '+(options.length===1?'Add media to compare another take.':'Compare before choosing a take.')
 $('currentName').textContent=current.name
 $('position').max=span()-1
 $('choices').replaceChildren(...options.map((t,i)=>new Option(pad(i+1)+' · '+t.name,t.id)))
 $('choices').value=isGap(item)?options[0].id:current.id
 preview('current',current.id)
 choose()
 $('compare').showModal()
}
function useTake(id,trim){
 stop()
 remember()
 const item=items[active]
 if(trim)Object.assign(selectedTake(item,id),trim)
 item.selected=id
 paintBoard();seek(frame);save()
}
$('use').onclick=()=>{
 $('compare').close()
 useTake($('choices').value,candidate)
}
