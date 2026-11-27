import React from "react";
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from "remotion";
import {BLUE, BODY, HEADLINE, INK} from "../theme";

const STATS = [
  {big: "Muse Ember", sub: "Every call on Muse Ember", at: 4, mono: false},
  {big: "$0.0003", sub: "a chat turn", at: 120, mono: false},
  {big: "98%", sub: "prompt cache hits", at: 236, mono: false},
  {big: "<$6", sub: "of Ember to build and test it all", at: 352, mono: false},
];

export const S8Ember: React.FC = () => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const idx = Math.min(3, Math.floor(frame / 112));
  const stat = STATS[idx];
  const pop = spring({frame: frame - stat.at, fps, config: {damping: 11, stiffness: 120}});
  const glow = interpolate(frame, [stat.at, stat.at + 40], [0.25, 0.5], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const words = ["Every", "call", "on", "Muse", "Ember"];
  return (
    <AbsoluteFill>
      <div style={{position: "absolute", top: 110, left: 0, right: 0, textAlign: "center"}}>
        <div style={{fontFamily: BODY, fontWeight: 800, fontSize: 40, color: "#5A6375", letterSpacing: 4}}>
          BUILT ON
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          transform: `translate(-50%, -50%) scale(${pop})`,
          textAlign: "center",
          backgroundColor: "#fff",
          borderRadius: 48,
          padding: "60px 90px",
          boxShadow: `0 0 0 ${10}px ${BLUE}, 0 24px 60px rgba(8,102,255,${glow})`,
        }}
      >
        <div
          style={{
            fontFamily: HEADLINE,
            fontWeight: 900,
            fontSize: stat.big.length > 12 ? 96 : 150,
            color: idx === 0 ? BLUE : INK,
            whiteSpace: "nowrap",
          }}
        >
          {stat.big}
        </div>
        <div style={{fontFamily: BODY, fontWeight: 700, fontSize: 52, color: "#5A6375", marginTop: 14}}>
          {idx === 0 ? (
            <span>
              {words.map((w, i) => (
                <span key={i} style={{color: i >= 3 ? BLUE : "#5A6375"}}>
                  {w}{" "}
                </span>
              ))}
            </span>
          ) : (
            stat.sub
          )}
        </div>
      </div>
      <div style={{position: "absolute", bottom: 80, left: 0, right: 0, textAlign: "center"}}>
        <div style={{fontFamily: BODY, fontWeight: 700, fontSize: 34, color: "#8A93A3"}}>
          Visible cost on every answer · hard caps · zero surprises
        </div>
      </div>
    </AbsoluteFill>
  );
};
