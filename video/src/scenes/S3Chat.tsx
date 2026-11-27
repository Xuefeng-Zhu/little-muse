import React from "react";
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from "remotion";
import {IPhoneFrame} from "../components/Devices";
import {Callout} from "../components/Chip";
import {BLUE, BODY, HEADLINE, INK} from "../theme";

const CALLOUTS = [
  {text: "Remembers what matters", at: 60},
  {text: "Saves what you teach it", at: 240},
  {text: "Asks before it sends", at: 430},
];

export const S3Chat: React.FC = () => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const entered = spring({frame: frame - 3, fps, config: {damping: 14}});
  const head = spring({frame: frame - 1, fps, config: {damping: 12}});
  // Scroll the tall chat screenshot inside the phone, top -> bottom.
  const scroll = interpolate(frame, [0, 616], [0, 1], {extrapolateLeft: "clamp", extrapolateRight: "clamp"});
  // Soft glow highlight pulses as each caption chip pops.
  const pulse = (at: number) =>
    interpolate(frame, [at, at + 20, at + 50], [0, 0.55, 0.45], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
  const glow = Math.max(pulse(60), pulse(240), pulse(430));
  const costOpacity = interpolate(frame, [430, 470], [0, 1], {extrapolateLeft: "clamp", extrapolateRight: "clamp"});
  const costPop = spring({frame: frame - 430, fps, config: {damping: 11}});
  return (
    <AbsoluteFill>
      <div style={{position: "absolute", left: 90, top: 96, maxWidth: 760}}>
        <div style={{fontFamily: HEADLINE, fontWeight: 900, fontSize: 96, color: INK, transform: `scale(${head})`}}>
          Ask anything.
        </div>
        <div style={{marginTop: 36, display: "flex", flexDirection: "column", gap: 26}}>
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
          borderRadius: 76,
          boxShadow: `0 0 90px rgba(8,102,255,${0.15 + glow})`,
        }}
      >
        <IPhoneFrame src="chat/m-chat-final.png" width={420} scroll={scroll} />
      </div>
      <div
        style={{
          position: "absolute",
          left: 90,
          bottom: 96,
          opacity: costOpacity,
          transform: `scale(${costPop})`,
          backgroundColor: "#fff",
          borderRadius: 24,
          padding: "18px 26px",
          boxShadow: "0 16px 36px rgba(31,36,48,0.2)",
          fontFamily: BODY,
          display: "flex",
          alignItems: "center",
          gap: 16,
        }}
      >
        <span
          style={{
            backgroundColor: BLUE,
            color: "#fff",
            fontWeight: 800,
            fontSize: 30,
            padding: "8px 16px",
            borderRadius: 999,
          }}
        >
          Muse Ember
        </span>
        <span style={{fontWeight: 800, fontSize: 38, color: INK}}>$0.0001</span>
        <span style={{fontSize: 30, color: "#5A6375"}}>per message</span>
      </div>
    </AbsoluteFill>
  );
};
