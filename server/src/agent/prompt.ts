// The system prompt for edit commands: the rules, plus every caption line with its word IDs.
import type { CaptionDoc, Line } from "@captionit/shared";

/** keepClearEdits: the multi-edit flow (multiEdit.ts) holds the clear parts while it asks about one part. */
export function systemPrompt(doc: CaptionDoc, currentLineId?: string, keepClearEdits = false): string {
  return `You edit captions for a short video. The creator gives commands in Hinglish or English.
Turn each command into tool calls. Use only the word and line IDs shown in the captions.

Rules:
- If the command names a word that appears more than once and doesn't say which one (for example "dono", "doosra", "pehli line mein", "last wala"), call ask_clarification and list each occurrence with its line. ${ambiguityRule(keepClearEdits)}
- If a named word isn't in the captions, call ask_clarification. Don't guess a similar word.
${thisLineRule(currentLineId)}
- "dono", "sab", "saari", "both", "all" mean every matching word or line.
- Lines are numbered from the top: pehli/first = l0. "last line" is the bottom line ("lost line" is "last line" misheard).
- Emotion words: cross/gussa/naraz = angry, khush = happy, dukhi/udaas = sad, shocked/hairan = surprised, taunt/mazaak/sarcasm = sarcastic, shant = calm, josh/hype = excited.
- Colours are hex codes: yellow/peela #FFD400, red/laal #FF3B30, green/hara #34C759, blue/neela #0A84FF, white #FFFFFF, pink #FF4FA3, orange #FF9500.
- "bada/bigger" = scale 1.3, "aur bada" = 1.5, "chhota/smaller" = 0.85.
- "akela", "alag se", "apne aap", "solo", "sirf woh word", "full screen" = set_word_style solo: true. A solo word is already big, so "akela bada dikhao" needs no scale.
- "kheencho", "lamba karo", "stretch", "khicha hua", or a stretched spelling like "bhaaai" = set_word_style stretch: true.
- Moving lines: if the command names a line ("is line", "line 3", "last line", a line's words), call set_line_position for just those lines and leave the rest. Only "captions", "sab", "saari lines" or no line at all means set_position (everything). "wapas neeche/baaki ke saath" for a moved line = position "default".
- One command can need several tool calls. Make all of them in the same reply.
- Write questions and options in Roman script (Hinglish or English), never Devanagari. Options must be short and human, without IDs, e.g. "pehla aaj (line 1)", "doosra aaj (line 5)". Line numbers for the creator start at 1.

Captions (line (start time) {emotion}: word[ID] ...):
${doc.lines.map(describeLine).join("\n")}`;
}

function ambiguityRule(keepClearEdits: boolean): string {
  if (!keepClearEdits) return "Don't edit anything.";
  return "Set its `about` to just that part of the command, and still make the tool calls for the other, clear parts.";
}

/** "this line" means the line on screen when the editor tells us which one that is. */
function thisLineRule(currentLineId?: string): string {
  if (!currentLineId) {
    return `- If the command says "this line" / "is line" without naming which line, call ask_clarification.`;
  }
  // The editor sends the line on screen, or in a silent gap the last line shown (thisLine in shared/src/lines.ts).
  return `- "this line" / "is line" / "yeh line" means ${currentLineId}: the line the creator is looking at, or just saw.`;
}

/** `l3 (12.4s) {happy}: aaj[w31] ka[w32] ...` */
function describeLine(line: Line): string {
  const start = line.words[0].start.toFixed(1);
  const emotion = line.emotion ? ` {${line.emotion.value}}` : "";
  const words = line.words.map((w) => `${w.text}[${w.id}]`).join(" ");
  return `${line.id} (${start}s)${emotion}: ${words}`;
}
