"""Build the clean source distribution using a fixed list and deterministic ZIP metadata."""
from pathlib import Path
import hashlib
import json
import re
import zipfile

base=Path(__file__).resolve().parent
files=['README.md','Open Studio.command','Open Studio.cmd','start.py']
files+=['studio/'+f for f in (
    'app.js','board.js','editor.js','song.js','timeline.js','video-audio.js',
    'index.html','style.css','story.json','workspace.py','server.py','export.py','media.py','blender_edit.py')]
destination=base.parent/'Studio Local.zip'
def build():
    source={}
    for file in files:
        path=base/file
        if path.resolve()!=path or path.stat().st_size>250000:
            raise ValueError('Unexpected source file: '+file)
        text=path.read_text(encoding='utf-8')
        if re.search(r'(?i)(/Users/|/private/|/home/|[A-Z]:\\Users\\|@[a-z0-9.-]+\.(com|net|org)\b|-----BEGIN .*PRIVATE KEY|sk-[a-z0-9_-]{18,}|AKIA[A-Z0-9]{16}|https?://(?!127\.0\.0\.1|www\.w3\.org/2000/svg))', text):
            raise ValueError('Review possible private or remote reference in '+file)
        if file.endswith('.cmd'): text=text.replace('\n','\r\n')
        source[file]=text.encode('utf-8')
    story=json.loads(source['studio/story.json'])
    assert not story.get('guides') and story['shots']==[[0,'Opening shot','']]
    assert not any(story['prompts'][k] for k in ('art','takes','text'))
    with zipfile.ZipFile(destination.with_suffix('.partial'),'w') as archive:
        for name,body in source.items():
            entry=zipfile.ZipInfo('Studio Local/'+name)
            entry.create_system=3
            entry.external_attr=(0o100755 if name.endswith('.command') else 0o100644)<<16
            archive.writestr(entry,body,compress_type=zipfile.ZIP_DEFLATED)
    destination.with_suffix('.partial').replace(destination)
    with zipfile.ZipFile(destination) as archive:
        assert archive.testzip() is None and len(archive.infolist())==len(files)
    print(len(files),'files,',destination.stat().st_size,'bytes, SHA256',hashlib.sha256(destination.read_bytes()).hexdigest())
if __name__=='__main__':build()
