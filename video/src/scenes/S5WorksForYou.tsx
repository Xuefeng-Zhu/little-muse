import React from "react";
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from "remotion";
import {IPhoneFrame} from "../components/Devices";
import {Callout} from "../components/Chip";
import {HEADLINE, INK} from "../theme";

const SHOTS = ["shots/m-status-activity.png", "shots/m-status-approvals.png", "shots/m-status-connectors.png"];
const CALLOUTS = [
  {text: "Scheduled tasks, handled", at: 60},
  {text: "Reads the family inbox, asks before it sends", at: 220},
  {text: "Box · Pinecone · Exa · AgentMail · Browserbase · Vocal Bridge", at: 370},
];

export const S5WorksForYou: React.FC = () => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const idx = frame < 150 ? 0 : frame < 300 ? 1 : 2;
  const local = frame < 150 ? frame : frame < 300 ? frame - 150 : frame - 300;
  const fade = interpolate(local, [0, 16], [0.3, 1], {extrapolateLeft: "clamp", extrapolateRight: "clamp"});
  const entered = spring({frame: frame - 2, fps, config: {damping: 14}});
  const head = spring({frame: frame - 1, fps, config: {damping: 12}});
  const zoom = interpolate(frame, [0, 448], [1, 1.12], {extrapolateLeft: "clamp", extrapolateRight: "clamp"});
  return (
    <AbsoluteFill>
      <div style={{position: "absolute", left: 90, top: 96, maxWidth: 780}}>
        <div style={{fontFamily: HEADLINE, fontWeight: 900, fontSize: 92, color: INK, transform: `scale(${head})`}}>
          It works for you.
        </div>
        <div style={{marginTop: 40, display: "flex", flexDirection: "column", gap: 26, maxWidth: 720}}>
          {CALLOUTS.map((c) => (
            <Callout key={c.text} text={c.text} at={c.at} />
          ))}
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          right: 150,
          top: "50%",
          transform: `translateY(-50%) scale(${entered})`,
          opacity: fade,
        }}
      >
        <div style={{transform: `scale(${zoom})`}}>
          <IPhoneFrame src={SHOTS[idx]} width={420} clip={idx === 0 ? {src: "rec/remind.mp4", startFrom: 330} : undefined} />
        </div>
      </div>
    </AbsoluteFill>
  );
};
