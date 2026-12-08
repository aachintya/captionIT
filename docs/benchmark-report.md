# Model benchmark report

How we picked the speech-to-text model (Sarvam `saaras:v4`) and the language model for edits and emotions (`gpt-oss-120b` on Groq). All of the scripts, test data and saved outputs are in [`model-compare/`](../model-compare). The runs were done on 2026-12-08.

## Read this first: what is real and what isn't

| | Kind | Where it comes from |
|---|---|---|
| Audio clips | **Synthetic** | Gemini text-to-speech voices reading scripts we wrote ([`make-clips.mjs`](../model-compare/make-clips.mjs)). No real creator reels were scored. |
| Reference transcripts | Written by us | The script each voice read, in Roman Hinglish (`clips/*.txt`) |
| Captions for the edit test | **Synthetic** | 6 hand-written caption lines ([`captions.json`](../model-compare/captions.json)) |
| Emotion test lines | **Synthetic** | 8 hand-written lines with made-up loudness and pitch numbers ([`emotion-cases.json`](../model-compare/emotion-cases.json)) |
| Scores and response times | **Measured** | Saved runs in `model-compare/results/` |
| Costs | **Estimates** | List prices checked on 2026-12-08 and an assumed token count (see [Costs](#costs-estimates)). No bill was measured. |

Each model ran **once** per test. With only 17 commands, a single different answer moves a score by about 6 points, so treat small gaps as noise.

## What we tested

### 1. Speech to text

- **Clips:** 3 synthetic reels of 31–37 s and 103–114 words each.
  - `deal-excited`: a fast Hinglish product deal.
  - `cooking-music`: a Hinglish recipe with a synthetic music bed (a chord and some noise) mixed under the voice.
  - `rant-english`: an angry rant, mostly English.
  - There was also a 6 s, 17-word sanity check (`test-tts.wav`).
- **Engines:**
  - Sarvam `saaras:v4` in translit mode, with the language set to `hi-IN` or `unknown`.
  - Groq Whisper `large-v3` and `large-v3-turbo`, with a Hinglish prompt.
- **Scoring:**
  - **WER** (word error rate) against the reference after normalising common Roman-Hinglish spelling variants (`yeh`=`ye`, `bahot`=`bahut`, …). **Strict WER** counts every spelling difference.
  - The script also reports the share of words written in Devanagari (captions must be Roman script) and the share of words with timestamps.

### 2. Edit commands and emotion labels

- **Edit commands:** 17 commands in Hinglish and English against 6 caption lines ([`edit-cases.json`](../model-compare/edit-cases.json)). Every model got the same prompt and tools.
  - 13 commands should produce a specific edit, such as "paisa ko red karo" or "saari lines calm kar do".
  - 4 commands should make the model ask instead of editing:
    - "free" appears twice;
    - "offer" appears twice;
    - "is line" with no line given;
    - a word that isn't in the captions.
- **Emotion labels:** 8 lines, each with a set of accepted emotions. For example, `excited` and `happy` are both accepted for "1 lakh followers cross kar liye!!".
- **Scoring** ([`compare.mjs`](../model-compare/compare.mjs) `scoreEdit`):
  - A command passes only if the model makes exactly the expected edits, with no missing or extra ones.
  - Word and line IDs must match exactly.
  - Colours are matched by hue, so any yellow counts as yellow.
  - "Bigger" must have a scale above 1.
  - An "ask" command passes only if the model asks **and** makes no edit.
- **Models:**
  - Groq: `gpt-oss-20b`, `gpt-oss-120b`.
  - OpenAI: `gpt-5-nano`, `gpt-5-mini`, `gpt-5.4-mini`, `gpt-5.4-nano`, `gpt-6-luna`, `gpt-6.1-terra`, `gpt-6-sol`, `gpt-6.1-sol`, `gpt-6.2-sol`.
  - Google: `gemini-3.5-flash-lite`, `gemini-3.6-flash`, `gemini-3.8-flash`.

## Results

### Speech to text (synthetic clips)

| Clip | Sarvam `hi-IN` | Sarvam `unknown` | Whisper large-v3 | Whisper turbo |
|---|---|---|---|---|
| deal-excited | **4%** WER (5% strict), 2.5 s | 4% (5%), 2.0 s | 100%: **98% of words in Devanagari** | 99%: 72% Devanagari |
| cooking-music (with music) | **3%** (4%), 2.5 s | 6% (10%), 1.6 s | 134%: 98% Devanagari | 100%: 100% Devanagari |
| rant-english | **3%** (3%), 2.1 s | 3% (3%), 1.7 s | 13% (14%) | 15% (16%) |

Every engine returned word timestamps for 100% of words. Source: `results/transcripts/summary.json` and `results/transcripts/<clip>/compare.md`.

### Edit commands and emotion (synthetic captions, 1 run each)

| Model | Edits right | Asked when it should | Emotions | Median / p90 response | Est. ₹ per reel | Source |
|---|---|---|---|---|---|---|
| **gpt-oss-120b** (Groq) | 16/17 | **4/4** | 7/8 | **0.76 s / 1.9 s** | **~₹0.62** | JSON |
| gpt-oss-20b (Groq) | 13/17 | 3/4 | 7/8 | 0.55 s / 0.95 s | ~₹0.32 | JSON |
| gpt-6.2-sol | **17/17** | 4/4 | 8/8 | 2.6 s / 5.3 s | ~₹5–7 | JSON |
| gpt-6.1-terra | 17/17 | 4/4 | 8/8 | ~2.0 s | not priced | log only |
| gpt-5-mini | 16/17 | 4/4 | 8/8 | 2.5 s / 3.7 s | ~₹0.94 | JSON |
| gpt-5-nano | 15/17 | 4/4 | 8/8 | 1.9 s / 2.8 s | ~₹0.19 | JSON |
| gpt-5.4-mini | 14/17 | 2/4 | 8/8 | ~1.3 s | not priced | log only |
| gpt-6-luna | 12/17 | **1/4** | 8/8 | 1.4 s / 2.1 s | ~₹0.28 | JSON |
| gemini-3.6-flash | 15/15 answered\* | 3/3\* | 8/8 | ~2.1 s (one 69 s outlier) | ~₹4.20 from 2027 | log only |
| gemini-3.5-flash-lite | 15/16 answered\* | 2/3\* | 8/8 | ~4.1 s | ~₹1.16 | log only |

\* Gemini got 503 "high demand" or network errors on 1–2 commands, which are left out here. `gemini-3.8-flash` failed 15 of its 17 commands with 503s and took up to 4.5 min when it did answer, so it isn't scored.

The following were **not scored**:
- `gpt-6-sol` and `gpt-6.1-sol` rejected tools plus `reasoning_effort` on the chat-completions endpoint (HTTP 400), and we didn't re-run them on the Responses API.
- `gpt-5.4-nano` was stopped partway, with 4 of 8 answered commands right.

"JSON" means the full answers are saved in `results/2026-12-08T*.json`. "Log only" means the run was stopped before the JSON was written, so the numbers come from `results/run1-*.log`.

## Why Sarvam

1. **Roman script.** Whisper wrote Hindi speech in Devanagari: 98% of words on `deal-excited`, even with a Hinglish prompt. Our captions and the edit commands work on Roman Hinglish, so that output is unusable without another transliteration step.
2. **Accuracy on code-mixed speech.** Sarvam's WER was 3–4% on all three clips, including the one with background music. Whisper's best result was 13% on the mostly-English rant.
3. **Word timestamps.** Sarvam returns a timestamp for every word, which the emphasis and timing need.
4. **Speed is fine.** It took about 2–2.5 s per 30 s request. The app sends chunks in parallel, so a 68 s reel shows captions in about 1.5 s.

Tradeoffs:
- Sarvam's REST API accepts at most 30 s per request. The app cuts the audio at quiet points to stay under that, and joins the chunks back together.
- Whisper turbo costs less (Groq lists $0.04/hr). Sarvam costs about ₹0.49 per minute of audio.

## Why gpt-oss-120b

The choice was speed and cost for a demo, with a path to fine-tuning. It was not the top score.

- **It answers fastest among the accurate models.** Its median of 0.76 s is about 3× faster than gpt-5-mini or gpt-6.2-sol, and edits are a back-and-forth conversation.
- **It asked every time it should (4/4).** Asking "which free?" matters more than raw edit accuracy, because a wrong silent edit is worse than a question.
- **It's cheap:** about ₹0.62 per reel, against about ₹5–7 for gpt-6.2-sol.
- **It's open weights,** so it can be fine-tuned on real creator commands later.
- **Its one miss is handled in code.** It did only the first half of a two-part command, and the app now runs a second round for that case (see below).

gpt-6.2-sol and gpt-6.1-terra were the only models with 17/17. If edit accuracy matters more than latency and cost, gpt-6.2-sol is the better pick. The app would need to call it through OpenAI's Responses API.

## Failures worth discussing

These are actual outputs from the saved runs.

1. **Only half of a two-part command was done (gpt-oss-120b, gpt-6-luna, gpt-oss-20b).**
   - Command: "dono free yellow karo aur last line angry".
   - gpt-oss-120b coloured both "free"s but never set the emotion.
   - **What we did:** the app's agent shows the model its tool results and runs a second round when the command has a joining word (`aur`, `and`, `phir`, …) or a call failed (`server/src/agent/index.ts`). A similar command ("last line angry kar do aur captions top pe") worked end to end in the app.
2. **The neighbouring word got picked (gpt-5-nano, gpt-5-mini).**
   - Command: "dono free ko yellow karo".
   - Both models styled `w6` ("hai") instead of `w5` ("free"), one word off.
   - **What we did:** the model now also sends `word_text` ("free"). The code checks each ID against it and moves the edit to the matching word on the same line (`resolveWords` in `server/src/agent/tools.ts`).
3. **A missing word was edited instead of asked about (gpt-6-luna).**
   - Command: "discount ko yellow karo" ("discount" isn't in the captions).
   - Output: `set_word_style({"word_ids":[""], "color":"#FFD400"})`.
   - **What we did:** every tool call is now checked against a schema before it reaches the edit code, and unknown IDs are rejected with an error the model sees.
4. **It edited when it should have asked (gpt-6-luna, gpt-5.4-mini, gemini-3.5-flash-lite).**
   - Command: "free ko yellow karo", where "free" appears twice.
   - These models just picked one or both. Luna asked correctly only 1 time in 4, which ruled it out despite its speed and price.
5. **Asking when the answer was clear (gpt-5.4-nano, gpt-oss-20b).**
   - Command: "pehli line mein free ko yellow karo".
   - Both models asked "which free?" even though only one "free" is on line 1. This is the opposite failure, and it costs the creator an extra step.
6. **Hinglish direction words (gpt-oss-20b).**
   - Command: "captions upar le jao" ("move captions up").
   - Output: `set_position("bottom")`.
7. **Sarcasm (gpt-oss-120b, gpt-oss-20b).**
   - Line: "haan haan bilkul, tumse better koi nahi jaanta", spoken with mild loudness and raised pitch.
   - Both models labelled it `happy`, not `sarcastic`. Sarcasm is still the weakest emotion.
8. **Sarvam's own mistakes.** These were mostly spelling variants (`ekdum`→`ekdam`, `kaunsa`→`kaun sa`), plus a few real word errors:
   - "ek khali dabba" became "**A** khali dabba".
   - "unboxing **ka** video" became "unboxing. Video": a dropped word plus a false sentence break, which can also change where a caption line splits.
9. **Reliability, not quality (Gemini).**
   - gemini-3.8-flash returned 503 "high demand" on 15 of 17 calls on the free tier.
   - gemini-3.6-flash had one 69 s response.
   - When a model times out, the creator gets no answer at all.

## Costs (estimates)

These are not measured bills. Each is an estimate per reel: emotion labels plus 2 edit commands, assuming about **5,000 input and 800 output tokens per call**, at **₹90 per US dollar**.

List prices per million tokens (input / output), checked on 2026-12-08:

| Model | Input / output per 1M tokens |
|---|---|
| gpt-oss-120b | $0.33 / $0.71 |
| gpt-oss-20b | $0.17 / $0.36 |
| gpt-5-nano | $0.05 / $0.40 |
| gpt-6-luna | $0.10 / $0.50 |
| gpt-5-mini | $0.25 / $2.00 |
| gpt-6.2-sol | $2 / $10 |
| gemini-3.5-flash-lite | $0.30 / $2.50 |
| gemini-3.6 / 3.8 flash | $1.50 / $7.50 from 1 Jan 2027 |

Sarvam speech to text is ₹0.49 per minute of audio, billed per second.

The 5,000-token prompt is a deliberate overestimate, sized for a 60 s reel with about 25 caption lines. The benchmark's 6-line captions used only about 850 tokens per call (15,361 tokens over 18 calls for gpt-oss-120b). The free Groq plan's limit of 8,000 tokens per minute is a bigger practical limit than cost: quick repeated commands can wait 5–25 s.

## Limits of this benchmark

- **Synthetic voices only.** Real reels have different accents, crosstalk, music and slang. The results show which models fail, not how well they will do on real creators.
- **Small set, one run.** With 17 commands, 8 emotion lines and 3 clips, there are no confidence intervals. Answers also vary from run to run. In the app on 2026-12-09, "aaj ko bold karo" ("aaj" appears 3 times) asked "which aaj?" in 2 of 3 tries, and once bolded all three. A single run can't show that.
- **Short test captions.** The edit test used 6 caption lines, while a real reel has 20–30. Picking the wrong one of repeated words is likely harder at real length.
- **Hand-made numbers.** The emotion test's loudness and pitch values were written by hand, not measured from audio.
- **Behaviour checked in the app, not scored here:** a word repeated 3 times ("aaj"), "cross" meaning angry, voice commands, and "is line" using the line on screen. These were checked by hand during development and are not part of these scores.

## Reproduce

You need Node 22+ and ffmpeg. Put your own keys in `model-compare/.env` (copy `.env.example`): `SARVAM_API_KEY` and `GROQ_API_KEY`, plus `OPENAI_API_KEY` and `GEMINI_API_KEY` for those models.

```bash
cd model-compare
cp .env.example .env
```

Check the scoring with no API calls (fake answers, should give 17/17 and 0/17):

```bash
node compare.mjs --mock
```

Speech to text on the saved clips (writes `results/transcripts/`):

```bash
node transcribe.mjs clips/deal-excited.mp4 clips/cooking-music.mp4 clips/rant-english.mp4
```

Edit commands and emotion labels, one run, as in this report:

```bash
node compare.mjs --models gpt-oss-120b,gpt-oss-20b --runs 1
```

Every model in `models.json`, 3 runs each (slow on free tiers):

```bash
node compare.mjs
```

The clips are already in `clips/`. `node make-clips.mjs --force` regenerates them with Gemini TTS, but the voices will come out slightly different, so WER can change.
