<p align="center">
  <a href="https://github.com/gigliof/bach-to-basics">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark-mode.png">
      <img alt="Bach to Basics" src="docs/logo.png" width="340">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://github.com/gigliof/bach-to-basics/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/gigliof/bach-to-basics/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/gigliof/bach-to-basics/blob/main/LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-7c3aed"></a>
  <a href="https://github.com/gigliof/bach-to-basics/issues"><img alt="Issues" src="https://img.shields.io/github/issues/gigliof/bach-to-basics"></a>
  <a href="https://ko-fi.com/gigliof"><img alt="Support on Ko-fi" src="https://img.shields.io/badge/support-ko--fi-FF5E5B?logo=ko-fi&logoColor=white"></a>
</p>

A browser-based piano practice tool with a Simplified Chinese UI. Drop in a **MIDI file**, a **MusicXML score**, or even a **PDF of sheet music**. Bach to Basics turns it into synced views of falling notes, an interactive 88-key piano, and rendered sheet music, then layers on practice tools (A/B loop, speed trainer, wait mode, metronome, transpose) to help you learn the piece.

[![Bach to Basics demo](docs/demo.gif)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/demo.gif)

| Sheet music                                                                                                                          | All views                                                                                                                      | Settings                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| [![Sheet music](docs/screenshot-sheet.png)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-sheet.png) | [![All views](docs/screenshot-all.png)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-all.png) | [![Settings](docs/screenshot-settings.png)](https://raw.githubusercontent.com/gigliof/bach-to-basics/main/docs/screenshot-settings.png) |

## Features

### Import

- **MIDI** (`.mid`, `.midi`): parsed in a Web Worker, converted to MusicXML on the backend for sheet rendering
- **MusicXML** (`.xml`, `.mxl`): both uncompressed and compressed (zip-style) variants
- **PDF sheet music** (`.pdf`): optical music recognition via [Audiveris](https://github.com/Audiveris/audiveris) to MusicXML, then to MIDI (optional setup, see below)
- **Audio recordings** (`.mp3`, `.wav`, `.m4a`, `.ogg`, `.flac`, `.aac`): audio-to-MIDI transcription via [Basic Pitch](https://github.com/spotify/basic-pitch) (optional setup, see below) - drop a recording of yourself improvising, get a playable piano roll

Drag-and-drop anywhere on the window, or use the import button.

> ⚠️ **A note on import accuracy.** PDF-to-MIDI (optical music recognition), MIDI-to-sheet-music (notation reconstruction), and audio-to-MIDI (pitch detection) are all inherently lossy conversions. Expect some inconsistencies:
>
> - **PDF imports** can mis-read notes, dynamics, ornaments, articulation, and voicing, especially with low-resolution scans, handwritten scores, or complex layouts. Audiveris is the best open-source OMR engine available, but no engine matches a careful human transcription.
> - **MIDI imports** produce sheet music by re-deriving notation from raw note timings. MIDI doesn't encode key signatures, beaming, voicing, articulation, or enharmonic spelling, so the rendered sheet is an interpretation, not a faithful reproduction of the composer's original score.
> - **Audio imports** detect pitches in the mixed signal - this is pitch-detection, not source separation. Quality is excellent on solo instruments (piano, voice, guitar) and degrades on complex mixes (full-band recordings with drums + bass + vocals). For multi-track sources, expect a rough sketch rather than a clean transcription. Solo piano recordings give the best results.
>
> For the cleanest sheet-music experience, import a **MusicXML** file (or `.mxl`) when you have one, which preserves full notation semantics end-to-end.

### Visualization

- **Falling notes**: Synthesia-style, GPU-accelerated via PixiJS. Hand-color separation, octave grid, measure numbers, optional beat lines, sustain-pedal indicators, ghost-notes-while-pedal-held, configurable impact effects (bloom / side burst / particle trail / off), and a "note outline" mode for high-contrast viewing.
- **Sheet music**: full notation rendering via AlphaTab, with auto-scrolling cursor that tracks playback. White background toggle so notation stays readable in dark mode.
- **88-key piano**: interactive keyboard with hover, press depth, ivory or white key themes. Tap keys to play; drag across them to glissando.

### Practice tools

- **A/B loop** with click-to-set markers; the loop region highlights across all three views
- **Speed trainer**: auto-ramps tempo on each loop pass (configurable start %, end %, step %)
- **Wait mode**: playback pauses until you play the correct note. Per-hand: wait for left only, right only, or both. Relaxed timing accepts a correct note up to 150 ms early; enable Strict wait to require the original pause-then-play behavior.
- **Count-in**: 0, 1, or 2 bars of metronome before the music starts
- **Metronome**: accent on downbeat
- **Transposition**: shift the whole score ±12 semitones
- **Per-hand volume**: solo or mute either hand independently
- **Render-offset**: shift audio scheduling ±200 ms to compensate for audio interface latency
- **Fingering hints**: 1-5 finger digits on the piano keys, optionally also on the falling-note bars. Auto-generates via the Parncutt algorithm ([pianoplayer](https://github.com/marcomusy/pianoplayer)) for files without fingerings, and preserves editorial fingerings already present in publisher MusicXML / `.mxl` files (Henle, Bärenreiter, etc.). "Regenerate" treats existing fingerings as anchors and only fills in gaps - ideal for editorial scores where only hard passages are annotated.

### 独立练习

无需导入曲目，点击顶栏「练习」进入读谱、听音、节奏三个练习页；全部使用简体中文界面，支持屏幕琴键和 MIDI 设备。

- **读谱练习**：按顺序弹出高亮的音符，可选谱号、音域和升降号；完成一轮后自动开始下一轮。
- **听音练习**：每轮先放基准音，再放目标音，目标音从符合条件且不等于基准音的音中抽取，且不连续重复上一题；抽取会降低相邻音程权重、并大幅降低即将重复最近四音音序的候选权重。`按对错调整出现概率` 开关默认开启并保存在 localStorage：开启时按本轮每个目标音累计的答错/答对次数加权（错得越多越常出现，对得越多权重越低），关闭时只保留相邻/音序抑制；计数在停止或重新开始时清零。整题播完一遍后才接受作答，答错不自动重播，可继续作答或手动重听；作答时忽略基准音按键，可以先弹基准音再弹目标音；快速连按两次基准音键（屏幕键盘或 MIDI）可重听，不用把手移去点「重听」。示范音与主页共用同一套钢琴采样和当前音色，按键音也保留延音。
- **节奏练习**：可选 2/4、3/4、4/4、6/8，速度、难度和 1/4/8/16/32/64 小节；节奏型库包含切分、附点、前八后十六、前十六后八、三连音等组合；每个节奏型按音乐中的常见程度加权抽样，四分/八分基础型最常见，附点、切分、十六分次之，八分三连音较少，四分三连音和带休止的三连音更少；不再强制每轮出现所有类型。二分休止符及以上的长休止已移除，连续休止最多一拍。2/4、3/4、4/4 的三连音用 `{tu 3}` 标成真正的连音；6/8 每拍本身就是三个八分音符，不额外写 tuplet；短音符使用符杠，谱面与下落音符均包含休止符。点击开始后先播放一整小节示范、随后直接进入第一小节（没有预备拍），小节之间可选连续、空小节或示范；示范和演奏小节都会自动播放钢琴伴奏（选「空小节」时该小节保持安静），未开始时谱面显示占位谱。谱面由与主页相同的 AlphaTab 渲染，按可用宽度在一行内动态显示 1–4 个小节，并用黄色标记高亮当前音符；符杠、附点、休止和单线/五线谱均为原生排版。`强弱变化` 会按强弱拍给谱面加重音并改变自动伴奏的音量。单轨音符落到判定线：本轮最短的音符时值使用 PhiPack 的 tap 贴图、按下即判定，其余不同时值的音符使用 hold 贴图并需按住到尾端；尾判留有宽容。音符按资源整图宽度缩放（占轨道 64%）；流速可在设置里或训练中调节（0.5×–3×，默认 1×，内部参考值即旧版的 1.5×；保存在浏览器 localStorage）。完美/良好的打击特效使用 PhiPack 的 `hit_fx.png`（5×6 帧、0.5 秒，按 Phira 默认判定色着金色/蓝色，缩放与 Phira 粒子尺寸一致，并同样发射 4 个方块粒子）；命中时不显示判定文字，用户命中 tap/hold 时播放 PhiPack 的 `click.ogg` 打击音效（自动伴奏不触发该音效，训练中的屏幕琴键也只负责输入而不再额外发钢琴声），失误没有特效、只让连击归零。按住 hold 期间每 0.15 秒持续发射打击特效；未按的 hold 在 miss 窗口后仍半透明落完，按住中松手有 50ms 宽限可重新按住，尾段 220ms 内松手按原判定完成，并以半透明显示到尾端。相邻 hold/hold、hold/tap 之间留 8px 视觉间隙；hold 的中间段是整段拉伸（Phira `holdRepeat=false`），不是重复拼接。轨道做了静态图层缓存、判定图集缓存、触屏 canvas 像素密度封顶和组件 memo 等平板掉帧优化。可切换「节奏（单线谱，不区分音高）」和「旋律（五线谱）」，旋律模式的琴键/MIDI 输入校验音高。判定使用「完美 / 良好 / 失误」（Phira 判定窗 ±80ms / ±160ms，220ms 后结算 miss），连击显示在轨道顶部（Phigros 的位置），准确率在舞台上沿的 HUD 中显示，并带结算；判定线和特效采用 Phigros 风格。运行布局是纵向舞台：谱面在上、轨道居中、屏幕琴键在下，状态条在舞台上沿，桌面、平板和手机均同时显示三块内容；移动端长按不会弹出系统菜单，也不会触发浏览器长按震动（触屏轨道和琴键用非被动 `touchstart` 取消浏览器默认长按手势，触屏设备也不再调用会触发震动的 contextmenu `preventDefault`）。

### Audio & MIDI

- **5 instrument options**: Splendid Grand Piano, Bright Acoustic, CP80 Electric, Harpsichord, Honky-Tonk (sampled, via [smplr](https://github.com/danigb/smplr))
- **MIDI input** via Web MIDI: connect a hardware keyboard (Roland, Yamaha, etc.); your input lights up the on-screen keys and drives wait mode
- **Tempo control**: 25%-200% with snap-back to 100%

### Export

Save the loaded piece in any of these formats via the Export button (next to Import):

- **MIDI** (`.midi`) - the raw note data
- **MusicXML** (`.musicxml`) - full notation, opens in any score editor
- **PDF sheet music** (`.pdf`) - typeset via LilyPond (optional backend setup, see below)
- **MP3 audio** (`.mp3`) - rendered with the Splendid Grand Piano via an OfflineAudioContext (other instruments to follow; the grand covers the common case)

### Look & feel

- **Color themes**: Cascade, Violet, Classic, Ocean, Forest, or fully custom (left/right/unknown hand colors)
- **Dark / light mode**: system-aware initial theme, manual override
- **Note labels**: none, C-only, white keys, black keys, or all

## Tech stack

| Layer            | Technology                                                       |
| ---------------- | ---------------------------------------------------------------- |
| Frontend         | React 19, TypeScript, Vite, Tailwind CSS                         |
| Rendering        | PixiJS 8 (falling notes + piano), AlphaTab (sheet music)         |
| Audio            | Tone.js (scheduling), smplr (sampled instruments), Web Audio API |
| MIDI input       | WebMidi.js                                                       |
| State            | Zustand                                                          |
| Backend          | FastAPI (Python 3.11/3.12)                                       |
| Music processing | music21, defusedxml                                              |
| OMR (optional)   | Audiveris (Java)                                                 |

## Running the app

### Option A: Docker (recommended for end users)

The simplest way. Requires only Docker Desktop (or Docker Engine + Compose).

```bash
docker compose up        # build the images on first run, then start
open http://localhost:5173
```

That's it. Stop with `Ctrl+C` (or `docker compose down`).

> Optional: copy `.env.example` to `.env` and set `BACKEND_API_KEY` if you want to require an API key on the backend.

### Option B: Native (recommended for development)

You'll need:

- **Node.js** 22+ and **pnpm** (`npm i -g pnpm`)
- **Python** 3.11 or 3.12
- **Java 17+**, only needed for PDF import via Audiveris

```bash
pnpm install
pnpm backend:setup      # creates backend/.venv with the core deps
pnpm dev                # frontend on :5173, backend on :8000, with hot reload
```

### Optional: PDF import via Audiveris

PDF to MusicXML uses [Audiveris](https://github.com/Audiveris/audiveris), an open-source OMR engine.

1. Download `audiveris.jar` from [Audiveris releases](https://github.com/Audiveris/audiveris/releases)
2. Place it at `backend/bin/audiveris.jar`
3. Make sure Java 17+ is on `PATH` (Docker users: already included in the image)

Without the JAR, MIDI / MusicXML import still works, only PDF import is unavailable.

### Optional: PDF export via LilyPond

PDF export uses [LilyPond](https://lilypond.org/) for typesetting. It's not bundled by default (heavy install, ~200 MB).

- **macOS**: `brew install lilypond`
- **Linux**: `sudo apt install lilypond`
- **Docker**: add `lilypond` to `backend/Dockerfile`'s `apt-get install` line, then `docker compose build backend`

Restart the backend after installing. Without LilyPond, MIDI and MusicXML export still work; only PDF export is unavailable.

### Optional: Audio-to-MIDI via Basic Pitch

Audio-to-MIDI transcription uses [Basic Pitch](https://github.com/spotify/basic-pitch), Spotify's open-source pitch-detection model. It's not bundled by default because it pulls in TensorFlow (~500 MB) and has tight Python-version constraints.

- **macOS**: requires Python **3.11** specifically. `brew install python@3.11`, then create a 3.11 venv at `backend/.venv` and `pip install -r backend/requirements-transcribe.txt`. (Python 3.12+ doesn't work on macOS because `basic-pitch` requires `tensorflow-macos<2.15.1`, and no compatible wheel exists for 3.12.)
- **Linux**: Python 3.11 or 3.12. Activate the venv and `pip install -r backend/requirements-transcribe.txt`.
- **Docker**: edit `backend/Dockerfile` to also `pip install -r requirements-transcribe.txt` (or use a separate build target), then `docker compose build backend`. The image already uses Python 3.12.

Restart the backend after installing. Without Basic Pitch, MIDI / MusicXML / PDF import still works; only audio import (MP3, WAV, etc.) is unavailable.

## Using the app on iPad / iPhone (same network)

1. In `frontend/vite.config.ts`, add `host: true` to the `server` block (or run `pnpm --filter frontend dev --host`)
2. Find your computer's LAN IP (System Settings > Network on macOS)
3. On the iPad, open `http://<your-ip>:5173`

⚠️ **Web MIDI is not available on iOS**, the on-screen keyboard works, but you cannot connect a hardware piano via USB or Bluetooth from iOS Safari. This is a WebKit limitation Apple has not addressed.

## Public deployments

If you're hosting Bach to Basics on the public internet (not on `localhost` or behind a VPN), set these env vars on the backend before exposing it:

1. **`BACKEND_API_KEY`** - a long random value; clients must send `X-API-Key: <value>` on every request
2. **`REQUIRE_AUTH=1`** - makes the backend refuse to start if `BACKEND_API_KEY` is not set (turns a silent log warning into a fail-fast)
3. **`ALLOWED_ORIGINS`** - your exact frontend hostname only (e.g. `https://piano.example.com`), not `*`
4. Run behind **HTTPS** (Web MIDI requires it anyway)

Without these, the backend's expensive endpoints (audio transcription, PDF rendering, OMR, YouTube extraction) are open to the internet and can be abused.

## Configuration

All backend settings come from environment variables. Copy `.env.example` to `.env` and edit.

| Variable                   | Default                 | Description                                                                                                                                   |
| -------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `ALLOWED_ORIGINS`          | `http://localhost:5173` | Comma-separated list of allowed CORS origins                                                                                                  |
| `BACKEND_API_KEY`          | _(unset = open)_        | When set, all requests must include `X-API-Key: <value>`                                                                                      |
| `REQUIRE_AUTH`             | _(unset)_               | Set to `1` to make the server refuse to start if `BACKEND_API_KEY` is not configured - useful for preventing accidental open deployments      |
| `RATE_LIMIT_PER_MIN`       | `60`                    | Max requests per IP per minute. `0` disables it                                                                                               |
| `HEAVY_RATE_LIMIT_PER_MIN` | `10`                    | Stricter limit applied to expensive endpoints (`/omr/`, `/youtube/`)                                                                          |
| `TRUSTED_PROXY_IPS`        | _(unset)_               | Comma-separated IPs of trusted reverse proxies. When set, the real client IP is read from `X-Forwarded-For` instead of the connection address |
| `MUSIC21_TIMEOUT_S`        | `60`                    | Hard timeout (seconds) for music21 conversions (MIDI-to-MusicXML, MusicXML-to-MIDI). Raise for very dense scores                              |
| `AUDIVERIS_TIMEOUT_S`      | `120`                   | Hard timeout (seconds) for Audiveris OMR. Raise for large or multi-page PDFs                                                                  |

> **Web MIDI requires HTTPS** in production. Plain `http://` only works on `localhost`.

## Project layout

```
bach-to-basics/
├── frontend/                     # React app (Vite)
│   ├── src/
│   │   ├── components/
│   │   │   ├── FallingNotes/     # PixiJS falling-note renderer
│   │   │   ├── PianoKeyboard/    # PixiJS 88-key keyboard
│   │   │   ├── SheetMusic/       # AlphaTab sheet music view
│   │   │   └── Transport/        # Transport bar + settings panel
│   │   ├── engine/               # SyncEngine, AudioEngine, MidiClock
│   │   ├── store/                # Zustand app state
│   │   ├── utils/                # Shared utilities
│   │   ├── views/                # PracticeView (main layout)
│   │   └── workers/              # MIDI parsing in a Web Worker
│   └── public/                   # Static assets (soundfont)
├── backend/                      # FastAPI backend
│   ├── routers/                  # transcribe, omr, youtube, export, fingering
│   └── services/                 # blocking work (music21, Audiveris, etc.)
├── shared/                       # TypeScript types shared with the frontend
├── docker-compose.yml            # 1-command run for end users
└── package.json                  # pnpm workspace root
```

## Browser support

Requires a Chromium-based browser (Chrome, Edge, Brave, Arc) for **Web MIDI API** support. Firefox and Safari don't implement Web MIDI; on those, the on-screen keyboard still works but hardware MIDI input does not.

## Roadmap

The backend already exposes endpoints for several features that don't yet have UI hooks:

- **YouTube-to-MIDI** via yt-dlp + Basic Pitch (`/youtube/extract`), sync data model already in place

These will become user-facing in upcoming releases. PRs welcome.

## Troubleshooting

<details>
<summary><strong>Sheet music doesn't render after loading a MIDI file</strong></summary>

The MIDI-to-MusicXML conversion runs on the backend. Check that the backend is up (`curl http://localhost:8000/health` should return OK) and look at the backend terminal for `music21` errors. Very dense scores can hit the `MUSIC21_TIMEOUT_S` (default 60s); raise it if needed.

</details>

<details>
<summary><strong>No sound from the on-screen piano</strong></summary>

The first interaction (any click) wakes the audio context. If you still hear nothing, open DevTools > Console and look for errors related to `AudioContext` or sample fetches from `smpldsnds.github.io` / `gleitz.github.io`. Some corporate networks block these CDNs.

</details>

<details>
<summary><strong>"WebMIDI not supported" on Firefox or Safari</strong></summary>

Use Chrome, Edge, Brave, or Arc. Firefox and Safari haven't implemented Web MIDI.

</details>

<details>
<summary><strong>PDF import says "OMR engine not available"</strong></summary>

Either Audiveris isn't installed, or `audiveris.jar` isn't at `backend/bin/audiveris.jar`, or Java 17+ isn't on the PATH. See the PDF import section above. MIDI and MusicXML import are unaffected.

</details>

<details>
<summary><strong>Docker build fails on the frontend</strong></summary>

The frontend Dockerfile uses the repo root as build context to read `pnpm-workspace.yaml` and `shared/`. If you've moved or renamed those, update `docker-compose.yml`'s `build.context` accordingly.

</details>

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Bug reports and PRs welcome.

## License

[MIT](LICENSE) for this codebase.

Third-party components (AlphaTab, music21, etc.) keep their own licenses, see [NOTICE](NOTICE) for the rundown. Notably:

- **AlphaTab** is MPL-2.0 (per-file copyleft), fine for both open source and commercial use as long as you don't modify AlphaTab's own files.
- **Audiveris** is AGPL-3.0 and is _not_ bundled, users download it separately, so this repo doesn't inherit AGPL obligations.
