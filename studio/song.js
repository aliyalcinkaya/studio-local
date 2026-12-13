// A cut keeps its original URL and frame count. Only the source on the Song bar changes.
const songBar=$('audio'),songName=$('songName'),songDialog=$('songDialog')
let songSource,playRequest=0
function setSongSource(source){
 songSource=source
 songBar.classList.remove('selected')
 const name=source.name
 songName.textContent=name||'+ Add new'
 songName.classList.toggle('add',!name)
 songName.title=name?name+' · Song tools':'Add a song'
 songName.setAttribute('aria-haspopup',name?'menu':'dialog')
 sound.removeAttribute('src')
 if(name)sound.src='Songs/'+trackID(name)
 sound.load()
 showTempo(source)
 drawSong()
}
function drawSong(){
 if(!songSource)return
 const canvas=songBar.querySelector('canvas')
 const {frames,peaks}=songSource
 canvas.style.width=100*Math.min(1,frames/edit.frames)+'%'
 const visible=frames>edit.frames?peaks.slice(0,Math.ceil(peaks.length*edit.frames/frames)):peaks
 drawPeaks(canvas,visible,'#a6c9bc')
 drawBeats()
}
// Follow the audio clock during the song, then keep running the picture through silence.
function playbackPosition(){
 const now=performance.now()
 if(edit.soundtrack&&!sound.paused&&!sound.ended){
  anchor=now-sound.currentTime*1000
  return sound.currentTime
 }
 return (now-anchor)/1000
}
function seekSong(){
 const request=++playRequest
 if(!edit.soundtrack)return
 if(frame>=songSource.frames){sound.pause();return}
 sound.currentTime=frame/24
 if(running&&sound.paused)sound.play().catch(()=>{
  if(request!==playRequest||!running)return
  stop();notify('Audio could not play. Try MP3 or WAV.')
 })
}
function selectSong(){
 if(!edit.soundtrack)return
 songBar.focus({preventScroll:true})
 songBar.classList.add('selected')
}
songBar.addEventListener('pointerdown',e=>{
 if(e.button===0&&!e.target.closest('button'))selectSong()
})
songBar.addEventListener('focusout',e=>{
 if(!songBar.contains(e.relatedTarget))songBar.classList.remove('selected')
})
songBar.onkeydown=e=>{
 if(e.target!==songBar)return
 if((e.metaKey||e.ctrlKey)&&e.code==='KeyA'){e.preventDefault();selectSong()}
 if(e.key==='Escape')songBar.classList.remove('selected')
 if(e.key==='Enter'){e.preventDefault();songName.click()}
 if(['Backspace','Delete'].includes(e.key)&&songBar.classList.contains('selected')){
  e.preventDefault();changeSong({name:'',frames:0,peaks:[]})
 }
}
function changeSong(source){
 if(edit.soundtrack===source.name)return
 stop();remember()
 edit.soundtrack=source.name
 $('startMusic').hidden=!!source.name
 edit.tempoChanges=[]
 setSongSource(source)
 save()
}
async function chooseSong(name,file){
 stop()
 songDialog.close()
 $('importing').textContent=(name||file.name)+' · Reading audio…'
 $('busy').showModal()
 try{
  const source=await (file?uploadTake(file,'import-song'):api('song-track',{name}))
  if(!library.songs.includes(source.name))library.songs.push(source.name)
  library.tracks[source.name]=source.track
  if(isNewTimeline())await loadSong(source.name,'original')
  else changeSong(source)
 }catch(err){notify(err.message)}
 finally{$('busy').close()}
}
function importSong(files){
 if(files.length!==1)return notify('Drop one song at a time.')
 chooseSong(null,files[0])
}
function pickSong(){
 stop();picking=true;$('songFile').click()
}
$('songFile').oncancel=()=>{picking=false}
$('songFile').onchange=e=>{
 picking=false
 if(e.target.files.length)importSong(e.target.files)
 e.target.value=''
}
$('addSongFile').onclick=pickSong
function isNewTimeline(){
 return !edit.song&&!edit.soundtrack&&edit.version==='original'&&!library.revisions[editId]&&!undo.length&&!pending&&!unsaved&&items.length===1&&!items[0].takes.length
}
function openSongs(){
 stop()
 $('songHeading').textContent=edit.soundtrack?'Replace song':'Add new song'
 $('songHint').textContent=isNewTimeline()?'The first song sets the timeline length.':'Choose a file or use a song below. This cut stays '+time(edit.frames)+'. Short songs leave silence and long songs stop at the end.'
 $('songList').replaceChildren(...library.songs.map(name=>{
  const b=document.createElement('button')
  b.textContent=name
  b.className='choice'
  if(name===edit.soundtrack){b.setAttribute('aria-current','true');b.disabled=true}
  b.onclick=()=>chooseSong(name)
  return b
 }))
 songDialog.showModal()
}

// Sum changes in bass and treble energy in 10 ms windows of 8 kHz mono audio.
function beatAttacks(pcm){
 const n=Math.floor(pcm.length/80)
 const strength=new Float32Array(n)
 for(const high of [false,true]){
  const energy=new Float32Array(n)
  let peak=0
  for(let i=0;i<n;i++){
   let level=0,low=0
   for(let j=0;j<80;j++){
    const k=i*80+j
    if(high)level+=Math.abs(pcm[k]-pcm[Math.max(k-1,0)])
    else{
     low+=pcm[k]
     if(j%16===15){level+=Math.abs(low);low=0}
    }
   }
   energy[i]=level
   peak=Math.max(peak,level)
  }
  const floor=Math.max(.001,peak*.025)
  for(let i=1;i<n;i++){
   const prev=Math.max(energy[i-1],energy[i-2]||0,energy[i-3]||0)
   if(energy[i]>prev)strength[i]+=Math.log((energy[i]+floor)/(prev+floor))
  }
 }
 return strength
}
function beatPeriod(strength,reference=50){
 const n=strength.length
 if(n<300)return null
 const average=strength.reduce((sum,v)=>sum+v,0)/n
 if(average<.001)return null
 const x=strength.map(v=>Math.min(8,v/average)-1)
 const mean=x.reduce((sum,v)=>sum+v,0)/n
 for(let i=0;i<n;i++)x[i]-=mean
 // Compare repeating attacks at each candidate period and its first four multiples.
 const r=new Float64Array(390)
 for(let lag=0;lag<Math.min(n/2,r.length);lag++){
  let sum=0
  for(let i=lag;i<n;i++)sum+=x[i]*x[i-lag]
  r[lag]=sum/(n-lag)
 }
 if(!r[0])return null
 const score=period=>{
  let total=0
  for(let k=1;k<=4;k++){
   const t=Math.round(period*k)
   total+=(r[t]+.6*(r[t-1]+r[t+1])+.25*(r[t-2]+r[t+2]))/Math.sqrt(k)
  }
  return total/(2.7*r[0])*Math.exp(-.42*Math.log(period/50)**2)
 }
 let period=0,best=.075
 for(let d=33;d<=96;d+=.25){
  const value=score(d)*Math.exp(-1.6*Math.log(d/reference)**2)
  if(value>best){best=value;period=d}
 }
 if(!period)return null
 // If the half-period has an equally strong pulse, avoid skipping alternate clicks.
 if(period>=66&&r[Math.round(period/2)]>.45*r[0]&&score(period/2)>.86*best)period/=2
 // Refine the spacing between 10 ms samples using the nearby correlation peaks.
 let sum=0,weight=0
 for(let k=1;k<=4;k++){
  const center=Math.round(period*k)
  for(let t=center-1;t<=center+1;t++){
   const value=Math.max(0,r[t])
   sum+=value*k*t
   weight+=value*k*k
  }
 }
 return weight?sum/weight:period
}
function beatGrid(strength){
 const reference=beatPeriod(strength)
 const n=strength.length
 // Estimate local pulse every two seconds. Ignore isolated jumps in sparse passages.
 const periods=[]
 for(let i=0;i<n;i+=200){
  const start=Math.max(0,Math.min(i-400,n-800))
  periods.push(beatPeriod(strength.subarray(start,start+800),reference||50))
 }
 // A long accelerando may have no clear pulse across the entire recording.
 const heard=periods.filter(Boolean)
 if(!reference&&(!heard.length||heard.length<periods.length/3))return null
 for(let i=0;i<periods.length;i++)periods[i]||=periods[i-1]||heard[0]||reference
 const local=periods.map((p,i)=>[periods[i-1]??p,p,periods[i+1]??p].sort((a,b)=>a-b)[1])
 const average=strength.reduce((sum,v)=>sum+v,0)/n
 const x=strength.map(v=>Math.min(8,v/average)-1)
 // At an abrupt change, look for the beat shared by the old and new pulse.
 const changes=[]
 local.forEach((period,i)=>{
  const bpm=Math.round(6000/period)
  if(bpm===changes.at(-1)?.bpm)return
  const before=local[i-1],center=i*200
  let at=center,best=0
  if(i>0&&Math.abs(period-before)>before*.08){
   const peak=t=>Math.max(0,x[t-1]||0,x[t]||0,x[t+1]||0)
   const start=Math.max(changes.at(-1).at+1,center-300)
   for(let j=start;j<Math.min(n,center+200);j++){
    const score=x[j]*peak(j-Math.round(before))*peak(j+Math.round(period))/(1+Math.abs(j-center)/400)
    if(score>best){best=score;at=j}
   }
  }
  changes.push({at,frame:Math.round(at*24/100),period,bpm})
 })
 const cumulative=new Float64Array(n),previous=new Int32Array(n)
 let last=0,region=0
 for(let i=0;i<n;i++){
  if(i>changes[region+1]?.at)region++
  const period=changes[region].period
  let link=0
  previous[i]=-1
  for(let d=Math.round(period*.88);d<=Math.min(i,Math.round(period*1.12));d++){
   const value=cumulative[i-d]-540*((d-period)/period)**2
   if(value>link){link=value;previous[i]=i-d}
  }
  cumulative[i]=link+.1+Math.max(0,x[i],.6*(x[i-1]||0),.6*(x[i+1]||0))
  if(cumulative[i]>cumulative[last])last=i
 }
 const times=[]
 for(let i=last;i>=0;i=previous[i])times.push(i/100)
 if(times.length<5)return null
 times.reverse()
 return {changes,times}
}

const beatCache=new Map()
async function analyseSong(url){
 const response=await fetch(url)
 if(!response.ok)throw Error('Could not load the song.')
 const context=new OfflineAudioContext(1,1,8000)
 const audio=await context.decodeAudioData(await response.arrayBuffer())
 const mono=audio.getChannelData(0)
 if(audio.numberOfChannels>1){
  const right=audio.getChannelData(1)
  for(let i=0;i<mono.length;i++)mono[i]=(mono[i]+right[i])/2
 }
 return beatGrid(beatAttacks(mono))
}
const tempo=$('tempo'),tempoInput=$('tempoInput'),tempoDialog=$('tempoDialog')
async function showTempo(source){
 tempo.hidden=!source.name
 edit.tempoChanges??=[]
 updateTempo()
 if(!source.name)return
 const url=sound.src
 if(!beatCache.has(url)){
  if(beatCache.size>=4)beatCache.delete(beatCache.keys().next().value)
  beatCache.set(url,analyseSong(url))
 }
 try{
  source.grid=await beatCache.get(url)
 }catch{
  beatCache.delete(url)
  source.grid=null
 }
 if(source===songSource){updateTempo();drawBeats()}
}
function tempoAtPlayhead(){
 const manual=edit.tempoChanges.findLast(c=>c.frame<=frame)?.bpm
 const detected=songSource.grid?.changes.findLast(c=>c.frame<=frame)?.bpm
 return {manual,detected}
}
function updateTempo(){
 if(!songSource?.name)return
 const {manual,detected}=tempoAtPlayhead()
 const outside=frame>=Math.min(songSource.frames,edit.frames)
 const text=outside?'— BPM':manual?manual+' BPM':detected?'≈ '+detected+' BPM':
  songSource.grid===undefined?'Finding BPM…':'Set BPM'
 if(tempo.textContent!==text){
  tempo.textContent=text
  tempo.classList.toggle('manual',!!manual&&!outside)
  tempo.disabled=outside
 }
}
tempo.onclick=()=>{
 if(blocked())return
 stop()
 const {manual,detected}=tempoAtPlayhead()
 const next=edit.tempoChanges.find(c=>c.frame>frame)
 const endFrame=Math.min(songSource.frames,edit.frames,next?.frame??Infinity)
 $('tempoRange').textContent='From '+time(frame)+' to '+time(endFrame)+'. Only beat markers change. Music and shots keep their timing.'
 tempoInput.value=manual??detected??''
 $('autoTempo').textContent=detected?'Auto (≈ '+detected+' BPM)':'Auto'
 tempoDialog.showModal()
 tempoInput.select()
}
function setTempo(bpm){
 tempoDialog.close()
 const changes=edit.tempoChanges
 if(bpm===null&&!tempoAtPlayhead().manual)return
 if(changes.some(c=>c.frame===frame&&c.bpm===bpm))return
 remember()
 // Each correction starts on a beat. Null returns to the original detected grid.
 const updated=changes.filter(c=>c.frame!==frame)
 if(bpm!==null||updated.findLast(c=>c.frame<frame)?.bpm){
  updated.push({frame,bpm})
  updated.sort((a,b)=>a.frame-b.frame)
 }
 edit.tempoChanges=updated.filter((c,i)=>c.bpm!==null||updated[i-1]?.bpm)
 updateTempo()
 drawBeats()
 save()
}
$('tempoForm').onsubmit=e=>{e.preventDefault();setTempo(tempoInput.valueAsNumber)}
$('autoTempo').onclick=()=>setTempo(null)

function drawBeats(){
 const lane=$('beats'),changes=edit.tempoChanges,times=songSource.grid?.times||[]
 lane.hidden=$('beatIcon').hidden=!times.length&&!changes.length
 if(lane.hidden)return
 lane.title=$('beatIcon').title=changes.length?'Beat markers · Lime ticks are manual':'Estimated beats'
 lane.setAttribute('aria-label',lane.title)
 const canvas=lane.querySelector('canvas')
 const w=canvas.width=Math.min(24000,2*lane.clientWidth),h=canvas.height=lane.clientHeight*2
 const ctx=canvas.getContext('2d')
 const endFrame=Math.min(edit.frames,songSource.frames)
 const tick=f=>ctx.fillRect(Math.round(f/edit.frames*w),0,2,h)
 let beat=0
 for(let i=-1;i<changes.length;i++){
  const start=changes[i]?.frame??0,bpm=changes[i]?.bpm
  const end=Math.min(changes[i+1]?.frame??endFrame,endFrame)
  if(bpm){
   ctx.fillStyle='#cff987'
   const interval=60*24/bpm
   for(let n=0;start+n*interval<end;n++)tick(start+n*interval)
  }else{
   ctx.fillStyle='#94c9bd'
   while(beat<times.length&&times[beat]*24<end){
    const f=times[beat++]*24
    if(f>=start)tick(f)
   }
  }
 }
}
