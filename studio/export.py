from workspace import APP, BLENDER, root, local_file
import json
import math
import subprocess as sp
import tempfile
import wave
from datetime import datetime
from pathlib import Path

from media import INPUT, run, source

STORY = json.loads((APP / 'story.json').read_text())
FPS = 24

def seconds(file):
    return float(sp.check_output(['ffprobe','-v','error','-protocol_whitelist','file','-format_whitelist','mov,wav,mp3,flac,aiff,ogg,matroska,webm','-show_entries','format=duration',
                                  '-of','csv=p=0',file], text=True, timeout=15).strip())

def setup(song):
    duration = seconds(root()/'Songs'/song) if song else 120
    guide = STORY.get('guides', {}).get(song)
    if guide and guide['frames'] == math.ceil(duration * FPS):
        return guide['frames'], guide
    frames = round(duration * FPS)
    if frames>3600*FPS: raise ValueError('Choose a recording up to one hour long.')
    if frames < 24:
        raise ValueError('Use a recording at least one second long.')
    return frames, {}


def sequence(song, frames, version='original'):
    guide = STORY.get('guides', {}).get(song, {})
    if guide.get('frames') != frames:
        guide = {}
    items = []
    for i, (when, title, note) in enumerate(STORY['shots']):
        start = round(guide['seconds'][i]*FPS) if guide else round(when*frames/120)
        items.append(dict(start=start, key=f'{i+1:02}', title=title, note=note, reverse=i==9))
    if version == 'pov' and guide.get('inserts'):
        for when, key, title, note in guide['inserts']:
            items.append(dict(start=round(when*FPS),key=key,title=title,note=note,reverse=False))
    elif version != 'original':
        raise ValueError('This recording has no matching POV cut.')
    items.sort(key=lambda x: x['start'])
    for i in range(1,len(items)):
        items[i]['start'] = max(items[i]['start'],items[i-1]['start']+1)
    return items


def default_cut(song='', version='original', info=None):
    frames, guide = info or setup(song)
    items = sequence(song,frames,version)
    return dict(song=song, style=guide.get('style','natural'), frames=frames, version=version,
                cuts=[s['start'] for s in items], notes=[s['note'] for s in items])


def motion(style, key):
    file = root() / 'Motion' / style / f'{key}.mp4'
    return file if local_file(file) else None


# One set of exact, even frame dimensions for the editor, MP4 and Blender.
SIZES = {
    '16:9': {'720':(1280,720), '1080':(1920,1080), '2160':(3840,2160)},
    '9:16': {'720':(720,1280), '1080':(1080,1920), '2160':(2160,3840)},
    '1:1': {'720':(720,720), '1080':(1080,1080), '2160':(2160,2160)},
    '4:5': {'720':(720,900), '1080':(1080,1350), '2160':(2160,2700)},
    '4:3': {'720':(960,720), '1080':(1440,1080), '2160':(2880,2160)},
    '3:4': {'720':(720,960), '1080':(1080,1440), '2160':(2160,2880)},
    '21:9': {'720':(1680,720), '1080':(2520,1080), '2160':(5040,2160)},
}

def structure(items):
    return [dict(key=item['key'],title=item['title'],takes=[],selected='auto') for item in items]

def picture(item, style):
    if item['selected']=='gap':
        return None, False, None, None
    key = item['key']
    image = (f"Media/{item['takes'][0]['id']}/still.png" if key=='panel' else f'Art/{style}/{key}.png')
    if not local_file(root()/image): image=None
    reverse = key=='10'
    choice = item['selected']
    if choice in ('auto','art'):
        return image, reverse, motion(style,key) if choice=='auto' else None, None
    take = next(t for t in item['takes'] if t['id']==choice)
    folder = 'Media/'+choice+'/'
    if not take['duration']:
        if not local_file(root()/folder/'still.png'): raise ValueError('Missing still.')
        return folder+'still.png', False, None, None
    return image or folder+'thumb.jpg', reverse, root()/folder/('source'+source(choice)['ext']), take

def clip_timing(clip,take,length):
    start = take['start'] if take else 0
    span = take['end']-start if take else seconds(clip)
    rate = (take and take['rate']) or span/(length/FPS)
    return start,span,rate

AUDIO_RATE = 48000
SAMPLES_PER_FRAME = AUDIO_RATE // FPS

def video_sound(path,clip,take,length):
    """Render only the source sound inside the picture trim. Held frames are silent."""
    if clip.is_symlink() or not clip.resolve().is_relative_to(root()):
        raise ValueError('Invalid video source.')
    audio = sp.check_output(['ffprobe','-v','error',*INPUT,'-select_streams','a:0',
        '-show_entries','stream=index','-of','csv=p=0',clip],timeout=30)
    if not audio.strip(): return False
    start,span,rate = clip_timing(clip,take,length)
    samples = min(length*SAMPLES_PER_FRAME,round(span/rate*AUDIO_RATE))
    if samples<1: return False
    filters = [f'aresample={AUDIO_RATE}:async=1:first_pts=0',
               f'atrim=start={start:.9f}:end={start+span:.9f}','asetpts=PTS-STARTPTS']
    # Keep pitch stable and each tempo stage in its high-quality range.
    while rate>2:
        filters.append('atempo=2')
        rate /= 2
    while rate<.5:
        filters.append('atempo=0.5')
        rate *= 2
    if abs(rate-1)>1e-8: filters.append(f'atempo={rate:.12f}')
    filters.append(f'atrim=end_sample={samples}')
    run(['ffmpeg','-v','error','-nostdin',*INPUT,'-i',clip,'-map','0:a:0','-vn',
         '-af',','.join(filters),'-ac','2','-ar',str(AUDIO_RATE),'-c:a','pcm_s16le',path])
    with wave.open(str(path),'rb') as wav:
        while True:
            block = wav.readframes(AUDIO_RATE)
            if not block: return False
            if block.count(0)!=len(block): return True

def video_stem(folder,shots,frames):
    # Place each clip at an absolute frame so short audio never shifts a later shot.
    path = folder/'video-audio.wav'
    with wave.open(str(path),'wb') as out:
        out.setparams((2,2,AUDIO_RATE,0,'NONE',''))
        def pad_to(frame):
            gap = frame*SAMPLES_PER_FRAME-out.tell()
            while gap>0:
                count = min(gap,AUDIO_RATE)
                out.writeframesraw(bytes(4*count))
                gap -= count
        for shot in shots:
            if not shot['audio']: continue
            pad_to(shot['start'])
            with wave.open(str(folder/shot['audio']),'rb') as clip:
                while block:=clip.readframes(AUDIO_RATE):
                    out.writeframesraw(block)
        pad_to(frames)
    return path

def segment(path, length, size, image, reverse, clip, take, framing='fit'):
    w,h = size
    seconds_out = length/FPS
    cmd = ['ffmpeg','-v','error','-nostdin','-filter_threads','2']
    filters = []
    if image is None and not clip:
        cmd += ['-f','lavfi','-i',f'color=black:s={w}x{h}:r={FPS}']
    elif clip:
        start,span,rate = clip_timing(clip,take,length)
        # Keep the frame covering a trim point between frame timestamps, even at EOF.
        seek = max(0,start-1)
        offset = start-seek
        cmd += [*INPUT,'-ss',str(seek),'-i',clip]
        filters += [f'trim=end={offset+span:.9f}','settb=AVTB',
                    f'setpts=(PTS-{offset:.9f}/TB)/{rate:.12f}',
                    f'tpad=stop_mode=clone:stop_duration={seconds_out+1+offset/rate}',
                    f'fps={FPS}:start_time=0:round=up']
    else:
        cmd += [*INPUT,'-i',image]
        if reverse: filters.append('hflip')
        filters += [f'tpad=stop_mode=clone:stop_duration={seconds_out+1}',f'fps={FPS}']
    scale = 'increase' if framing=='fill' else 'decrease'
    frame = f'crop={w}:{h}' if framing=='fill' else f'pad={w}:{h}:(ow-iw)/2:(oh-ih)/2'
    filters += [f'scale={w}:{h}:flags=lanczos:force_original_aspect_ratio={scale}:force_divisible_by=2',
                frame,'setsar=1','format=yuv420p']
    run(cmd+['-map','0:v:0','-map_metadata','-1','-an','-vf',','.join(filters),'-frames:v',str(length),
             '-c:v','libx264','-bf','0','-threads','4','-preset','veryfast','-crf','16',path])
    count = sp.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries',
                             'stream=nb_frames','-of','csv=p=0',path],text=True).strip()
    if count!=str(length): raise ValueError('Could not decode the entire shot. Check the clip trim.')

def srt_time(frame):
    total,ms=divmod(round(frame*1000/FPS),1000)
    minutes,seconds=divmod(total,60)
    hours,minutes=divmod(minutes,60)
    return f'{hours:02}:{minutes:02}:{seconds:02},{ms:03}'

def subtitle_file(folder, subtitles):
    if not subtitles: return None
    file = folder/'Studio.srt'
    lines = []
    for number,sub in enumerate(subtitles,1):
        lines.append(f"{number}\n{srt_time(sub['start'])} --> {srt_time(sub['end'])}\n{sub['text']}\n")
    file.write_text('\n'.join(lines),encoding='utf-8')
    return file

def export(edit, kind, resolution='720'):
    size = SIZES[edit.get('aspectRatio','16:9')][resolution]
    style = edit['style']
    name = STORY['styles'][style][0]
    stamp = datetime.now().strftime('%Y-%m-%d %H.%M.%S')
    folder = Path(tempfile.mkdtemp(prefix=f'{name} {stamp} ', dir=root()/'Exports'))
    items = edit.get('structure') or structure(sequence(edit['song'], edit['frames'], edit.get('version','original')))
    song = edit.get('soundtrack',edit['song'])
    muted = edit.get('videoAudioMuted',True)
    shots = []
    ends = edit['cuts'][1:] + [edit['frames']]
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        segments = []
        for i, start in enumerate(edit['cuts']):
            length = ends[i] - start
            item = items[i]
            image, reverse, clip, take = picture(item,style)
            filename = f'{i+1:03}.mp4'
            if image and not local_file(root()/image): raise ValueError('Missing artwork.')
            if clip or kind=='mp4':
                path = (folder if clip else Path(tmp))/filename
                segment(path,length,size,image,reverse,clip,take,edit.get('framing','fit'))
                segments.append(f"file '{path.relative_to(folder)}'\nduration {length/FPS:.9f}\n")
            audio = None
            if clip and (kind=='blend' or not muted):
                wav = (folder if kind=='blend' else Path(tmp))/f'{i+1:03}.wav'
                if video_sound(wav,clip,take,length):
                    audio = wav.name
            shots.append(dict(start=start,length=length,key=item['key'],title=item['title'],note=edit['notes'][i],
                              image=image,reverse=reverse,audio=audio,movie=filename if clip else None))
        stem = None
        if kind=='mp4' and any(s['audio'] for s in shots):
            stem = video_stem(Path(tmp),shots,edit['frames'])
            for shot in shots: shot.pop('audio')
        (folder/'cut.json').write_text(json.dumps(dict(edit,shots=shots,size=size), indent=2, ensure_ascii=False))
        captions = subtitle_file(folder,edit.get('subtitles',[]))
        if kind == 'blend':
            run([BLENDER,'-b','--factory-startup','--app-template','Video_Editing','--python-exit-code','1',
                 '--python', APP/'blender_edit.py','--',folder])
            out = folder/'Studio.blend'
        elif kind == 'mp4':
            out = folder/'Studio.mp4'
            playlist = folder/'segments.txt'
            playlist.write_text(''.join(segments))
            cmd=['ffmpeg','-v','error','-f','concat','-i',playlist]
            if song: cmd+=['-protocol_whitelist','file','-format_whitelist','mov,wav,mp3,flac,aiff,ogg','-i',root()/'Songs'/song]
            if stem: cmd+=['-i',stem]
            if captions: cmd+=['-f','srt','-i',captions]
            cmd+=['-map','0:v:0']
            count = int(bool(song))+int(bool(stem))
            if count:
                duration = f"apad,atrim=duration={edit['frames']/FPS}"
                if count==2:
                    cmd+=['-filter_complex',f'[1:a]{duration}[music];[music][2:a]amix=inputs=2:duration=first:normalize=0[mix]','-map','[mix]']
                else:
                    cmd+=['-map','1:a:0','-af',duration]
                cmd+=['-c:a','aac','-b:a','256k']
            if captions:
                stream = 1+count
                cmd+=['-map',f'{stream}:s:0','-c:s','mov_text','-disposition:s:0','default',
                      '-metadata:s:s:0','handler_name=Subtitles']
            run(cmd+['-map_metadata','-1','-map_chapters','-1','-c:v','copy','-movflags','+faststart',out])
            playlist.unlink()
        else:
            raise ValueError('Unknown file type')
    if not out.is_file(): raise RuntimeError('Output file missing')
    return out
