# Studio Local

Make a music video in your browser. Start with a song, arrange stills and clips against the waveform, then export a film or an editable Blender timeline.

Studio runs on your computer at [127.0.0.1:4177](http://127.0.0.1:4177/). The editor, previews and renders run locally. You can use it on its own or open it beside a chat. Studio needs no account, API key or paid service.

## Quick start

On GitHub, choose **Code → Download ZIP** and extract the whole folder. If you cloned the repository, open the folder you cloned. The library starts empty.

You'll need Python 3.10 or later, FFmpeg with FFprobe, libx264 and AAC, and a current Chromium-based browser. There are no Python packages to install. Blender is optional.

### macOS

If you use Homebrew, install the prerequisites once.

```sh
brew install python ffmpeg
```

Double-click **Open Studio.command** in the extracted folder. The launchers are unsigned. If you prefer to run the source directly, open Terminal in that folder and run the following command.

```sh
python3 -I -B start.py
```

### Windows and Linux

The macOS workflow has been tested. The Windows and Linux instructions are unverified.

- **Windows** — Install Python with the Python launcher and put the folder containing `ffmpeg.exe` and `ffprobe.exe` on your PATH. Reopen the terminal. Double-click **Open Studio.cmd** or run `py -3 -I -B start.py` in the extracted folder.
- **Linux** — Install Python 3 and FFmpeg using your distribution's package manager. Run `python3 -I -B start.py` from the extracted folder. Folder shortcuts use `xdg-open`.

Keep the terminal open while you edit. When Studio prints its address, the editor should open automatically. You can also [open Studio directly](http://127.0.0.1:4177/). Wait for saves and exports to finish before pressing **Ctrl+C** in the terminal to stop Studio. Use the same launcher to come back later.

### Work beside ChatGPT

Start Studio on the same computer as your desktop chat. If your chat has a built-in browser, ask it to open the editor.

> Open http://127.0.0.1:4177/ in the built-in browser beside this chat.

To skip launching your default browser, add `--no-browser` to the Python command. No tunnel or public web server is needed. Studio has no built-in AI generation. You can copy prompts into a chat and bring the resulting images or videos back as takes.

## Make your first cut

1. Choose **+ New project** and enter a name. Choose **Add a song** before editing any shots. A WAV or MP3 between one second and one hour long is a good starting point. The first song sets the length of a blank timeline. Without music, the timeline starts at two minutes.
2. Open **••• → Aspect ratio** and choose a frame, such as 16:9 for landscape or 9:16 for vertical video. **Fit** keeps the entire picture. **Fill** crops the centre to fit the frame. This setting applies to every cut in the project.
3. Drop a still or clip on the opening shot, or choose **Takes → Add media**. Press **Space** to play. Click the waveform on a beat where you want the next shot to begin.
4. Right-click the shot at that beat, choose **Split here**, then drop a different picture onto the second shot. Drag the shared edge to adjust the cut. Use **Takes** to compare alternatives, trim a clip or change its playback speed.
5. Click **CC** at the playhead to add a subtitle. Drag its edges to adjust where it starts and ends.
6. Choose **••• → Export → Render MP4**. Try 720p for the first preview. Open **Exports** in the export window to find the result.

## Editing guide

| To do this | Use this control |
| --- | --- |
| Return to Projects or switch cuts | Click the **//** logo for Projects or the folder next to the project name for cuts. |
| Try a different edit | Choose **••• → Save as new cut**. Each cut has its own timing, prompts, takes and subtitles. Cuts share source files. |
| Review the sequence | Open **Storyboard**. Each panel is a timeline shot. Drag panels to reorder them. |
| Import a storyboard grid | Choose **Storyboard → Slice sheet**, set the rows and columns, deselect unwanted panels and choose **Slice into new cut**. |
| Reuse a prompt | Edit **Storyboard prompt** in either view. **Copy prompt** includes the current art direction and sheet format. Each style opens a separate edit. |
| Leave a gap | Select a shot and press **Delete** or **Backspace**. Other shots keep their timing. Drop media into the gap to fill it. |
| Change the recording | Right-click the Song bar and choose **Replace**. In an existing cut, picture timing stays fixed. A short recording leaves silence and a long one stops at the end. Replacing the song clears manual beat corrections. |
| Correct the beat grid | Click **BPM** at the playhead. The correction lasts until the next change or **Auto**. This only moves markers. |
| Hear clip sound | Click the speaker on the video audio row. Clip sound starts muted and the choice is saved per cut. The song plays independently. |
| Navigate | Press **Space** to play or pause and **←** or **→** to step through shots. Find more shortcuts under **••• → Help**. |

Studio saves edits automatically. If another tab saves the same cut first, use **Save as new cut** to keep your changes before switching or reloading.

## Export options

- **MP4** uses H.264 at 24 fps. Choose 720p, 1080p or 4K. Dimensions depend on the project frame. Subtitles are switchable in the MP4 and also saved as an SRT file.
- **Export to Blender** creates a separate editable timeline. Install Blender in Applications on macOS or make `blender` available on PATH, then restart Studio. Changes made in Blender stay in that exported project.

## Where your work goes

Studio keeps each project in a separate folder outside the application.

| System | Default library |
| --- | --- |
| macOS | `~/Movies/Studio Projects` |
| Windows | `%USERPROFILE%\Videos\Studio Projects` |
| Linux | `~/Videos/Studio Projects` |

Choose **••• → Songs folder** and go up one level to find the current project. Back up that entire folder, including `project.json`, recordings, media, edits and exports. Removing a shot keeps its source files. When updating Studio, replace the application files and keep your library.

**Share the app ZIP or the finished video.** A project can contain original media, filenames, metadata, notes and prompts. Export folders also contain a snapshot of the cut with source references. Check what you include before sharing a folder or posting a bug report.

Studio listens only on `127.0.0.1`. It has no analytics or automatic uploads. It relies on your computer's access controls and provides no separate login or encryption. Other local software or users may be able to reach the running service. Use trusted media, keep your tools updated and avoid exposing the server through a proxy or tunnel. Check your own backup and sync settings. Content you share with a chat assistant is subject to that service's separate data settings.

## Troubleshooting

- **The file picker won't open.** Drop a song on the Song bar, or copy it into **••• → Songs folder**. Return to Studio, allow a few seconds for the library to refresh, then choose the recording from the Song bar.
- **Studio can't find FFmpeg.** Run `ffmpeg -version` and `ffprobe -version` in a new terminal. If either command is missing, check PATH. The FFmpeg build must include libx264 and AAC.
- **An import fails.** Try WAV or MP3 for audio, PNG or JPEG for stills, and H.264 MP4 for video. Each upload is limited to 2 GiB. Video and audio can run up to one hour. Images and video frames are limited to 50 megapixels.
- **The address is in use.** Check whether Studio is already running. To use a different port, set `STUDIO_PORT` before launch and open the address printed in the terminal.
- **You need another library location.** Set `STUDIO_PROJECTS` to an absolute folder path outside the app before launch. Avoid symbolic links. Changing the setting leaves existing projects in their original location.

## Build a clean ZIP

From the repository root, run `python3 -I -B package.py` on macOS or Linux, or `py -3 -I -B package.py` on Windows. This writes **Studio Local.zip** one folder above the repository, replacing any previous archive with that name. The script packages an explicit list of app files and checks that the starter storyboard is blank. Review the archive before distributing it.

## Author

Built by [Ali Yalcin Kaya](https://aliyalcinkaya.com) — founder of [Vendo](https://vendodata.com) and [Growth Analytics Marketing](https://www.growthanalyticsmarketing.com/).
