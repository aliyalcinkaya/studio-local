"""Build a new editable VSE project from one Studio cut."""
import bpy
import json
import sys
from pathlib import Path

folder = Path(sys.argv[-1])
cut = json.loads((folder / 'cut.json').read_text())
root = folder.parents[1]
scene = bpy.context.scene
scene.name = 'Studio • ' + cut['style']
scene.view_settings.view_transform = 'Standard'
scene.frame_start = 1
scene.frame_end = cut['frames']
render = scene.render
render.fps, render.fps_base = 24, 1
render.resolution_x, render.resolution_y, render.resolution_percentage = (*cut.get('size', [1280,720]), 100)
render.image_settings.file_format = 'FFMPEG'
render.ffmpeg.format = 'MPEG4'
render.ffmpeg.codec = 'H264'
song = cut.get('soundtrack',cut['song'])
has_video_audio = any(shot.get('audio') for shot in cut['shots'])
render.ffmpeg.audio_codec = 'AAC' if song or has_video_audio else 'NONE'
render.filepath = str(folder / 'Render.mp4')
render.use_sequencer = True
seq = scene.sequence_editor_create()
scene.sync_mode = 'AUDIO_SYNC'
if song:
    music = seq.strips.new_sound(song, str(root / 'Songs' / song), 1, 1)
    music.frame_final_duration = min(music.frame_final_duration, scene.frame_end)
    music.show_waveform = True
    music.select = False
for i, shot in enumerate(cut['shots']):
    if shot['image'] is None and not shot['movie']:
        continue
    label = '%02d  %s' % (i+1, shot['title'])
    frame = shot['start'] + 1
    scene.timeline_markers.new(label, frame=frame)
    fit = 'FILL' if cut.get('framing')=='fill' else 'FIT'
    if shot['image']:
        strip = seq.strips.new_image(label, str(root / shot['image']), 2, frame, fit_method=fit)
        strip.frame_final_duration = shot['length']
        strip.use_flip_x = shot['reverse']
        strip['direction'] = shot['note']
        strip.select = False
    if shot['movie']:
        movie = seq.strips.new_movie(label + ' • motion', str(folder / shot['movie']), 3, frame, fit_method='FIT')
        movie.frame_final_duration = shot['length']
        movie.select = False
    if shot.get('audio'):
        audio = seq.strips.new_sound(label+' • video audio', str(folder/shot['audio']), 5, frame)
        audio.frame_final_duration = min(audio.frame_final_duration, shot['length'])
        audio.show_waveform = True
        audio.select = False
if has_video_audio:
    seq.channels[5].name = 'Video audio'
    seq.channels[5].mute = cut.get('videoAudioMuted',True)
seq.channels[1].name = 'Recording'
seq.channels[2].name = 'Storyboard'
seq.channels[3].name = 'Motion'
for i,sub in enumerate(cut.get('subtitles',[]),1):
    caption = seq.strips.new_effect(name=f'Subtitle {i:02}',type='TEXT',channel=4,
                                    frame_start=sub['start']+1,frame_end=sub['end']+1)
    caption.text = sub['text']
    caption.font_size = render.resolution_x * .0325
    caption.location = (.5,.12)
    caption.wrap_width = .88
    caption.use_shadow = True
    caption.use_box = True
    caption.box_color = (0,0,0,.68)
    caption.select = False
if cut.get('subtitles'):
    seq.channels[4].name = 'Subtitles'
scene.frame_set(1)
bpy.ops.wm.save_as_mainfile(filepath=str(folder / 'Studio.blend'), relative_remap=True)
bpy.ops.file.make_paths_relative()
render.filepath = '//Render.mp4'
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(folder / 'Studio.blend'))
