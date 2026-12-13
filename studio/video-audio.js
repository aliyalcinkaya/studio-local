// Clip audio and its waveform come from the same trimmed, retimed sound as the export.
const videoLane=$('videoAudio'), muteVideo=$('muteVideo')
let clipTracks=[],audioClock,decoder,renderTimer,playingClips=[],clockOffset
function stopVideoAudio(){
 for(const node of playingClips){node.stop();node.disconnect()}
 playingClips=[]
 clockOffset=undefined
}
function enableVideoAudio(){
 if(edit.videoAudioMuted||videoLane.hidden)return
 audioClock??=new AudioContext()
 if(audioClock.state==='suspended')audioClock.resume().catch(()=>notify('Could not play video audio.'))
}
function syncVideoAudio(force=false){
 if(!running||edit.videoAudioMuted||!audioClock||audioClock.state!=='running')return
 const position=playbackPosition()
 const offset=audioClock.currentTime-position
 if(!force&&clockOffset!==undefined&&Math.abs(offset-clockOffset)<.075)return
 stopVideoAudio()
 clockOffset=offset
 for(const {buffer,start,index} of clipTracks){
  if(!buffer||looping&&index!==active)continue
  const when=start/24-position
  if(-when>=buffer.duration)continue
  const node=audioClock.createBufferSource()
  node.buffer=buffer
  node.connect(audioClock.destination)
  node.start(Math.max(audioClock.currentTime,offset+start/24),Math.max(0,-when))
  playingClips.push(node)
 }
}
function paintMute(){
 const muted=edit.videoAudioMuted
 muteVideo.setAttribute('aria-pressed',muted)
 muteVideo.title=muted?'Video audio muted · Click to unmute':'Video audio on · Click to mute'
 muteVideo.innerHTML=icon(muted?'muted':'speaker')
 videoLane.classList.toggle('muted',muted)
 videoLane.title=muteVideo.title
}
muteVideo.onclick=()=>{
 remember()
 edit.videoAudioMuted=!edit.videoAudioMuted
 paintMute()
 if(edit.videoAudioMuted)stopVideoAudio()
 else{enableVideoAudio();syncVideoAudio(true)}
 save()
}
function positionClipAudio(entry){
 const {canvas,start,buffer,index}=entry
 canvas.style.left=100*start/edit.frames+'%'
 canvas.style.width=100*Math.min(buffer.duration*24,end(index)-start)/edit.frames+'%'
 canvas.title='Video audio · '+pad(index+1)+' '+items[index].title
}
function drawClipAudio(){
 for(const clip of clipTracks)if(clip.buffer){
  positionClipAudio(clip)
  drawPeaks(clip.canvas,clip.peaks,'#8bd4ff')
 }
}
async function fetchClipAudio(entry){
 const {request,controller}=entry
 try{
  const res=await fetch('video-audio',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify(request),signal:controller.signal})
  if(res.status===204)return
  if(!res.ok)throw Error('Audio unavailable')
  decoder??=new OfflineAudioContext(2,1,48000)
  const buffer=await decoder.decodeAudioData(await res.arrayBuffer())
  if(controller.signal.aborted)return
  const peaks=new Float32Array(Math.ceil(buffer.length/120))
  for(let ch=0;ch<buffer.numberOfChannels;ch++){
   const samples=buffer.getChannelData(ch)
   for(let i=0;i<samples.length;i++){
    const k=Math.floor(i/120)
    peaks[k]=Math.max(peaks[k],Math.abs(samples[i]))
   }
  }
  entry.buffer=buffer
  entry.peaks=peaks
  entry.canvas.hidden=false
  positionClipAudio(entry)
  drawPeaks(entry.canvas,peaks,'#8bd4ff')
  syncVideoAudio(true)
 }catch(err){
  if(!controller.signal.aborted){
   entry.failed=true
   notify('Could not load video audio for shot '+pad(entry.index+1)+'.')
  }
 }
}
function refreshClipAudio(){
 clearTimeout(renderTimer)
 if(drag?.index){
  renderTimer=setTimeout(refreshClipAudio,100)
  return
 }
 const prev=clipTracks
 clipTracks=[]
 items.forEach((item,index)=>{
  const video=visual(item).video
  if(!video)return
  const start=edit.cuts[index], length=end(index)-start
  const take=selectedTake(item)
  const request={song:edit.song,version:edit.version,style:edit.style,key:item.key,take,length}
  const id=JSON.stringify([video,request])
  const match=prev.findIndex(entry=>entry.id===id&&!entry.failed)
  let entry
  if(match>=0)entry=prev.splice(match,1)[0]
  else{
   const canvas=document.createElement('canvas')
   canvas.hidden=true
   entry={id,canvas,request,controller:new AbortController()}
   fetchClipAudio(entry)
  }
  entry.start=start
  entry.index=index
  clipTracks.push(entry)
 })
 for(const entry of prev)entry.controller.abort()
 videoLane.hidden=muteVideo.hidden=!clipTracks.length
 videoLane.replaceChildren(...clipTracks.map(entry=>entry.canvas))
 paintMute()
 drawClipAudio()
 stopVideoAudio()
 syncVideoAudio(true)
}
