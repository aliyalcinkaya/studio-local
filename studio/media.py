from workspace import root, local_file
"""Immutable local sources. The browser gets small previews, exports use full resolution."""
import json
import math
import re
import subprocess as sp
import tempfile
import uuid
from pathlib import Path


AUDIO = {'.wav','.mp3','.m4a','.flac','.aiff','.aif','.ogg'}
STILLS = {'.png', '.jpg', '.jpeg', '.webp', '.bmp', '.tiff', '.tif', '.heic', '.avif'}
VIDEOS = {'.mov', '.mp4', '.m4v', '.webm', '.mkv'}
MAX_BYTES = 2 * 1024**3
INPUT = ['-protocol_whitelist','file','-format_whitelist',
         'mov,matroska,webm,png_pipe,jpeg_pipe,webp_pipe,bmp_pipe,tiff_pipe,heif,image2']

def run(cmd):
    result = sp.run(cmd, cwd=root(), capture_output=True, text=True,timeout=3600)
    report = result.stdout + result.stderr
    if result.returncode or any(x in report.lower().replace('failed 0','') for x in ('error', 'exception', 'failed')):
        raise RuntimeError(report[-1200:] or f'Exit {result.returncode}')

def receive(stream,size,src):
    with src.open('wb') as f:
        while size:
            block = stream.read(min(size,1024**2))
            if not block: raise ValueError('Import interrupted.')
            f.write(block)
            size -= len(block)

def ingest_song(stream,size,name):
    if (Path(name).name!=name or chr(92) in name or name.startswith('.') or not name.isprintable()
        or Path(name).suffix.lower() not in AUDIO or not 0<size<=MAX_BYTES):
        raise ValueError('Choose an audio file up to 2 GB.')
    folder = root()/'Songs'
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        src = Path(tmp)/name
        receive(stream,size,src)
        try:
            probe = json.loads(sp.check_output(['ffprobe','-v','error','-protocol_whitelist','file',
                '-format_whitelist','mov,wav,mp3,flac,aiff,ogg','-select_streams','a:0',
                '-show_entries','stream=index:format=duration','-of','json',src],timeout=20,
                stderr=sp.DEVNULL))
            length = float(probe['format']['duration']) if probe.get('streams') else 0
        except (sp.SubprocessError,KeyError,ValueError):
            raise ValueError('Could not read this recording. Try MP3 or WAV.') from None
        if not math.isfinite(length) or not 1<=length<=3600:
            raise ValueError('Choose a recording between one second and one hour long.')
        # Atomic, exclusive publication. A duplicate name must never replace another take.
        dest = folder/name
        while True:
            try:
                dest.hardlink_to(src)
                return dest.name
            except FileExistsError:
                dest = folder/(src.stem+'-'+uuid.uuid4().hex[:8]+src.suffix)

def ingest(stream, size, name):
    if not name.isprintable() or '/' in name or chr(92) in name: raise ValueError('Invalid file name.')
    name = Path(name).name
    ext = Path(name).suffix.lower()
    if ext not in STILLS | VIDEOS or not 0 < size <= MAX_BYTES or len(name)>255:
        raise ValueError('Choose a supported still or video up to 2 GB.')
    uid = uuid.uuid4().hex
    with tempfile.TemporaryDirectory(dir=root()/'Media') as tmp:
        directory = Path(tmp)
        src = directory/('source'+ext)
        receive(stream,size,src)
        probe = json.loads(sp.check_output(['ffprobe','-v','error',*INPUT,'-select_streams','v:0',
             '-show_entries','stream=width,height,duration:format=duration','-of','json',src],timeout=30))
        if not probe.get('streams'): raise ValueError('No picture found in this file.')
        video = probe['streams'][0]
        if video['width']*video['height']>50000000:
            raise ValueError('Choose media under 50 megapixels.')
        meta = dict(id=uid,name=name,ext=ext,duration=0)
        cmd = ['ffmpeg','-v','error','-nostdin',*INPUT,'-i',src,'-map','0:v:0','-an','-map_metadata','-1']
        if ext in VIDEOS:
            duration = float(video.get('duration') or probe['format'].get('duration',0))
            if not math.isfinite(duration) or not 0<duration<=3600: raise ValueError('Use a clip of up to one hour.')
            meta['duration'] = duration
            run(cmd+['-vf',"scale=w='min(iw,1280)':h='min(ih,720)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,format=yuv420p",
                     '-c:v','libx264','-threads','4','-preset','veryfast','-g','12','-movflags','+faststart',directory/'preview.mp4'])
        else:
            run(cmd+['-frames:v','1',directory/'still.png'])
        run(cmd+['-vf','scale=384:216:force_original_aspect_ratio=decrease','-frames:v','1',directory/'thumb.jpg'])
        (directory/'info.json').write_text(json.dumps(meta))
        directory.rename(root()/'Media'/uid)
    return dict(id=uid,name=name,duration=meta['duration'],start=0,end=meta['duration'],rate=0)

def source(uid):
    if not re.fullmatch('[0-9a-f]{32}',uid):
        raise ValueError('Invalid media ID.')
    folder = root()/'Media'/uid
    if not local_file(folder/'info.json'):
        raise ValueError('Missing take. Restore the Media folder.')
    meta=json.loads((folder/'info.json').read_text())
    if meta['id']!=uid or meta['ext'] not in STILLS | VIDEOS or not local_file(folder/('source'+meta['ext'])):
        raise ValueError('Missing or invalid source media.')
    return meta

def validate_take(take):
    meta = source(take['id'])
    duration = meta['duration']
    start,end,rate = (take[k] for k in ('start','end','rate'))
    if (not all(type(n) in (float,int) and math.isfinite(n) for n in (start,end,rate))
        or not (rate==0 or .05<=rate<=16)
        or (duration and not 0<=start<end<=duration)
        or (not duration and (start or end or rate))):
        raise ValueError('Check source in, out and playback speed.')
    return dict(id=take['id'],name=meta['name'],duration=duration,start=start,end=end,rate=rate)
