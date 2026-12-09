# captionIT

Upload a Hinglish reel and get captions that sound like you: stressed and stretched words pop, and each line moves with its emotion. Change anything by typing or saying it ("free ko yellow karo", "last line cross", "captions upar"), then export an MP4. No timeline.

| | |
|---|---|
| Live demo | https://captionit-production.up.railway.app/ |
| Problem statement | [Google Doc](https://docs.google.com/document/d/1SnyiTiZSbIS1v3fPHVJoaDpq84xsjh5xuw90bM1t4Z4/edit?usp=sharing) |
| Design document | [Google Doc](https://docs.google.com/document/d/1k2U7dYsXuHlRGPG2WkiB-g1K8AQkIjI5wVTQ5qg5KgY/edit?usp=sharing) (architecture, data model, pipeline, edit agent, model choices) |
| Model benchmarks | [docs/benchmark-report.md](docs/benchmark-report.md) |

![System architecture](docs/diagrams/architecture.png)

## Run it locally

Needs Node 22+, ffmpeg, and Python 3.

```bash
npm install
python3 -m venv python/.venv && python/.venv/bin/pip install -r python/requirements.txt
```

Copy `.env.example` to `.env` and fill in your keys (`.env` is never committed):

```bash
cp .env.example .env
```

| Variable | Needed | What it is |
|---|---|---|
| `SARVAM_API_KEY` | yes | Speech to text (Sarvam `saaras:v4`) |
| `GROQ_API_KEY` | yes | Edit commands and emotion labels (`openai/gpt-oss-120b` on Groq) |
| `DEMO_PASSWORD` | no | If set, the app asks for a login (`DEMO_USER`, default `demo`). Use only behind HTTPS. |
| `DATA_DIR` | no | SQLite database and media. The API and the worker must use the same folder. Default `data/`. |
| `PORT` / `API_PORT` | no | Port for the API and the built editor. Default 8787. |
| `PYTHON` | no | Python with `python/requirements.txt` installed. Default `python/.venv/bin/python`. |

Development (API, worker and Vite with hot reload):

```bash
npm run dev
```

Open http://localhost:5173. The API runs on :8787, and the worker runs in its own process.

Production (one port; the API serves the built editor):

```bash
npm run build -w web
npm run start:api -w server     # terminal 1
npm run start:worker -w server  # terminal 2
```

Open http://localhost:8787.

## How it fits together

```
web/      React + Vite editor. Remotion <Player> shows the live preview.
server/   api.ts     Express: upload, read doc, edit commands (typed/voice), export
          worker.ts  Jobs from SQLite: analyze (transcribe → prosody → emotion), render (MP4)
shared/   CaptionDoc types, applyPatch(), line splitting, and the <CaptionedVideo> component
          used by BOTH the preview and the MP4 render, so they always match
python/   prosody.py: per-word loudness, pitch, emphasis and elongation (numpy + Praat)
data/     SQLite database and media files (not committed)
model-compare/  The tests used to pick the models (see below)
docs/     Benchmark report; diagrams/ holds the design-doc diagrams (src/*.svg → *.png)
```

![Data model](docs/diagrams/data-model.png)

**One document, changed only by patches.** Each reel is a `CaptionDoc` with words, timings, styles and line emotions. The worker, the edit agent and the UI all send small patches, which the server applies to the latest version in one SQLite transaction. Every style records who set it (`by: "ai" | "user"`), and the AI never overwrites a user's choice. That is what lets captions appear first while emphasis and emotion arrive a few seconds later, even if the creator has already started editing.

![Upload pipeline](docs/diagrams/pipeline.png)

**Pipeline for an upload:**
1. ffmpeg extracts 16 kHz audio. Video conversion (only if the browser can't play the file) runs in parallel.
2. Sarvam `saaras:v4` transcribes in translit mode (Roman Hinglish) with word timestamps. Audio is cut into ≤29 s chunks at quiet moments and sent in parallel. Captions show at this point.
3. `prosody.py` scores each word against the speaker's own baseline. A word counts as emphasised when it is loud or high compared with the whole video and with its own line. A word counts as elongated when its duration per syllable is much longer than usual.
4. gpt-oss-120b (Groq) labels each line's emotion from its words plus the loudness and pitch numbers. Each emotion maps to an animation.

![Edit command flow](docs/diagrams/edit-flow.png)

![Multi-part commands](docs/diagrams/multi-edit.png)

**Edit commands:** gpt-oss-120b with tools (`set_word_style`, `set_line_emotion`, `set_position`, `set_highlight_color`, `ask_clarification`):
- It asks "which one?" when a word appears more than once or doesn't exist.
- Every tool call is checked against a zod schema before it reaches the edit code (`server/src/agent/tools.ts`). Bad JSON, wrong types and unknown IDs go back to the model as errors.
- Word IDs are checked in code against the word the creator named.
- "is line" means the line on screen. During a silent gap, when no caption is showing, it means the last line shown. Before the first line, the agent asks. The editor shows which line that is under the command box. The renderer and the editor use the same timing (`thisLine` and `lineOnScreen` in `shared/src/lines.ts`).
- A second round runs only for multi-part commands.
- Spoken commands go through Sarvam first.

**Export:** Remotion renders the same component to H.264 MP4.

## Why these models

Full write-up: **[docs/benchmark-report.md](docs/benchmark-report.md)**. It covers what we tested, how the runs were scored, the actual failures, and which numbers are synthetic or estimated. The scripts, fixtures and saved runs are in `model-compare/`.

All clips and captions are synthetic, and each model ran once. Costs are estimates from list prices, not measured bills.

| | Result | Speed | Est. cost |
|---|---|---|---|
| Sarvam translit (hi-IN) | 3–4% word error, Roman script | ~2–2.5 s per 30 s | ₹0.49/min |
| Groq Whisper large-v3 | Hindi lines came out in Devanagari, ~100% error | | |
| gpt-oss-120b (Groq) | 16/17 edits, 4/4 clarifications | ~0.8 s | ~₹0.62/reel |
| gpt-6.2-sol (OpenAI) | 17/17 | ~2.6 s | ~₹5–7/reel |

To reproduce the runs (keys in `model-compare/.env`; `node compare.mjs --mock` needs none):

```bash
cd model-compare
node transcribe.mjs clips/deal-excited.mp4 clips/cooking-music.mp4 clips/rant-english.mp4
node compare.mjs --models gpt-oss-120b,gpt-oss-20b --runs 1
```

## Measured (68 s 1080p reel, MacBook, 10 cores)

| Step | Time |
|---|---|
| Captions visible | 1.5 s |
| Emphasis + emotion done | 4.3 s |
| One edit command | 0.5–1.5 s* |
| MP4 export | ~80 s |

\* On Groq's free plan (8K tokens/min), quick repeated commands can wait 5–25 s for the rate limit. The paid plan removes this.

## Known limits / next

- Export is most of the upload-to-MP4 time. Options: a faster render machine, rendering at a lower scale, or an ffmpeg/ASS fast path for simple styles.
- No undo yet. You can say "free ko normal karo" or pick an emotion from the list instead.
- Emotion labels are weakest on sarcasm.
- Only tested on synthetic voices so far (see the [benchmark report](docs/benchmark-report.md)).
