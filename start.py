"""Local entry point. No third-party Python packages or runtime downloads."""
from pathlib import Path
import shutil
import sys
import subprocess

def main():
    if sys.version_info < (3,10):
        raise SystemExit('Install Python 3.10 or newer, then reopen Studio.')
    if not all(shutil.which(tool) for tool in ('ffmpeg','ffprobe')):
        raise SystemExit('Studio needs FFmpeg and FFprobe on PATH. See README.md for setup.')
    if 'libx264' not in subprocess.check_output(['ffmpeg','-hide_banner','-encoders'],text=True,timeout=10):
        raise SystemExit('Use an FFmpeg build with libx264 support.')
    sys.path.insert(0,str(Path(__file__).resolve().parent/'studio'))
    from server import serve
    try:
        serve('--no-browser' not in sys.argv)
    except OSError:
        raise SystemExit('Studio could not start. Check the project folder and whether the port is already in use.')

if __name__=='__main__':
    main()
