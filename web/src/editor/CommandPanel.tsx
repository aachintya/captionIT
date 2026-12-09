// Type or speak an edit ("free ko yellow karo"). Shows the conversation with the edit agent,
// including its "which one?" questions, which can be answered by tapping an option.
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { allWords, type CaptionDoc, type ThisLine } from "@captionit/shared";
import { sendCommand, sendVoice, type CommandResult, type History } from "../api";
import { formatSeconds } from "./time";
import { useMicrophone } from "./useMicrophone";

interface ChatItem {
  who: "you" | "ai";
  text: string;
  options?: string[]; // answers to tap when the AI asked a question
  meta?: string; // e.g. "heard in 0.9s · edited in 0.6s"
}

interface CommandPanelProps {
  id: string;
  doc: CaptionDoc;
  onDoc: (doc?: CaptionDoc) => void;
  /** What "is line ko angry karo" refers to (see thisLine in shared/src/lines.ts). */
  thisLine?: ThisLine;
}

export function CommandPanel({ id, doc, onDoc, thisLine }: CommandPanelProps) {
  const currentLineId = thisLine?.line.id;
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const chat = useChat();
  const mic = useMicrophone();
  // When the AI asked a question, the next command is sent along with that exchange so it has context.
  const [clarification, setClarification] = useState<History>([]);

  const captionsReady = doc.stages.transcript === "done";
  const suggestions = useMemo(() => buildSuggestions(doc), [doc]);

  // ----- Sending commands -----

  function showResult(command: string, result: CommandResult) {
    onDoc(result.doc);

    const askedQuestion = Boolean(result.question);
    chat.add({
      who: "ai",
      text: (result.reply || "Done.") + describeSkipped(result),
      options: askedQuestion ? result.options : undefined,
      meta: describeTimings(result),
    });

    if (askedQuestion) {
      setClarification([
        { role: "user", content: command },
        { role: "assistant", content: result.question! },
      ]);
    } else {
      setClarification([]);
    }
  }

  async function submitTyped(command: string) {
    command = command.trim();
    if (!command || pending) return;

    setText("");
    chat.add({ who: "you", text: command });
    setPending(true);
    try {
      const result = await sendCommand(id, command, clarification, currentLineId);
      showResult(command, result);
    } catch (e) {
      chat.addError(e);
    } finally {
      setPending(false);
    }
  }

  async function submitSpoken(audio: Blob) {
    setPending(true);
    try {
      const result = await sendVoice(id, audio, clarification, currentLineId);
      chat.add({ who: "you", text: result.heard ? `🎙 ${result.heard}` : "🎙 (nothing heard)" });
      if (result.heard) showResult(result.heard, result);
    } catch (e) {
      chat.addError(e);
    } finally {
      setPending(false);
    }
  }

  // ----- Speaking commands: tap the mic to start, tap again to stop and send -----

  async function startListening() {
    const result = await mic.start();
    if (result === "refused") chat.add({ who: "ai", text: "Microphone access was blocked. Type the command instead." });
  }

  async function stopAndSend() {
    const audio = await mic.stop();
    if (audio) submitSpoken(audio); // null: the editor closed while stopping, so nothing is sent
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    submitTyped(text);
  }

  // ----- Rendering -----

  let placeholder = 'e.g. "free ko yellow karo"';
  if (!captionsReady) placeholder = "Waiting for captions…";
  else if (mic.recording) placeholder = "Listening… tap ■ to stop";

  // While a command is working, the mic can still stop a recording but not start a new one.
  const micDisabled = !captionsReady || mic.busy || (pending && !mic.recording);
  const sendDisabled = !captionsReady || pending || !text.trim();
  const showSuggestions = chat.items.length === 0;

  return (
    <div className="panel command">
      <h2>Tell it what to change</h2>

      <div className="chat" ref={chat.logRef}>
        {showSuggestions && (
          <>
            <p className="hint">Type or speak in Hinglish or English. Try one:</p>
            <div className="chips">
              {suggestions.map((s) => (
                <button key={s} disabled={!captionsReady} onClick={() => submitTyped(s)}>
                  {s}
                </button>
              ))}
            </div>
          </>
        )}

        {chat.items.map((message, i) => (
          <ChatMessage
            key={i}
            message={message}
            // Only the latest question's answers are clickable.
            optionsEnabled={!pending && i === chat.items.length - 1}
            onPickOption={submitTyped}
          />
        ))}

        {pending && (
          <div className="msg ai">
            <i className="spin" /> working…
          </div>
        )}
      </div>

      <form className="input" onSubmit={handleSubmit}>
        <button
          type="button"
          className={mic.recording ? "mic on" : "mic"}
          onClick={mic.recording ? stopAndSend : startListening}
          disabled={micDisabled}
          title="Speak a command"
        >
          {mic.recording ? "■" : "🎙"}
        </button>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={placeholder}
          disabled={!captionsReady || mic.recording}
        />
        <button className="primary" disabled={sendDisabled}>
          Send
        </button>
      </form>

      {captionsReady && <p className="this-line">{describeThisLine(doc, thisLine)}</p>}
    </div>
  );
}

/** Tells the creator which line "is line" will change before they say it. */
function describeThisLine(doc: CaptionDoc, thisLine?: ThisLine): string {
  if (!thisLine) return '"is line" = no line yet: play or click a line first';

  const number = doc.lines.indexOf(thisLine.line) + 1;
  if (thisLine.onScreen) return `"is line" = line ${number}`;
  return `"is line" = line ${number} (last shown; nothing on screen in this pause)`;
}

// ---------- One chat message ----------

interface ChatMessageProps {
  message: ChatItem;
  optionsEnabled: boolean;
  onPickOption: (option: string) => void;
}

function ChatMessage({ message, optionsEnabled, onPickOption }: ChatMessageProps) {
  const hasOptions = Boolean(message.options?.length);
  return (
    <div className={`msg ${message.who}`}>
      <div>{message.text}</div>
      {hasOptions && (
        <div className="chips">
          {message.options!.map((option) => (
            <button key={option} disabled={!optionsEnabled} onClick={() => onPickOption(option)}>
              {option}
            </button>
          ))}
        </div>
      )}
      {message.meta && <small>{message.meta}</small>}
    </div>
  );
}

// ---------- Chat log ----------

/** The list of messages, kept scrolled to the newest one. */
function useChat() {
  const [items, setItems] = useState<ChatItem[]>([]);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const log = logRef.current;
    log?.scrollTo({ top: log.scrollHeight, behavior: "smooth" });
  }, [items]);

  function add(item: ChatItem) {
    setItems((current) => [...current, item]);
  }

  function addError(e: unknown) {
    add({ who: "ai", text: `Error: ${(e as Error).message}` });
  }

  return { items, logRef, add, addError };
}

// ---------- Text helpers ----------

/** "heard in 0.9s · edited in 0.6s", leaving out whichever wasn't measured. */
function describeTimings(result: CommandResult): string {
  const parts: string[] = [];
  if (result.sttMs !== undefined) parts.push(`heard in ${formatSeconds(result.sttMs)}`);
  if (result.ms !== undefined) parts.push(`edited in ${formatSeconds(result.ms)}`);
  return parts.join(" · ");
}

/** Note shown when some changes were skipped because the user had set those values earlier. */
function describeSkipped(result: CommandResult): string {
  const count = result.skipped?.length ?? 0;
  if (count === 0) return "";
  const items = count === 1 ? "item" : "items";
  return ` (kept your earlier choice for ${count} ${items})`;
}

/** Example commands, starting with the most emphasised word in this video. */
function buildSuggestions(doc: CaptionDoc): string[] {
  const byEmphasis = [...allWords(doc)].sort((a, b) => {
    const emphasisDiff = (b.prosody?.emphasis ?? 0) - (a.prosody?.emphasis ?? 0);
    if (emphasisDiff !== 0) return emphasisDiff;
    return b.text.length - a.text.length; // tie-break: longer words make clearer examples
  });

  const suggestions = ["last line ko angry karo", "captions upar le jao", "saari lines calm kar do"];
  const topWord = byEmphasis[0];
  if (topWord) suggestions.unshift(`"${topWord.text}" ko yellow karo`);
  return suggestions;
}
