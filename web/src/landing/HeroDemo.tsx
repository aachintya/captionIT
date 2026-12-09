// The hero's interactive reel: the app's first pass or the hand-edited version, play/pause,
// three caption presets and an emotion toggle, all drawn by the same renderer the editor and the
// MP4 export use. Switching any of them only changes the captions, so playback keeps its place.
import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Player, type PlayerRef } from "@remotion/player";
import { CaptionedVideo } from "@captionit/shared/composition";
import { lineOnScreen, lineStart, PRESETS } from "@captionit/shared";
import { DEMO_DOC, DURATION_FRAMES, FPS, VERSIONS, demoDoc, usePlayerState, type VersionId } from "./demo";

export interface HeroDemoHandle {
  /** "Try the demo": from the top, with sound. */
  start: () => void;
}

export const HeroDemo = forwardRef<HeroDemoHandle>(function HeroDemo(_props, handle) {
  const player = useRef<PlayerRef>(null);
  const { playing, frame, muted } = usePlayerState(player);
  // Opens on the edited version; the app's first pass is one tap away.
  const [versionId, setVersionId] = useState<VersionId>("edited");
  const version = VERSIONS.find((v) => v.id === versionId)!;
  const [presetId, setPresetId] = useState<string>(version.preset);
  const [emotion, setEmotion] = useState(true);
  const doc = useMemo(() => demoDoc(presetId, emotion, version.base), [presetId, emotion, version]);

  function pickVersion(id: VersionId) {
    setVersionId(id);
    setPresetId(VERSIONS.find((v) => v.id === id)!.preset); // each version with the look it was made with
  }
  const inputProps = useMemo(() => ({ doc }), [doc]);

  useImperativeHandle(handle, () => ({
    start() {
      player.current?.seekTo(0);
      player.current?.unmute();
      player.current?.play();
    },
  }));

  // The line on screen (or the last one shown), for "replay this line".
  const t = frame / FPS;
  const line = lineOnScreen(DEMO_DOC.lines, t) ?? [...DEMO_DOC.lines].reverse().find((l) => lineStart(l) <= t);

  function replayLine() {
    if (!line) return;
    player.current?.seekTo(Math.max(0, Math.floor((lineStart(line) - 0.25) * FPS)));
    player.current?.play();
  }

  function toggleEmotion() {
    setEmotion((on) => !on);
    replayLine(); // same line again, so the difference is easy to see
  }

  return (
    <div className="demo-card" id="demo">
      <div className="phone">
        <Player
          ref={player}
          component={CaptionedVideo}
          inputProps={inputProps}
          durationInFrames={DURATION_FRAMES}
          fps={FPS}
          compositionWidth={DEMO_DOC.video.width}
          compositionHeight={DEMO_DOC.video.height}
          style={{ width: "100%", aspectRatio: `${DEMO_DOC.video.width} / ${DEMO_DOC.video.height}` }}
          autoPlay
          initiallyMuted
          loop
          clickToPlay
          acknowledgeRemotionLicense
        />
        <button
          className="sound"
          onClick={() => (muted ? player.current?.unmute() : player.current?.mute())}
          aria-label={muted ? "Turn sound on" : "Turn sound off"}
        >
          {muted ? "🔇 Sound off" : "🔊 Sound on"}
        </button>
      </div>

      <div className="demo-controls">
        <div className="ctl-row">
          <button className="round" onClick={() => player.current?.toggle()} aria-label={playing ? "Pause" : "Play"}>
            {playing ? "❚❚" : "▶"}
          </button>
          <div className="scrub" aria-hidden>
            <div style={{ width: `${(frame / DURATION_FRAMES) * 100}%` }} />
          </div>
          <span className="clock">{t.toFixed(1)}s</span>
        </div>

        <div className="ctl-group" role="radiogroup" aria-label="Version">
          <span className="ctl-label">Version</span>
          <div className="pills">
            {VERSIONS.map((v) => (
              <button
                key={v.id}
                role="radio"
                aria-checked={versionId === v.id}
                className={versionId === v.id ? "pill on" : "pill"}
                onClick={() => pickVersion(v.id)}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>

        <div className="ctl-group" role="radiogroup" aria-label="Caption preset">
          <span className="ctl-label">Preset</span>
          <div className="pills">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                role="radio"
                aria-checked={presetId === p.id}
                className={presetId === p.id ? "pill on" : "pill"}
                onClick={() => setPresetId(p.id)}
                title={p.description}
              >
                {p.name}
              </button>
            ))}
          </div>
        </div>

        <div className="ctl-group">
          <span className="ctl-label">Emotion</span>
          <div className="pills">
            <button role="switch" aria-checked={emotion} className={emotion ? "switch on" : "switch"} onClick={toggleEmotion}>
              <i />
              {emotion ? "On" : "Off"}
            </button>
            <button className="pill ghost" onClick={replayLine}>
              ↺ Replay line
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});
