"""How each word was said: loudness, pitch, emphasis and elongation.

JSON in (stdin):  {"pcm": "path/to/audio.s16le", "sample_rate": 16000,
                   "lines": [{"id": "l0", "words": [{"id": "w0", "text": "bhai", "start": 0.1, "end": 0.4}, ...]}, ...]}
JSON out (stdout): {"words": [{"id", "loudZ", "pitchZ", "emphasis", "elongated"}], "lines": [{"id", "loudZ", "pitchZ"}]}

Everything is relative to the speaker's own voice in this video (z-scores), so a loud
creator isn't "emphasising" every word. Emphasis also looks at contrast with the rest of
the line, since a stressed word stands out from its neighbours.
"""
import json
import math
import re
import sys

import numpy as np
import parselmouth

# Short Hindi/English function words are rarely the point of a sentence, even when loud.
FUNCTION_WORDS = {
    "hai", "hain", "ho", "ka", "ki", "ke", "ko", "se", "me", "mein", "to", "toh", "na", "ne", "ye", "yeh",
    "wo", "woh", "aur", "bhi", "the", "a", "an", "is", "are", "and", "of", "in", "on", "it", "i", "hi", "tha", "thi",
}
MAX_EMPHASIS_SHARE = 0.2  # at most ~1 in 5 words should look emphasised
THRESHOLD = 0.55  # must match EMPHASIS_THRESHOLD in shared/src/remotion/CaptionedVideo.tsx

FRAME_SECONDS = 0.02  # loudness is measured in 20 ms frames
PITCH_STEP = 0.01  # pitch is tracked every 10 ms
PITCH_FLOOR, PITCH_CEILING = 75.0, 500.0  # Hz, covers most speaking voices

# How much each signal counts towards emphasis: the word against the whole video,
# and the word against the rest of its line.
WEIGHTS = {"loud": 0.35, "pitch": 0.25, "loud_local": 0.25, "pitch_local": 0.15}


def main():
    request = json.load(sys.stdin)
    sample_rate = int(request.get("sample_rate", 16000))
    audio = load_audio(request["pcm"])
    lines = request["lines"]
    words = [word for line in lines for word in line["words"]]
    line_of = {word["id"]: line["id"] for line in lines for word in line["words"]}

    loudness = [word_loudness(audio, sample_rate, word) for word in words]
    pitch = word_pitches(audio, sample_rate, words)
    loud_z = robust_z(loudness)
    pitch_z = robust_z(pitch)

    emphasis = emphasis_scores(words, line_of, loud_z, pitch_z)
    elongated = elongated_words(words)

    out_words = [
        {
            "id": word["id"],
            "loudZ": round(float(nan_to_zero(loud_z[i])), 2),
            "pitchZ": round(float(nan_to_zero(pitch_z[i])), 2),
            "emphasis": round(float(emphasis[i]), 3),
            "elongated": bool(elongated[i]),
        }
        for i, word in enumerate(words)
    ]
    out_lines = line_averages(lines, words, line_of, loud_z, pitch_z)

    json.dump({"words": out_words, "lines": out_lines}, sys.stdout)


# ---------- Measuring ----------

def load_audio(path):
    """16-bit PCM file -> floats between -1 and 1."""
    return np.fromfile(path, dtype="<i2").astype(np.float64) / 32768.0


def word_loudness(audio, sample_rate, word):
    """Peak-ish loudness in dB (90th percentile of 20 ms frames), so trailing silence inside the word doesn't count."""
    frame = int(FRAME_SECONDS * sample_rate)
    start = int(word["start"] * sample_rate)
    end = max(int(word["end"] * sample_rate), start + frame)
    segment = audio[start:end]
    if len(segment) < frame:
        return float("nan")

    frames = segment[: len(segment) // frame * frame].reshape(-1, frame)
    rms = np.sqrt(np.mean(frames ** 2, axis=1))
    return 20 * math.log10(float(np.percentile(rms, 90)) + 1e-9)


def word_pitches(audio, sample_rate, words):
    """Each word's high pitch (90th percentile), in semitones from the speaker's median. NaN if unvoiced."""
    # One pitch track for the whole clip.
    sound = parselmouth.Sound(audio, sampling_frequency=sample_rate)
    track = sound.to_pitch_ac(time_step=PITCH_STEP, pitch_floor=PITCH_FLOOR, pitch_ceiling=PITCH_CEILING)
    f0 = track.selected_array["frequency"]  # 0 where unvoiced
    times = track.xs()

    voiced = f0[f0 > 0]
    reference = float(np.median(voiced)) if len(voiced) else 150.0

    pitches = []
    for word in words:
        in_word = (times >= word["start"]) & (times <= word["end"]) & (f0 > 0)
        if not in_word.any():
            pitches.append(float("nan"))
            continue
        semitones = 12 * np.log2(f0[in_word] / reference)
        pitches.append(float(np.percentile(semitones, 90)))
    return pitches


# ---------- Scoring ----------

def robust_z(values):
    """z-scores using median/MAD so one shout doesn't flatten everything else. NaN stays NaN."""
    v = np.asarray(values, dtype=float)
    ok = ~np.isnan(v)
    if ok.sum() < 3:
        return np.zeros_like(v)

    median = np.median(v[ok])
    mad = np.median(np.abs(v[ok] - median)) * 1.4826  # scaled to match a standard deviation
    scale = mad if mad > 1e-6 else (np.std(v[ok]) or 1.0)
    return (v - median) / scale


def nan_to_zero(x):
    return np.nan_to_num(x, nan=0.0)


def contrast_with_line(z, words, line_of):
    """Each word's z-score minus the average of the other words on its line (0 if there's nothing to compare)."""
    out = np.zeros_like(z)
    for i, word in enumerate(words):
        if np.isnan(z[i]):
            continue
        peers = [
            j for j, other in enumerate(words)
            if j != i and line_of[other["id"]] == line_of[word["id"]] and not np.isnan(z[j])
        ]
        if peers:
            out[i] = z[i] - float(np.mean(z[peers]))
    return out


def emphasis_scores(words, line_of, loud_z, pitch_z):
    """0..1 per word. Above THRESHOLD the caption shows the word as emphasised."""
    score = (
        WEIGHTS["loud"] * nan_to_zero(loud_z)
        + WEIGHTS["pitch"] * nan_to_zero(pitch_z)
        + WEIGHTS["loud_local"] * contrast_with_line(loud_z, words, line_of)
        + WEIGHTS["pitch_local"] * contrast_with_line(pitch_z, words, line_of)
    )
    emphasis = 1 / (1 + np.exp(-(score - 1.0) * 2.5))  # logistic: a score of 1 maps to 0.5

    for i, word in enumerate(words):
        letters = re.sub(r"[^a-z]", "", word["text"].lower())
        if letters in FUNCTION_WORDS or len(letters) <= 2:
            emphasis[i] *= 0.5

    cap_emphasis(emphasis, len(words))
    return emphasis


def cap_emphasis(emphasis, word_count):
    """Keeps emphasis rare: if too many words pass the threshold, squeeze all but the top ones under it."""
    limit = max(1, int(word_count * MAX_EMPHASIS_SHARE))
    by_score = np.argsort(-emphasis)
    for rank, i in enumerate(by_score):
        if rank >= limit and emphasis[i] >= THRESHOLD:
            emphasis[i] = THRESHOLD - 0.05


def syllables(text):
    """Rough syllable count: groups of vowels."""
    return max(1, len(re.findall(r"[aeiouy]+", text.lower())))


def elongated_words(words):
    """A word is elongated if it's spelled stretched ("bhaaai") or said much slower than usual per syllable."""
    seconds_per_syllable = [(w["end"] - w["start"]) / syllables(w["text"]) for w in words]
    typical = float(np.median(seconds_per_syllable)) if seconds_per_syllable else 0.2

    result = []
    for word, per_syllable in zip(words, seconds_per_syllable):
        duration = word["end"] - word["start"]
        stretched_spelling = re.search(r"([aeiou])\1{2,}", word["text"].lower()) is not None
        said_slowly = per_syllable > 2.0 * typical and duration >= 0.38
        result.append(stretched_spelling or said_slowly)
    return result


def line_averages(lines, words, line_of, loud_z, pitch_z):
    """Each line's average loudness and pitch z-score, used by the emotion model."""
    out = []
    for line in lines:
        indexes = [i for i, word in enumerate(words) if line_of[word["id"]] == line["id"]]
        loud = [loud_z[i] for i in indexes if not np.isnan(loud_z[i])]
        pitch = [pitch_z[i] for i in indexes if not np.isnan(pitch_z[i])]
        out.append({
            "id": line["id"],
            "loudZ": round(float(np.mean(loud)) if loud else 0.0, 2),
            "pitchZ": round(float(np.mean(pitch)) if pitch else 0.0, 2),
        })
    return out


if __name__ == "__main__":
    main()
