// The live preview: the same <CaptionedVideo> component the MP4 export renders.
import { useEffect, useState, type CSSProperties, type RefObject } from "react";
import { Player, type PlayerRef } from "@remotion/player";
import { CaptionedVideo } from "@captionit/shared/composition";
import type { CaptionDoc } from "@captionit/shared";
import type { Project } from "../api";

interface PreviewProps {
  doc: CaptionDoc;
  project: Project;
  playerRef: RefObject<PlayerRef | null>;
}

export function Preview({ doc, project, playerRef }: PreviewProps) {
  const { video } = doc;

  if (!video.src) {
    const message = project.status === "failed" ? "Couldn't process this video" : "Preparing video…";
    return <div className="placeholder">{message}</div>;
  }

  const durationInFrames = Math.max(1, Math.round(video.duration * video.fps));
  const playerStyle: CSSProperties = {
    width: "100%",
    aspectRatio: `${video.width} / ${video.height}`,
  };

  return (
    <Player
      ref={playerRef}
      component={CaptionedVideo}
      inputProps={{ doc }}
      durationInFrames={durationInFrames}
      fps={video.fps}
      compositionWidth={video.width}
      compositionHeight={video.height}
      style={playerStyle}
      controls
      loop
      clickToPlay
      acknowledgeRemotionLicense
    />
  );
}

/** The player's current time in seconds, updated as it plays or seeks. */
export function usePlayerTime(playerRef: RefObject<PlayerRef | null>, video?: CaptionDoc["video"]): number {
  const [frame, setFrame] = useState(0);

  // The player only exists once the video is ready, so re-subscribe when the source changes.
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const onFrame = (e: { detail: { frame: number } }) => setFrame(e.detail.frame);
    player.addEventListener("frameupdate", onFrame);
    return () => player.removeEventListener("frameupdate", onFrame);
  }, [playerRef, video?.src]);

  return video ? frame / video.fps : 0;
}
