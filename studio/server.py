from workspace import APP, BLENDER, root, local_file
import array
import sys
from workspace import PROJECTS, FOLDERS, CURRENT, project_folder
import uuid
import hashlib
import json
import mimetypes
import os
import re
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlsplit
from functools import lru_cache
from export import STORY, default_cut, export, motion, setup, sequence, structure
from media import ingest, validate_take, source, AUDIO, ingest_song
from export import SIZES, video_sound
from pathlib import Path

port = int(os.environ.get('STUDIO_PORT',4177))
local_origin = f'http://127.0.0.1:{port}'
host = urlsplit(local_origin).netloc
rendering = threading.Lock()
audio_slots = threading.BoundedSemaphore(2)
writing = threading.Lock()
imports = threading.BoundedSemaphore(2)

def create_project(name):
    if not isinstance(name,str) or not 0<len(name.strip())<=80 or not name.isprintable():
        raise ValueError('Enter a project name up to 80 characters.')
    uid=uuid.uuid4().hex
    with tempfile.TemporaryDirectory(dir=PROJECTS) as tmp:
        directory=Path(tmp)
        for folder in FOLDERS:
            (directory/folder).mkdir()
        (directory/'project.json').write_text(json.dumps({'name':name.strip()}))
        directory.rename(PROJECTS/uid)
    return uid

def all_projects():
    result=[]
    for folder in PROJECTS.iterdir():
        if not re.fullmatch('[0-9a-f]{32}',folder.name): continue
        try:
            token=CURRENT.set(project_folder(folder.name))
            try: result.append(project_summary())
            finally: CURRENT.reset(token)
        except (ValueError,KeyError,OSError,TypeError):
            print('A project could not be read. Check its files before editing.',file=sys.stderr)
    return sorted(result,key=lambda entry:entry['name'].casefold())

def show_folder(path):
    if os.environ.get('STUDIO_TEST'): return
    if sys.platform=='win32': os.startfile(path)
    else: subprocess.Popen(['open' if sys.platform=='darwin' else 'xdg-open',path])

def songs():
    return sorted([p.name for p in (root()/'Songs').iterdir()
                   if local_file(p) and not p.name.startswith('.')
                   and p.suffix.lower() in AUDIO])

def track_id(name):
    return hashlib.sha256(name.encode()).hexdigest()[:16] if name else 'silent'

def track_ids():
    return {name:track_id(name) for name in songs()}

def revision(raw):
    return hashlib.sha256(raw).hexdigest()[:24]

def read_edit(path):
    if path.is_symlink(): raise ValueError('Linked files cannot be opened.')
    return path.read_bytes() if path.is_file() else b''

def store_edit(file, edit, expected):
    with writing:
        if revision(read_edit(file)) != expected:
            return None
        raw = json.dumps(edit,ensure_ascii=False,indent=2).encode()
        with tempfile.NamedTemporaryFile('wb',dir=file.parent,delete=False) as tmp:
            tmp.write(raw)
        os.replace(tmp.name,file)
        return revision(raw)



def project_info():
    raw = read_edit(root()/'project.json')
    data = json.loads(raw) if raw else {}
    return dict(name=data.get('name','Untitled'), aspectRatio=data.get('aspectRatio','16:9'),
                framing=data.get('framing','fit'), revision=revision(raw))

def project_summary():
    recordings = songs()
    cuts = []
    for path in sorted((root()/'Edits').glob('*.json'),key=lambda p:p.stat().st_mtime_ns,reverse=True):
        if path.is_symlink(): continue
        data = json.loads(read_edit(path))
        if data['song'] and data['song'] not in recordings: continue
        version = data.get('version','original')
        title = data.get('name') or ('POV cut' if version=='pov' else 'Original cut')
        first = (data.get('structure') or [{}])[0]
        choice = first.get('selected','auto')
        if re.fullmatch('[a-f0-9]{32}',choice):
            cover = f'Media/{choice}/thumb.jpg'
        else:
            cover = ''
        cuts.append(dict(song=data['song'],version=version,name=title,cover=cover,shots=len(data['cuts'])))
    return dict(id=root().name,tracks=track_ids(),name=project_info()['name'],songs=recordings,cuts=cuts)

@lru_cache(maxsize=512)
def edit_index(file,stamp,size):
    raw=read_edit(file)
    data=json.loads(raw)
    return revision(raw),{key:data.get(key) for key in ('song','version','name','style')}

def library():
    files, variants = {}, []
    for p in sorted((root()/'Edits').glob('*.json')):
        if p.is_symlink(): continue
        if p.is_symlink(): continue
        files[p.stem],cut = edit_index(p,p.stat().st_mtime_ns,p.stat().st_size)
        if re.fullmatch(r'(?:Silent|[0-9a-f]{16})-cut-[0-9a-f]{32}',p.stem):
            variants.append({k:cut[k] for k in ('song','version','name','style')})
    media = {str(p.relative_to(root())):str(p.stat().st_mtime_ns)
             for pattern in ('Art/*/*.png','Motion/*/*.mp4') for p in root().glob(pattern)
             if local_file(p)}
    return dict(project=project_info(), tracks=track_ids(), blender=bool(BLENDER and Path(BLENDER).is_file()), sizes=SIZES, songs=songs(), variants=variants, revisions=files, media=media,
                motion={style:sorted(p.stem for p in (root()/'Motion'/style).glob('*.mp4')
                        if motion(style,p.stem)) for style in STORY['styles']})

@lru_cache(maxsize=16)
def details(folder, song, stamp):
    info = setup(song)
    if not song:
        return info, []
    samples = array.array('h',subprocess.check_output(['ffmpeg','-v','error','-protocol_whitelist','file','-format_whitelist','mov,wav,mp3,flac,aiff,ogg','-i',root()/'Songs'/song,
        '-vn','-ac','1','-ar','4000','-f','s16le','-'],timeout=45))
    width = max(1,len(samples)//1600)
    return info,[max(map(abs,samples[i:i+width])) for i in range(0,len(samples),width)]

def song_track(name):
    if not name: return dict(name='',frames=0,peaks=[])
    if name not in songs(): raise ValueError('Recording missing. Check the Songs folder.')
    info,peaks = details(root(),name,(root()/'Songs'/name).stat().st_mtime_ns)
    return dict(name=name,track=track_id(name),frames=info[0],peaks=peaks)

def project(song, version='original'):
    if song and song not in songs():
        raise ValueError('Recording missing. Check the Songs folder.')
    stamp = (root()/'Songs'/song).stat().st_mtime_ns if song else 0
    info, peaks = details(root(),song,stamp)
    stem = hashlib.sha256(song.encode()).hexdigest()[:16] if song else 'Silent'
    style_key = version[6:] if version.startswith('style-') else None
    if version not in ('original','pov') and style_key not in STORY['styles'] and not re.fullmatch('cut-[a-f0-9]{32}',version):
        raise ValueError('Unknown cut.')
    file = root()/'Edits'/(stem+('' if version=='original' else '-'+version)+'.json')
    base_version, name = version, ''
    if version.startswith('cut-'):
        prior = json.loads(read_edit(file))
        base_version, name = prior['baseVersion'], prior['name']
    elif style_key:
        base_version, name = 'original', STORY['styles'][style_key][0]
    cut = default_cut(song,base_version,info)
    if style_key: cut['style']=style_key
    cut.update(version=version,baseVersion=base_version,name=name)
    return file,cut,peaks

def original_style(song):
    file,base,_ = project(song)
    raw = read_edit(file)
    return json.loads(raw)['style'] if raw else base['style']

def ensure_styles(song):
    # Keep the established original file for its current art direction.
    original = original_style(song)
    for key in STORY['styles']:
        version = 'original' if key==original else 'style-'+key
        file,base,_ = project(song,version)
        if not file.exists():
            store_edit(file,validate(base,base),revision(b''))
    return original

def valid_cuts(cuts, frames):
    return (isinstance(cuts,list) and 0<len(cuts)<=min(500,frames) and cuts[0]==0
            and all(type(x)==int for x in cuts)
            and all(a<b for a,b in zip(cuts,cuts[1:]+[frames])))

def validate(data, base):
    frames, cuts = base['frames'], data['cuts']
    if (((base['baseVersion']=='pov' or base['version'].startswith('style-')) and data['style']!=base['style'])
        or data.get('version','original')!=base['version'] or data['song']!=base['song']
        or data['frames']!=frames or data['style'] not in STORY['styles'] or not valid_cuts(cuts,frames)
        or len(data['notes'])!=len(cuts) or any(not isinstance(t,str) or len(t)>2000 for t in data['notes'])):
        raise ValueError('Invalid edit or recording length changed. Your previous edit is still on disk.')
    guide = sequence(base['song'],frames,base['baseVersion'])
    keys = {s['key'] for s in guide}
    items = data.get('structure',structure(guide))
    baseline = data.get('baseline',base['cuts'])
    if len(items)!=len(cuts) or len(baseline)!=len(cuts) or not valid_cuts(baseline,frames):
        raise ValueError('Shot count and timings differ.')
    clean = []
    for item in items:
        title = item['title']
        takes = [validate_take(t) for t in item['takes']]
        ids = {t['id'] for t in takes}
        panel = item['key']=='panel' and takes and not takes[0]['duration'] and item['selected'] in ids|{'gap'}
        if ((item['key'] not in keys and not panel) or not isinstance(title,str) or not 0<len(title.strip())<=100
            or len(ids)!=len(takes) or item['selected'] not in ids|{'auto','art','gap'}):
            raise ValueError('Invalid shot or take.')
        clean.append(dict(key=item['key'],title=title,takes=takes,selected=item['selected']))
    subtitles = data.get('subtitles',[])
    if not isinstance(subtitles,list):
        raise ValueError('Invalid subtitle track.')
    track = []
    last = 0
    for sub in subtitles:
        start,end,text = sub['start'],sub['end'],sub['text']
        if (type(start)!=int or type(end)!=int or not last<=start<end<=frames
            or not isinstance(text,str) or not text.strip() or len(text)>240 or chr(0) in text):
            raise ValueError('Check subtitle text, timing and overlaps.')
        track.append(dict(start=start,end=end,text='\n'.join(line.strip() for line in text.splitlines() if line.strip())))
        last=end
    muted = data.get('videoAudioMuted',True)
    if type(muted) is not bool: raise ValueError('Invalid video mute setting.')
    # song is the original cut namespace and timebase. soundtrack is the editable Song bar.
    soundtrack = data.get('soundtrack',base['song'])
    if not isinstance(soundtrack,str) or (soundtrack and soundtrack not in songs()):
        raise ValueError('Choose a recording from Songs.')
    changes = data.get('tempoChanges',[])
    if not isinstance(changes,list) or (changes and not soundtrack):
        raise ValueError('Invalid song tempo changes.')
    tempos = []
    last = -1
    for change in changes:
        if not isinstance(change,dict) or 'bpm' not in change:
            raise ValueError('Missing tempo setting.')
        at,bpm = change.get('frame'),change['bpm']
        if (type(at)!=int or not last<at<frames or
            (bpm is not None and (type(bpm) not in (int,float) or not 1<=bpm<=999))):
            raise ValueError('Check tempo positions and BPM.')
        tempos.append(dict(frame=at,bpm=bpm))
        last = at
    return dict(base,soundtrack=soundtrack,tempoChanges=tempos,videoAudioMuted=muted,style=data['style'],cuts=cuts,notes=data['notes'],structure=clean,baseline=baseline,
                subtitles=track)

class StudioServer(ThreadingHTTPServer):
    request_queue_size = 32
    slots = threading.BoundedSemaphore(32)

    def process_request(self, request, client_address):
        if not self.slots.acquire(False):
            self.shutdown_request(request)
            return
        request.settimeout(30)
        super().process_request(request,client_address)

    def process_request_thread(self, request, client_address):
        try: super().process_request_thread(request,client_address)
        finally: self.slots.release()

    def handle_error(self, request, client_address):
        print('A local request could not finish.',file=sys.stderr)

class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    server_version = 'Studio'
    sys_version = ''

    def send_error(self,code,message=None,explain=None):
        self.close_connection=True
        super().send_error(code)

    def end_headers(self):
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('X-Frame-Options','DENY')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        self.send_header('Permissions-Policy','camera=(), microphone=(), geolocation=()')
        self.send_header('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'")
        super().end_headers()

    def route(self):
        if self.headers.get('Host')!=host or self.headers.get('Sec-Fetch-Site','none') not in ('same-origin','none'):
            raise PermissionError
        origin=self.headers.get('Origin')
        if origin and origin!=local_origin: raise PermissionError
        url=urlsplit(self.path)
        if url.scheme or url.netloc: raise PermissionError
        match=re.fullmatch(r'/p/([a-f0-9]{32})(/.*)',url.path)
        if match:
            CURRENT.set(project_folder(match[1]))
            self.path=match[2]+('?' + url.query if url.query else '')
        else: CURRENT.set(None)
        return unquote(urlsplit(self.path).path)

    def log_message(self,*args):
        pass
    def send(self, data, status=200):
        out = json.dumps(data).encode()
        self.send_response(status)
        self.send_header('Content-Type','application/json')
        self.send_header('Content-Length',str(len(out)))
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        self.wfile.write(out)

    def stream(self,file,static=False):
        if not (file.is_file() and not file.is_symlink() and file.parent==APP if static else local_file(file)):
            return self.send_error(404)
        total = file.stat().st_size
        match = re.fullmatch(r'bytes=(\d+)-(\d*)', self.headers.get('Range',''))
        start, stop = 0, total-1
        if match:
            start = int(match[1])
            stop = min(stop,int(match[2] or stop))
            if start>stop:
                return self.send_error(416)
        self.send_response(206 if match else 200)
        if match:
            self.send_header('Content-Range',f'bytes {start}-{stop}/{total}')
        self.send_header('Accept-Ranges','bytes')
        self.send_header('Content-Length',str(stop-start+1))
        self.send_header('Content-Type',mimetypes.guess_type(str(file))[0] or 'application/octet-stream')
        self.send_header('Cache-Control','no-cache' if static else 'no-store')
        self.end_headers()
        left = stop-start+1
        with file.open('rb') as f:
            f.seek(start)
            while left:
                block = f.read(min(left,65536))
                if not block: break
                self.wfile.write(block)
                left -= len(block)

    def do_GET(self):
        try:
            path = self.route()
            if path == '/': path = '/index.html'
            if path in ['/index.html','/style.css','/app.js','/editor.js','/timeline.js','/song.js','/video-audio.js','/board.js','/story.json']:
                return self.stream(APP/path[1:],static=True)
            if self.headers.get('Sec-Fetch-Site')!='same-origin': return self.send_error(403)
            if path == '/projects': return self.send(all_projects() if root() is None else [project_summary()])
            if root() is None: return self.send_error(404)
            if path == '/library': return self.send(library())
            asset = re.fullmatch(r'/(Art|Motion)/([a-z0-9_-]+)/([^/]+)',path)
            if (asset and asset[2] in STORY['styles']
                    and re.fullmatch(r'[a-z0-9-]+\.png' if asset[1]=='Art' else r'[a-z0-9-]+\.mp4',asset[3])):
                return self.stream(root()/path[1:])
            if re.fullmatch(r'/Media/[a-f0-9]{32}/(preview[.]mp4|thumb[.]jpg|still[.]png)',path):
                return self.stream(root()/path[1:])
            if path.startswith('/Songs/'):
                name=next((n for n in songs() if track_id(n)==path[7:]),None)
                if name: return self.stream(root()/'Songs'/name)
            self.send_error(404)
        except (BrokenPipeError,ConnectionResetError): pass
        except (ValueError,PermissionError,OSError,KeyError): self.send_error(404)

    def clip_sound(self,data,base):
        length = data['length']
        if type(length) is not int or not 0<length<=base['frames']:
            raise ValueError('Invalid clip length.')
        take = data.get('take')
        if take:
            take = validate_take(take)
            if not take['duration']: raise ValueError('Choose a video take.')
            clip = root()/'Media'/take['id']/('source'+source(take['id'])['ext'])
        else:
            style,key = data['style'],data['key']
            if style not in STORY['styles'] or not re.fullmatch('[a-z0-9-]+',key):
                raise ValueError('Invalid motion clip.')
            clip = motion(style,key)
            if not clip: raise ValueError('Missing motion clip.')
        with audio_slots,tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/'clip.wav'
            if not video_sound(path,clip,take,length):
                self.send_response(204)
                self.end_headers()
                return
            self.send_response(200)
            self.send_header('Content-Type','audio/wav')
            self.send_header('Content-Length',str(path.stat().st_size))
            self.send_header('Cache-Control','no-store')
            self.end_headers()
            with path.open('rb') as wav:
                while block:=wav.read(65536): self.wfile.write(block)

    def do_POST(self):
        self.close_connection=True
        if self.headers.get('Host') != host or self.headers.get('Origin') != local_origin:
            return self.send_error(403)
        try:
            path=self.route()
            if self.headers.get('Sec-Fetch-Site')!='same-origin' or self.headers.get('Transfer-Encoding'):
                return self.send_error(403)
            if root() is None and path!='/new-project': return self.send_error(404)
            size=int(self.headers.get('Content-Length',0))
            url = urlsplit(self.path)
            if url.path in ('/import','/import-song') and self.headers.get('Content-Type')=='application/octet-stream':
                self.close_connection=True
                name=unquote(self.headers.get('X-Studio-File',''))
                if not imports.acquire(False): return self.send({'error':'Two imports are already in progress.'},429)
                try:
                    if url.path=='/import-song':
                        return self.send(song_track(ingest_song(self.rfile,size,name)))
                    return self.send(ingest(self.rfile,size,name))
                finally: imports.release()
            if self.headers.get('Content-Type')!='application/json': return self.send_error(403)
            if size<1 or size>8*1024**2:
                self.close_connection=True
                return self.send({'error':'Cut exceeds 8 MB.'},400)
            data=json.loads(self.rfile.read(size))
            if root() is None:
                return self.send({'id':create_project(data.get('name'))})
            if self.path == '/song-track':
                return self.send(song_track(data['name']))
            if self.path in ('/project-name','/project-frame'):
                info = project_info()
                expected = info.pop('revision')
                if self.path == '/project-name':
                    name = data['name'].strip()
                    if not 0<len(name)<=80 or not name.isprintable():
                        raise ValueError('Use 1–80 characters for the project name.')
                    info['name'] = name
                else:
                    if data['aspectRatio'] not in SIZES or data['framing'] not in ('fit','fill'):
                        raise ValueError('Choose an aspect ratio and Fit or Fill.')
                    info.update(aspectRatio=data['aspectRatio'],framing=data['framing'])
                updated = data.get('revision')==expected and store_edit(root()/'project.json',info,expected)
                if not updated:
                    return self.send({'error':'Project settings changed in another tab. Check the latest settings and retry.'},409)
                return self.send(dict(info,revision=updated))
            if self.path == '/folder':
                target = data['target']
                if target not in ['Songs','Exports','Art','Motion'] : return self.send_error(400)
                show_folder(root()/target)
                return self.send(True)
            file,base,peaks = project(data['song'],data.get('version','original'))
            if self.path == '/video-audio': return self.clip_sound(data,base)
            if self.path == '/styles':
                return self.send({'originalStyle':ensure_styles(data['song'])})
            if self.path == '/load':
                edit = base
                raw = read_edit(file)
                if raw: edit=json.loads(raw)
                edit=validate(edit,base)
                items = sequence(edit['song'],edit['frames'],base['baseVersion'])
                track = song_track(edit['soundtrack'])
                return self.send(dict(edit=edit,peaks=track['peaks'],songFrames=track['frames'],original=base,items=items,revision=revision(raw),editId=file.stem,originalStyle=original_style(edit['song'])))
            if 'structure' not in data:
                return self.send({'error':'Studio was upgraded. Copy unsaved notes and reload this tab before editing.'},409)
            if 'soundtrack' not in data and file.exists() and 'soundtrack' in json.loads(read_edit(file)):
                return self.send({'error':'Reload Studio before editing to keep the Song bar changes.'},409)
            edit = validate(data,base)
            if self.path=='/save-as':
                name = data['newName'].strip()
                if not 0<len(name)<=80: raise ValueError('Enter a name up to 80 characters.')
                version = 'cut-'+uuid.uuid4().hex
                stem = hashlib.sha256(edit['song'].encode()).hexdigest()[:16] if edit['song'] else 'Silent'
                dest = root()/'Edits'/(stem+'-'+version+'.json')
                edit.update(name=name,version=version,baseline=edit['cuts'])
                updated = store_edit(dest,edit,revision(b''))
                if not updated: raise ValueError('Could not create the new cut.')
                return self.send({'version':version,'name':name})
            if self.path == '/save':
                raw=read_edit(file)
                if raw and 'tempoChanges' not in data and json.loads(raw).get('tempoChanges'):
                    return self.send({'error':'Reload Studio to keep the song tempo changes.'},409)
                if raw and 'videoAudioMuted' not in data and json.loads(raw).get('videoAudioMuted') is False:
                    return self.send({'error':'Reload Studio to keep the video audio setting.'},409)
                if raw and json.loads(raw)['style']!=edit['style']:
                    return self.send({'error':'Art directions now have separate files. Reload to switch styles.'},409)
                updated = store_edit(file,edit,data.get('revision'))
                if updated is None:
                    return self.send({'error':'Another tab saved this cut. Use Save as new cut to keep your changes, or reload to see theirs.'},409)
                return self.send({'revision':updated})
            if self.path=='/blend' and not (BLENDER and Path(BLENDER).is_file()):
                raise ValueError('Install Blender and restart Studio to export an editable timeline.')
            if self.path in ['/blend','/mp4']:
                info = project_info()
                if 'projectRevision' in data and data['projectRevision']!=info['revision']:
                    return self.send({'error':'Project settings changed. Close Export and check the frame before retrying.'},409)
                edit.update(aspectRatio=info['aspectRatio'],framing=info['framing'])
                if not rendering.acquire(False): return self.send({'error':'Another export is running.'},409)
                try:
                    output=export(edit,self.path[1:],data.get('resolution','720'))
                finally:
                    rendering.release()
                return self.send(output.relative_to(root()).as_posix())
            self.send_error(404)
        except (BrokenPipeError,ConnectionResetError): pass
        except PermissionError: self.send_error(403)
        except ValueError as exc:
            message=str(exc) if type(exc)==ValueError else ''
            if not message or '/' in message or chr(92) in message or len(message)>170:
                message='Check your project and media format.'
            self.send({'error':message},400)
        except Exception:
            self.send({'error':'Studio could not complete this request. Check the source file and available space.'},400)

def serve(launch=False):
    os.umask(0o077)
    PROJECTS.mkdir(parents=True,exist_ok=True,mode=0o700)
    if PROJECTS.is_symlink() or PROJECTS.resolve()!=PROJECTS or PROJECTS==APP.parent or PROJECTS.is_relative_to(APP.parent):
        raise ValueError('Choose a local project folder without symbolic links.')
    with StudioServer(('127.0.0.1',port), Handler) as httpd:
        url=local_origin+'/'
        print('Studio is ready at '+url+' — press Ctrl+C to stop.',flush=True)
        if launch:
            import webbrowser
            webbrowser.open(url)
        try: httpd.serve_forever()
        except KeyboardInterrupt: pass

if __name__ == '__main__':
    serve()
