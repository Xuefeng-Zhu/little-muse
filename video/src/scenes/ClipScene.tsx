import React from "react";
import {AbsoluteFill, spring, useCurrentFrame, useVideoConfig} from "remotion";
import {IPhoneFrame, Clip} from "../components/Devices";
import {Callout} from "../components/Chip";
import {BODY, HEADLINE, INK} from "../theme";

export type ClipSceneProps = {
  title: string;
  sub?: string;
  callouts: {text: string; at: number}[];
  clip: Clip;
  side?: "right" | "left";
};

export const ClipScene: React.FC<ClipSceneProps> = ({title, sub, callouts, clip, side = "right"}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const entered = spring({frame: frame - 3, fps, config: {damping: 14}});
  const head = spring({frame: frame - 1, fps, config: {damping: 12}});
  const textLeft = side === "right" ? 90 : 1010;
  const phoneStyle = side === "right" ? {right: 150} : {left: 150};
  return (
    <AbsoluteFill>
      <div style={{position: "absolute", left: textLeft, top: 110, maxWidth: 800}}>
        <div style={{fontFamily: HEADLINE, fontWeight: 900, fontSize: 88, lineHeight: 1.05, color: INK, transform: `scale(${head})`, transformOrigin: "left top"}}>
          {title}
        </div>
        {sub ? (
          <div style={{marginTop: 22, fontFamily: BODY, fontSize: 40, color: "#5B6170", opacity: head}}>{sub}</div>
        ) : null}
        <div style={{marginTop: 40, display: "flex", flexDirection: "column", gap: 26}}>
          {callouts.map((c) => (
            <Callout key={c.text} text={c.text} at={c.at} />
          ))}
        </div>
      </div>
      <div style={{position: "absolute", ...phoneStyle, top: "50%", transform: `translateY(-50%) scale(${entered})`, borderRadius: 76, boxShadow: "0 30px 90px rgba(8,102,255,0.22)"}}>
        <IPhoneFrame src="chat/m-chat-final.png" width={420} clip={clip} />
      </div>
    </AbsoluteFill>
  );
};

export const SBrowse = () => (
  <ClipScene title="Checks the real web." sub="A real browser, live, while you watch." clip={{src: "rec/browse.mp4", rate: 1.9}}
    callouts={[{text: "Opens a real browser", at: 40}, {text: "Reads prices and stock", at: 220}, {text: "Answers with the source", at: 430}]} />
);
export const SAttach = () => (
  <ClipScene side="left" title="Reads what you send." sub="PDFs, docs, sheets and audio." clip={{src: "rec/attach.mp4", rate: 1.25}}
    callouts={[{text: "Drop in the daycare PDF", at: 40}, {text: "Ask in plain words", at: 170}, {text: "Gets the dates right", at: 300}]} />
);
export const SArtifact = () => (
  <ClipScene title="Makes real documents." sub="PDF, Word, Excel, slides and pages." clip={{src: "rec/artifact.mp4", rate: 1.35}}
    callouts={[{text: "A packing list in seconds", at: 40}, {text: "Saved to your Library", at: 250}]} />
);
export const SInbox = () => (
  <ClipScene side="left" title="Its own email address." sub="Forward anything to little-muse-lin@agentmail.to" clip={{src: "rec/inbox.mp4"}}
    callouts={[{text: "Forwarded mail lands here", at: 40}, {text: "Turns it into a reminder", at: 170}]} />
);
