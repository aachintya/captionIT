// One voice edit from start to finish, replayed: the command, what captionIT did, and the same
// moment of the reel before and after. The edit was made by the real edit agent when the demo
// was exported (see server/src/scripts/export-demo.ts); here it's replayed, not run live.
import { useEffect, useRef } from "react";
import { Player, type PlayerRef } from "@remotion/player";
import { CaptionedVideo } from "@captionit/shared/composition";
import { DEMO_DOC, DURATION_FRAMES, EDITED_DOC, EDITED_WORD, FPS, MOMENT, VOICE_EDIT, usePlayerState } from "./demo";

const BEFORE = { doc: DEMO_DOC };
const AFTER = { doc: EDITED_DOC };

export function VoiceEditReplay() {
  const before = useRef<PlayerRef>(null);
  const after = useRef<PlayerRef>(null);
  const section = useRef<HTMLElement>(null);
  const { frame, playing } = usePlayerState(after);

  function replay() {
    for (const p of [before, after]) {
      p.current?.seekTo(MOMENT.from);
      p.current?.play();
    }
  }

  function pause() {
    before.current?.pause();
    after.current?.pause();
  }

  // Starts the replay when the section scrolls into view, and stops it when it leaves.
  useEffect(() => {
    const el = section.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => (entry.isIntersecting ? replay() : pause()), { threshold: 0.5 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Where the replay is: before the word, on it, or after.
  const t = frame / FPS;
  // Lit while the word is on screen on its own (at least 0.45s, see performance.ts).
  const onWord = t >= EDITED_WORD.start - 0.03 && t < Math.max(EDITED_WORD.end, EDITED_WORD.start + 0.45) + 0.05;
  const progress = (frame - MOMENT.from) / (MOMENT.to - MOMENT.from);
  const wordAt = (EDITED_WORD.start * FPS - MOMENT.from) / (MOMENT.to - MOMENT.from);

  return (
    <section className="voice" id="voice-edits" ref={section} aria-labelledby="voice-title">
      <div className="voice-head">
        <span className="badge">● Demo replay</span>
        <h2 id="voice-title">Say the change. See it land.</h2>
        <p>A recorded edit on the reel above, replayed exactly as captionIT made it.</p>
      </div>

      <ol className="voice-flow">
        <li className="said">
          <span className="who">You say</span>
          <q>{VOICE_EDIT.command}</q>
          <small>“make free big, on its own”</small>
        </li>
        <li className="did">
          <span className="who">captionIT</span>
          <span>{VOICE_EDIT.reply}</span>
        </li>
      </ol>

      <div className="compare">
        <Clip label="Before" playerRef={before} props={BEFORE} />
        <Clip label="After" playerRef={after} props={AFTER} highlight={onWord} />
      </div>

      <div className="moment">
        <button className="btn primary" onClick={replay}>
          ↺ Replay the moment
        </button>
        {playing && (
          <button className="btn ghost" onClick={pause}>
            Pause
          </button>
        )}
        <div className="moment-bar" aria-hidden>
          <div className="fill" style={{ width: `${Math.min(1, Math.max(0, progress)) * 100}%` }} />
          <div className="mark" style={{ left: `${wordAt * 100}%` }}>
            “{EDITED_WORD.text}” {EDITED_WORD.start.toFixed(1)}s
          </div>
        </div>
      </div>
    </section>
  );
}

interface ClipProps {
  label: string;
  playerRef: React.RefObject<PlayerRef | null>;
  props: { doc: typeof DEMO_DOC };
  highlight?: boolean;
}

function Clip({ label, playerRef, props, highlight }: ClipProps) {
  return (
    <figure className={highlight ? "clip lit" : "clip"}>
      <Player
        ref={playerRef}
        component={CaptionedVideo}
        inputProps={props}
        durationInFrames={DURATION_FRAMES}
        fps={FPS}
        compositionWidth={DEMO_DOC.video.width}
        compositionHeight={DEMO_DOC.video.height}
        style={{ width: "100%", aspectRatio: `${DEMO_DOC.video.width} / ${DEMO_DOC.video.height}` }}
        inFrame={MOMENT.from}
        outFrame={MOMENT.to}
        initiallyMuted
        loop
        acknowledgeRemotionLicense
      />
      <figcaption>{label}</figcaption>
    </figure>
  );
}
