const views={
 editor:[document.querySelector('.work'),$('editView')],
 storyboard:[$('board'),$('boardView')]
}
let studioView='editor'
const onBoard=()=>studioView==='storyboard'
function updateViewUrl(){
 const params=new URLSearchParams({track:trackID(edit.song),cut:edit.version})
 if(studioView!=='editor')params.set('view',studioView)
 history.replaceState(null,'',location.pathname+'?'+params)
}
function displayView(name){
 if(name==='art')name='storyboard' // Links saved before the views were combined.
 studioView=Object.hasOwn(views,name)?name:'editor'
 for(const [key,[panel,button]] of Object.entries(views)){
  panel.hidden=key!==studioView
  button.setAttribute('aria-pressed',key===studioView)
 }
}
function switchView(name){
 if(!edit||loading)return
 stop()
 displayView(name)
 if(onBoard()){paintPanels();markPanel(active)}
 paintArtDirection()
 updateViewUrl()
 drawTimeline();follow()
 window.scrollTo(0,0)
}
for(const [key,[,button]] of Object.entries(views))button.onclick=()=>switchView(key)

function previewArtwork(title,url){
 stop()
 $('refTitle').textContent=title
 $('refStyle').textContent=story.styles[edit.style].join(' · ')
 $('characters').hidden=!!url
 $('artPreview').hidden=!url
 if(url){
  $('artPreview').src=url
  $('artPreview').alt=title
 }else{
  $('her').src=$('characterA').src
  $('him').src=$('characterB').src
 }
 $('reference').showModal()
}
$('refs').onclick=()=>previewArtwork('Character references')
function artworkCard(label,url){
 const card=document.createElement('button'),image=new Image(),caption=document.createElement('span')
 image.src=url;image.loading='lazy';image.alt=''
 caption.textContent=label
 card.title=label
 card.append(image,caption)
 card.onclick=()=>previewArtwork(label,url)
 return card
}
// The original sheets have a final style paragraph, separate from their panel instructions.
function styleDirection(style){
 const sheet=story.prompts.text[style+'/board']||''
 return sheet.match(/^(?:Art direction|Style throughout):[ \t]*(.+)$/mi)?.[1]||story.styles[style][1]
}
function sheetFormat(){
 const ratio=library.project.aspectRatio
 const format=story.prompts.sheetFormat
 if(ratio==='16:9')return format
 // The contact sheet has three columns and four rows of equal frames.
 const [w,h]=ratio.split(':').map(Number)
 const gcd=(a,b)=>b?gcd(b,a%b):a
 const d=gcd(w*3,h*4)
 const orientation=(a,b)=>a===b?'square':a>b?'landscape':'portrait'
 return format.replace('4:3 landscape',3*w/d+':'+4*h/d+' '+orientation(w*3,h*4))
  .replace('16:9 widescreen',ratio+' '+orientation(w,h))
}
function paintArtDirection(){
 if(!onBoard())return
 const style=edit.style
 $('styleDirection').textContent=styleDirection(style)
 $('sheetFormat').textContent=sheetFormat()
 $('styles').replaceChildren(...Object.entries(story.styles).map(([key,[label,desc]])=>{
  const card=document.createElement('button'),image=new Image(),detail=document.createElement('small')
  card.className='style';card.dataset.style=key
  card.setAttribute('aria-pressed',key===style)
  card.setAttribute('aria-label',label)
  card.title=desc+' · Open separate edit'
  const example=art(key,3)
  if(example===blackFrame)image.hidden=true
  else image.src=example
  image.alt=''
  detail.textContent=desc
  card.append(image,label,detail)
  return card
 }))
 $('characterA').src=art(style,11)
 $('characterB').src=art(style,12)
 const folder='Art/'+style+'/'
 const sheets=[]
 for(const path of Object.keys(library.media).sort()){
  if(!path.startsWith(folder))continue
  const key=path.slice(folder.length,-4)
  if(key!=='board'&&!key.endsWith('-sheet'))continue
  const label=key==='board'?'Storyboard sheet':key.replaceAll('-',' ').replace(/\bpov\b/gi,'POV').replace(/^./,c=>c.toUpperCase())
  sheets.push(artworkCard(label,media(path)))
 }
 $('sheets').replaceChildren(...sheets)
 $('sheets').previousElementSibling.hidden=!sheets.length
 $('refs').hidden=$('refs').previousElementSibling.hidden=art(style,11)===blackFrame||art(style,12)===blackFrame
}
function markPanel(index){
 if(!onBoard())return
 const current=$('panels').querySelector('[data-shot="'+index+'"]')
 const last=$('panels').querySelector('[aria-current]')
 if(current!==last){
  last?.removeAttribute('aria-current')
  current?.setAttribute('aria-current','true')
 }
}
function paintPanels(){
 if(!onBoard())return
 $('boardCount').textContent=story.styles[edit.style][0]+'  /  '+shotCount().toUpperCase()+'  /  '+time(edit.frames)
 $('boardTitle').textContent=cutLabel()
 $('panels').replaceChildren(...items.map((item,index)=>{
  if(isGap(item))return emptySpace(index)
  const view=visual(item)
  const panel=document.createElement('button'),img=new Image()
  panel.className='panel';panel.dataset.shot=index;panel.draggable=true
  const num=pad(index+1)
  panel.setAttribute('aria-label','Edit shot '+num+' '+item.title)
  panel.title=edit.notes[index]||item.title
  img.src=view.video?view.thumb:view.still;img.alt='';img.draggable=false
  img.loading='lazy'
  img.classList.toggle('reverse',view.reverse)
  const row=document.createElement('div'),number=document.createElement('b')
  const title=document.createElement('span'),timing=document.createElement('time'),note=document.createElement('small')
  number.textContent=num;title.textContent=item.title;timing.textContent=time(edit.cuts[index])
  note.textContent=edit.notes[index]
  row.append(number,title,timing)
  panel.append(img,row)
  if(note.textContent)panel.append(note)
  if(view.video)panel.classList.add('motion')
  return panel
 }))
}
$('panels').onclick=e=>{
 const panel=e.target.closest('.panel')
 if(!panel)return
 stop();seek(edit.cuts[+panel.dataset.shot]);switchView('editor')
 $('strip').querySelector('[aria-pressed=true]').focus({preventScroll:true})
}
let chosen=new Set(),sheetUrl,processing=false
const sheet=$('sheetImage')
const grid=()=>({cols:$('cols').valueAsNumber,rows:$('rows').valueAsNumber})
const validGrid=({cols,rows})=>[cols,rows].every(n=>Number.isInteger(n)&&n>=1&&n<=20)&&cols<=sheet.naturalWidth&&rows<=sheet.naturalHeight
function sliceSummary(){
 const {cols,rows}=grid(),n=chosen.size
 $('selectedCount').textContent=n+' of '+(cols*rows||0)+' panels'
 $('selectAll').textContent=n===cols*rows?'Clear selection':'Select all'
 $('sliceInfo').textContent=n===items.length?'Keeps the current shot timing, titles and notes. Each panel becomes a new take.':'Spaces the selected panels evenly across the recording, left to right, row by row.'
 $('slice').disabled=processing||!n||!validGrid(grid())||n>edit.frames||!$('sheetCut').value.trim()
 if(n>edit.frames)$('sliceStatus').textContent='Choose fewer panels than recording frames.'
 else if(!processing)$('sliceStatus').textContent=''
}
function layoutCells(skipRefs=false){
 const {cols,rows}=grid()
 const cells=$('cells')
 cells.replaceChildren();chosen.clear()
 if(!validGrid({cols,rows})){
  sliceSummary()
  $('sliceStatus').textContent='Use whole numbers from 1 to 20 within the image dimensions.'
  return
 }
 cells.style.gridTemplateColumns='repeat('+cols+',1fr)'
 cells.style.gridTemplateRows='repeat('+rows+',1fr)'
 for(let i=0;i<rows*cols;i++){
  const b=document.createElement('button')
  b.setAttribute('aria-label','Panel '+(i+1))
  b.textContent=pad(i+1)
  if(!skipRefs||i<10)chosen.add(i)
  b.setAttribute('aria-pressed',chosen.has(i))
  b.onclick=()=>{
   if(chosen.has(i))chosen.delete(i)
   else chosen.add(i)
   b.setAttribute('aria-pressed',chosen.has(i));sliceSummary()
  }
  cells.append(b)
 }
 sliceSummary()
}
function loadSheet(file){
 if(sheetUrl)URL.revokeObjectURL(sheetUrl)
 sheetUrl=file?URL.createObjectURL(file):null
 $('slice').disabled=true
 $('cells').replaceChildren()
 $('sheetName').textContent=file?file.name:story.styles[edit.style][0]+' · board.png'
 $('sheetCut').value=(file?file.name.replace(/\.[^.]+$/,''):story.styles[edit.style][0]).slice(0,65)+' · Panels'
 sheet.onload=()=>layoutCells(!file)
 sheet.onerror=()=>{
  chosen.clear();$('slice').disabled=true
  $('sliceStatus').textContent='Could not read this image. Try a PNG, JPEG or WebP.'
 }
 sheet.src=sheetUrl||media('Art/'+edit.style+'/board.png')
}
$('sliceOpen').onclick=()=>{
 stop()
 $('cols').value=3;$('rows').value=4
 $('sliceStatus').textContent=''
 $('slicer').showModal()
 if(library.media['Art/'+edit.style+'/board.png'])loadSheet(null)
 else{
  $('sheetName').textContent='Choose a storyboard grid to begin.'
  $('sheetCut').value='Storyboard panels'
  $('cells').replaceChildren()
  chosen.clear()
  sliceSummary()
 }
}
$('slicer').onclose=()=>{
 if(sheetUrl)URL.revokeObjectURL(sheetUrl)
 sheetUrl=null;sheet.onload=sheet.onerror=null;sheet.removeAttribute('src')
}
$('slicer').oncancel=e=>{if(processing)e.preventDefault()}
$('pickSheet').onclick=()=>$('sheetFile').click()
$('sheetFile').onchange=()=>{
 const file=$('sheetFile').files[0]
 $('sheetFile').value=''
 if(file)loadSheet(file)
}
$('rows').oninput=$('cols').oninput=()=>layoutCells()
$('sheetCut').oninput=sliceSummary
$('selectAll').onclick=()=>{
 if(chosen.size!==$('cells').children.length)return layoutCells()
 chosen.clear()
 for(const b of $('cells').children)b.setAttribute('aria-pressed',false)
 sliceSummary()
}
async function slicePanel(i,cols,rows){
 const x=i%cols,y=Math.floor(i/cols)
 const w=sheet.naturalWidth/cols,h=sheet.naturalHeight/rows
 const left=Math.round(x*w),top=Math.round(y*h)
 const canvas=document.createElement('canvas')
 canvas.width=Math.round((x+1)*w)-left
 canvas.height=Math.round((y+1)*h)-top
 canvas.getContext('2d').drawImage(sheet,left,top,canvas.width,canvas.height,0,0,canvas.width,canvas.height)
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
 if(!blob)throw Error('Unable to slice this image. Try a smaller sheet.')
 return uploadTake(new File([blob],'Panel '+pad(i+1)+'.png',{type:'image/png'}))
}
$('slice').onclick=async()=>{
 if(processing||$('slice').disabled)return
 const {cols,rows}=grid()
 const selection=[...chosen].sort((a,b)=>a-b)
 const n=selection.length,name=$('sheetCut').value.trim()
 processing=true
 const controls=$('slicer').querySelectorAll('button,input')
 controls.forEach(el=>el.disabled=true)
 const status=$('sliceStatus')
 try{
  await saving
  if(unsaved)throw Error('Save this edit as a new cut before slicing.')
  const copy=structuredClone(edit)
  if(n!==items.length){
   copy.cuts=Array.from({length:n},(_,i)=>Math.floor(i*edit.frames/n))
   copy.baseline=[...copy.cuts]
   copy.notes=Array(n).fill('')
   copy.structure=selection.map(i=>({key:'panel',title:'Panel '+pad(i+1),takes:[],selected:'art'}))
  }
  for(const [index,i] of selection.entries()){
   status.textContent='Slicing panel '+(index+1)+' of '+n+'…'
   const take=await slicePanel(i,cols,rows)
   const shot=copy.structure[index]
   shot.takes.push(take);shot.selected=take.id
  }
  const cut=await createCut(copy,name)
  $('slicer').close()
  await loadSong(copy.song,cut.version,0)
  if(edit.version===cut.version)notify('Created '+n+' shots in '+name)
 }catch(err){status.textContent=err.message}
 finally{
  controls.forEach(el=>el.disabled=false)
  processing=false
 }
}
async function startStudio(){
 const view=new URLSearchParams(location.search).get('view')
 if(location.pathname==='/'||location.pathname==='/index.html'){
  document.querySelector('header').hidden=document.querySelector('main').hidden=true
  $('home').hidden=false
  document.title='Projects · Studio'
  await showProjects()
  window.addEventListener('focus',()=>showProjects().catch(e=>notify(e.message)))
  return
 }
 displayView(view)
 await init()
}
startStudio().catch(e=>notify(e.message))
