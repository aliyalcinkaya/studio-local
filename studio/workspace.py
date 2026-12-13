"""Resolve the project independently for each request. Never serve this directory as static content."""
import os
import re
import shutil
import sys
from contextvars import ContextVar
from pathlib import Path

APP = Path(__file__).resolve().parent
default = Path.home() / ('Movies' if sys.platform == 'darwin' else 'Videos') / 'Studio Projects'
PROJECTS = Path(os.environ.get('STUDIO_PROJECTS', default)).expanduser().absolute()
FOLDERS = ('Songs', 'Media', 'Art', 'Motion', 'Edits', 'Exports')
CURRENT = ContextVar('project')
root = CURRENT.get
BLENDER = shutil.which('blender') or ('/Applications/Blender.app/Contents/MacOS/Blender' if sys.platform=='darwin' else '')

def project_folder(uid):
    path = PROJECTS / uid
    if not re.fullmatch('[0-9a-f]{32}', uid) or not path.is_dir() or path.resolve()!=path:
        raise ValueError('Project unavailable.')
    for name in FOLDERS:
        if not (path/name).is_dir() or (path/name).resolve()!=path/name:
            raise ValueError('Missing or linked project folder.')
    if (path/'project.json').is_symlink():
        raise ValueError('Invalid project file.')
    return path

def local_file(path):
    return path.is_file() and path.resolve()==path.absolute() and path.is_relative_to(root())
