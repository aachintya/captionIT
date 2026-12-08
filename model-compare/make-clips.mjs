#!/usr/bin/env node
// Makes synthetic Hinglish test reels with Gemini text-to-speech, so we have clips with a
// known-correct transcript (no copyright issues, exact word error rates).
//
//   node make-clips.mjs              makes every clip in SCRIPTS that doesn't exist yet
//   node make-clips.mjs --force      remakes them all
//
// For each clip it writes clips/<name>.mp4 (black 9:16 video + speech) and clips/<name>.txt
// (the correct Roman Hinglish transcript). Real creator reels will still sound different:
// treat these as a first check, not the final word.

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
loadEnv(path.join(here, ".env"));

const TTS_MODELS = ["gemini-3.8-flash-tts", "gemini-3.1-flash-tts-preview", "gemini-2.5-flash-preview-tts"];

// `say` is what the voice reads: Hindi in Devanagari so it's pronounced naturally, English as is.
// `reference` is the same words in Roman Hinglish, which is what we want the captions to show.
const SCRIPTS = [
  {
    name: "deal-excited",
    voice: "Puck",
    style: "Read this fast and excited, like an Indian Instagram creator announcing a deal",
    music: false,
    say: "भाई लोग, आज का deal सुन के आपका दिमाग घूम जाएगा। ये wireless earbuds normally तीन हज़ार के आते हैं, but आज, सिर्फ आज, ये आपको मिल रहे हैं बिल्कुल आधे price में। और wait, delivery भी free है! मैंने खुद एक हफ्ते use किए हैं, battery full day चलती है और bass तो एकदम solid है। Gym में, metro में, कहीं भी लगाओ, गाने का मज़ा double हो जाएगा। लेकिन ध्यान रखना, stock बहुत limited है, कल तक सब खत्म हो जाएगा। तो जल्दी करो, link bio में है, अभी order करो और comment में बताओ कि आपको कौनसा color चाहिए। और हाँ, video को share करना मत भूलना अपने दोस्तों के साथ।",
    reference: "bhai log, aaj ka deal sun ke aapka dimaag ghoom jayega. ye wireless earbuds normally teen hazaar ke aate hain, but aaj, sirf aaj, ye aapko mil rahe hain bilkul aadhe price mein. aur wait, delivery bhi free hai! maine khud ek hafte use kiye hain, battery full day chalti hai aur bass to ekdum solid hai. gym mein, metro mein, kahin bhi lagao, gaane ka mazaa double ho jayega. lekin dhyan rakhna, stock bahut limited hai, kal tak sab khatam ho jayega. to jaldi karo, link bio mein hai, abhi order karo aur comment mein batao ki aapko kaunsa color chahiye. aur haan, video ko share karna mat bhoolna apne doston ke saath.",
  },
  {
    name: "cooking-music",
    voice: "Kore",
    style: "Read this in a calm, warm, friendly tone, like an Indian cooking creator",
    music: true,
    say: "नमस्ते दोस्तों, आज हम बनाएंगे एकदम simple masala maggi, जो सिर्फ दस minute में ready हो जाती है। सबसे पहले एक pan में थोड़ा सा butter गरम करो। फिर इसमें प्याज़ और हरी मिर्च डाल के दो minute तक भूनो। अब टमाटर डालो और थोड़ा सा नमक। जब टमाटर soft हो जाए, तो दो cup पानी डालो और उबाल आने दो। अब maggi और masala दोनों डाल दो। बस तीन minute पकाओ और बीच बीच में चलाते रहो। Last में थोड़ा सा cheese और धनिया ऊपर से डालो। और हो गई आपकी गरमा गरम maggi ready। Try करना और मुझे बताना कैसी बनी।",
    reference: "namaste doston, aaj hum banayenge ekdum simple masala maggi, jo sirf das minute mein ready ho jati hai. sabse pehle ek pan mein thoda sa butter garam karo. phir isme pyaaz aur hari mirch daal ke do minute tak bhuno. ab tamatar daalo aur thoda sa namak. jab tamatar soft ho jaye, to do cup paani daalo aur ubaal aane do. ab maggi aur masala dono daal do. bas teen minute pakao aur beech beech mein chalate raho. last mein thoda sa cheese aur dhaniya upar se daalo. aur ho gayi aapki garma garam maggi ready. try karna aur mujhe batana kaisi bani.",
  },
  {
    name: "rant-english",
    voice: "Fenrir",
    style: "Read this as an angry, frustrated rant by an Indian creator",
    music: false,
    say: "Okay, I need to talk about this because I am honestly so frustrated right now. I ordered a phone online, paid the full amount, and what did I get? एक खाली डब्बा। Literally an empty box. मैंने customer care को पांच बार call किया and every single time they just say, sir, we will check and get back to you. कब? कब check करोगे? It has been two weeks. This is not okay! अगर आपके साथ भी ऐसा हुआ है, comment में बताओ, because we need to make some noise about this. And please, unboxing का video ज़रूर बनाओ, वरना proof ही नहीं होगा।",
    reference: "okay, i need to talk about this because i am honestly so frustrated right now. i ordered a phone online, paid the full amount, and what did i get? ek khali dabba. literally an empty box. maine customer care ko paanch baar call kiya and every single time they just say, sir, we will check and get back to you. kab? kab check karoge? it has been two weeks. this is not okay! agar aapke saath bhi aisa hua hai, comment mein batao, because we need to make some noise about this. and please, unboxing ka video zaroor banao, warna proof hi nahi hoga.",
  },
];

const force = process.argv.includes("--force");
const clipsDir = path.join(here, "clips");
const tmpDir = path.join(here, "results", "tmp");
fs.mkdirSync(clipsDir, { recursive: true });
fs.mkdirSync(tmpDir, { recursive: true });

for (const s of SCRIPTS) {
  const mp4 = path.join(clipsDir, `${s.name}.mp4`);
  if (fs.existsSync(mp4) && !force) { console.log(`${s.name}: exists, skipping`); continue; }

  const { pcm, model } = await speak(s);
  const raw = path.join(tmpDir, `${s.name}.pcm`);
  fs.writeFileSync(raw, pcm);
  const voiceWav = path.join(tmpDir, `${s.name}.voice.wav`);
  ffmpeg(["-f", "s16le", "-ar", "24000", "-ac", "1", "-i", raw, voiceWav]);

  let audio = voiceWav;
  if (s.music) {
    // Stand-in for background music: a quiet pulsing chord plus a little noise under the voice.
    audio = path.join(tmpDir, `${s.name}.mixed.wav`);
    const chord = "aevalsrc='(0.12*sin(2*PI*220*t)+0.09*sin(2*PI*277.2*t)+0.09*sin(2*PI*329.6*t))*(0.6+0.4*sin(2*PI*2*t))':s=24000";
    ffmpeg(["-i", voiceWav, "-f", "lavfi", "-i", chord, "-f", "lavfi", "-i", "anoisesrc=c=pink:a=0.03:r=24000",
      "-filter_complex", "[1][2]amix=inputs=2:normalize=0,volume=0.6[bg];[0][bg]amix=inputs=2:duration=first:normalize=0[out]",
      "-map", "[out]", audio]);
  }

  // Black 9:16 video so the file goes through the same video-to-audio step a real reel would.
  ffmpeg(["-i", audio, "-f", "lavfi", "-i", "color=c=black:s=720x1280:r=30", "-shortest",
    "-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", "-b:a", "128k", mp4]);
  fs.writeFileSync(path.join(clipsDir, `${s.name}.txt`), s.reference + "\n");
  const seconds = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", mp4]).toString());
  console.log(`${s.name}: ${seconds.toFixed(1)}s, voice ${s.voice}, ${model}${s.music ? ", with background music" : ""}`);
}

async function speak(s) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set in .env");
  let lastError;
  for (const model of TTS_MODELS) {
    const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        // Gemini's voices reject a separate style instruction, so it goes in front of the text and
        // gets read aloud. trim-clips.mjs cuts that sentence off afterwards.
        contents: [{ parts: [{ text: `${s.style}:\n${s.say}` }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: s.voice } } },
        },
      }),
    });
    if (!resp.ok) {
      lastError = `${model}: HTTP ${resp.status} ${(await resp.text()).replace(/\s+/g, " ").slice(0, 300)}`;
      console.log(`  ${lastError}`);
      continue;
    }
    const data = await resp.json();
    const b64 = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData?.data;
    if (!b64) { lastError = `${model}: no audio in response`; console.log(`  ${lastError}`); continue; }
    return { pcm: Buffer.from(b64, "base64"), model };
  }
  throw new Error(`No TTS model worked. Last error: ${lastError}`);
}

function ffmpeg(args) {
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args]);
}

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && m[2] && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
