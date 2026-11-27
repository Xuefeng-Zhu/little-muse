import React from "react";
import {AbsoluteFill, spring, useCurrentFrame, useVideoConfig} from "remotion";
import {CaptionChip} from "../components/Chip";
import {BODY, HEADLINE, INK, pastel} from "../theme";

const CARDS = [
  {label: "Daycare invoice", rot: -8, x: 350, y: 280},
  {label: "Peanut allergy alert", rot: 6, x: 1200, y: 270},
  {label: "Soccer cancelled", rot: -5, x: 430, y: 560},
  {label: "Grocery list", rot: 7, x: 1240, y: 540},
  {label: "Birthday next week", rot: -4, x: 830, y: 740},
];

export const S2Problem: React.FC = () => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const head = spring({frame: frame - 2, fps, config: {damping: 12}});
  return (
    <AbsoluteFill>
      <div style={{position: "absolute", top: 80, left: 0, right: 0, textAlign: "center"}}>
        <div
          style={{fontFamily: HEADLINE, fontWeight: 900, fontSize: 92, color: INK, transform: `scale(${head})`}}
        >
          Family life has a lot of tabs.
        </div>
      </div>
      {CARDS.map((c, i) => {
        const pop = spring({frame: frame - 22 - i * 26, fps, config: {damping: 10, stiffness: 120}});
        const sway = Math.sin(frame * 0.05 + i * 1.4) * 12;
        const wob = Math.sin(frame * 0.04 + i) * 3;
        return (
          <div
            key={c.label}
            style={{
              position: "absolute",
              left: c.x + sway,
              top: c.y,
              transform: `scale(${pop}) rotate(${c.rot + wob}deg)`,
              backgroundColor: "#fff",
              borderRadius: 30,
              padding: "30px 40px",
              fontFamily: BODY,
              fontWeight: 700,
              fontSize: 46,
              color: INK,
              boxShadow: "0 18px 40px rgba(31,36,48,0.18)",
              border: `5px solid ${pastel(i)}`,
              display: "flex",
              alignItems: "center",
              gap: 18,
            }}
          >
            <span
              style={{
                width: 26,
                height: 26,
                borderRadius: "50%",
                backgroundColor: pastel(i),
                flexShrink: 0,
              }}
            />
            {c.label}
          </div>
        );
      })}
      <CaptionChip text="…and none of them agree" at={180} />
    </AbsoluteFill>
  );
};
