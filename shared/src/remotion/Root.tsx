import React from "react";
import { Composition } from "remotion";
import { CaptionedVideo, type CaptionedVideoProps } from "./CaptionedVideo";
import { DEFAULT_STYLE, type CaptionDoc } from "../types";

export const COMPOSITION_ID = "Captioned";

const placeholder: CaptionDoc = {
  version: 0,
  video: { src: "", width: 1080, height: 1920, fps: 30, duration: 1 },
  lines: [],
  style: DEFAULT_STYLE,
  stages: { transcript: "pending", prosody: "pending", emotion: "pending" },
};

export const Root: React.FC = () => (
  <Composition
    id={COMPOSITION_ID}
    component={CaptionedVideo}
    defaultProps={{ doc: placeholder } as CaptionedVideoProps}
    width={1080}
    height={1920}
    fps={30}
    durationInFrames={30}
    // The real size, frame rate and length come from the uploaded video.
    calculateMetadata={({ props }) => {
      const v = (props as CaptionedVideoProps).doc.video;
      return {
        width: v.width,
        height: v.height,
        fps: v.fps,
        durationInFrames: Math.max(1, Math.round(v.duration * v.fps)),
      };
    }}
  />
);
