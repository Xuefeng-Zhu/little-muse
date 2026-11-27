import React from "react";
import {interpolate, spring, useCurrentFrame, useVideoConfig} from "remotion";
import {BLUE, BODY, INK} from "../theme";

export const CaptionChip: React.FC<{text: string; at?: number}> = ({text, at = 4}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const pop = spring({frame: frame - at, fps, config: {damping: 13}});
  return (
    <div
      style={{
        position: "absolute",
        bottom: 80,
        left: "50%",
        transform: `translateX(-50%) scale(${pop})`,
        backgroundColor: INK,
        color: "#fff",
        padding: "18px 34px",
        borderRadius: 999,
        fontFamily: BODY,
        fontWeight: 700,
        fontSize: 38,
        whiteSpace: "nowrap",
        boxShadow: "0 12px 30px rgba(31,36,48,0.25)",
      }}
    >
      {text}
    </div>
  );
};

export const Callout: React.FC<{text: string; at: number; style?: React.CSSProperties}> = ({
  text,
  at,
  style,
}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const pop = spring({frame: frame - at, fps, config: {damping: 12, stiffness: 170}});
  const opacity = interpolate(frame, [at, at + 12], [0, 1], {extrapolateLeft: "clamp", extrapolateRight: "clamp"});
  return (
    <div
      style={{
        opacity,
        transform: `scale(${pop})`,
        backgroundColor: "#fff",
        color: INK,
        padding: "22px 30px",
        borderRadius: 28,
        fontFamily: BODY,
        fontWeight: 800,
        fontSize: 42,
        boxShadow: "0 18px 40px rgba(31,36,48,0.22)",
        border: `4px solid ${BLUE}`,
        ...style,
      }}
    >
      {text}
    </div>
  );
};

const SPARK_COLORS = ["#FFB3C7", "#FFD166", "#8EC5FF", "#B8E6CF", "#D9CBFF"];

// Drawn SVG shapes (never emoji): 4-point sparkle stars, hearts and dots.
// Positions keep >=80px clearance from every scene's text zones
// (S1 title/sub + Boone circle, S9 character row + title/tagline/credit).
const SPARK_POS = [
  {x: 110, y: 110},
  {x: 300, y: 880},
  {x: 1780, y: 110},
  {x: 1790, y: 850},
  {x: 120, y: 920},
  {x: 1700, y: 640},
  {x: 260, y: 620},
  {x: 1600, y: 860},
  {x: 90, y: 470},
  {x: 1250, y: 950},
];

const SparkShape: React.FC<{kind: number; color: string; size: number}> = ({kind, color, size}) => {
  const path =
    kind === 0
      ? "M12 1 L15 9 L23 12 L15 15 L12 23 L9 15 L1 12 L9 9 Z"
      : "M12 21C7 16.5 2 13 2 8.5A4.5 4.5 0 0 1 12 6a4.5 4.5 0 0 1 10 2.5c0 4.5-5 8-10 12.5z";
  if (kind === 2) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="8" fill={color} />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24">
      <path d={path} fill={color} />
    </svg>
  );
};

export const Sparkles: React.FC<{count?: number}> = ({count = 8}) => {
  const frame = useCurrentFrame();
  return (
    <>
      {Array.from({length: count}).map((_, i) => {
        const p = SPARK_POS[i % SPARK_POS.length];
        const s = 30 + ((i * 17) % 20);
        const bob = Math.sin(frame * 0.05 + i * 1.3) * 12;
        const spin = i % 3 === 2 ? 0 : frame * 0.8 + i * 45;
        const o = 0.45 + 0.45 * Math.abs(Math.sin(frame * 0.04 + i));
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: p.x,
              top: p.y + bob,
              width: s,
              height: s,
              transform: `rotate(${spin}deg)`,
              opacity: o,
            }}
          >
            <SparkShape kind={i % 3} color={SPARK_COLORS[i % SPARK_COLORS.length]} size={s} />
          </div>
        );
      })}
    </>
  );
};
