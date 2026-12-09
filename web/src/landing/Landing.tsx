// The landing page ("/"): what captionIT does, shown on a real reel, before anyone uploads.
//   Header       logo and Upload
//   Hero         headline, Upload and Try the demo, and the interactive reel beside them
//   Voice edit   one recorded voice edit, before and after (a demo replay)
//   Upload       the drop zone, for people who scrolled to the end
// Uploading uses the same flow as before (useUpload), then opens the editor.
import { useRef } from "react";
import { loadFont as loadDisplay } from "@remotion/google-fonts/BricolageGrotesque";
import { loadFont as loadBody } from "@remotion/google-fonts/DMSans";
import { UploadDrop, useUpload } from "../Upload";
import { HeroDemo, type HeroDemoHandle } from "./HeroDemo";
import { VoiceEditReplay } from "./VoiceEditReplay";
import "./landing.css";

loadDisplay("normal", { weights: ["700", "800"], subsets: ["latin"] });
loadBody("normal", { weights: ["400", "500", "700"], subsets: ["latin"] });

export function Landing({ onUploaded }: { onUploaded: (id: string) => void }) {
  const upload = useUpload(onUploaded);
  const demo = useRef<HeroDemoHandle>(null);

  function tryDemo() {
    document.getElementById("demo")?.scrollIntoView({ behavior: "smooth", block: "center" });
    demo.current?.start();
  }

  return (
    <div className="landing">
      {upload.input}
      <header className="l-top">
        <span className="l-logo">
          caption<b>IT</b>
        </span>
        <button className="btn small primary" onClick={upload.open} disabled={upload.uploading}>
          Upload a reel
        </button>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">Hinglish captions for reels</p>
          <h1>
            Captions that hear <em>how</em> you say it.
          </h1>
          <p className="lede">
            Upload a reel. Get Roman Hinglish captions where stressed words pop and every line moves with your
            mood. Change anything by just saying it.
          </p>
          <div className="cta">
            <button className="btn primary big" onClick={upload.open} disabled={upload.uploading}>
              {upload.uploading ? `Uploading… ${Math.round(upload.progress! * 100)}%` : "Upload a reel"}
            </button>
            <button className="btn ghost big" onClick={tryDemo}>
              ▶ Try the demo
            </button>
          </div>
          {upload.error && <p className="l-error">{upload.error}</p>}
          <p className="fine">MP4 or MOV, up to 3 minutes · Hinglish, Hindi or English</p>
        </div>

        <HeroDemo ref={demo} />
      </section>

      <VoiceEditReplay />

      <section className="steps" id="how-it-works">
        <h2>Three steps, no timeline</h2>
        <ol>
          <li>
            <b>Upload</b>
            <span>Captions in seconds, in Roman Hinglish.</span>
          </li>
          <li>
            <b>Say what to change</b>
            <span>“last line angry karo”, “captions upar”.</span>
          </li>
          <li>
            <b>Export</b>
            <span>A ready-to-post MP4, exactly like the preview.</span>
          </li>
        </ol>
        <UploadDrop upload={upload} />
      </section>
    </div>
  );
}
