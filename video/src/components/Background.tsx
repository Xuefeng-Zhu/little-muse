import {AbsoluteFill, useCurrentFrame} from "remotion";
import {CREAM, pastel} from "../theme";
import React from "react";

export const Background: React.FC = () => {
  const frame = useCurrentFrame();
  const blobs = [
    {x: 180, y: 140, r: 300, i: 0, drift: 0.35},
    {x: 1740, y: 120, r: 340, i: 1, drift: -0.28},
    {x: 1650, y: 940, r: 360, i: 2, drift: 0.22},
    {x: 220, y: 900, r: 320, i: 4, drift: -0.3},
    {x: 960, y: 560, r: 420, i: 3, drift: 0.12},
  ];
  return (
    <AbsoluteFill style={{backgroundColor: CREAM}}>
      {blobs.map((b, k) => (
        <div
          key={k}
          style={{
            position: "absolute",
            left: b.x - b.r + Math.sin(frame * 0.01 * b.drift + k) * 40,
            top: b.y - b.r + Math.cos(frame * 0.012 * b.drift + k * 1.7) * 30,
            width: b.r * 2,
            height: b.r * 2,
            borderRadius: "50%",
            backgroundColor: pastel(b.i),
            opacity: 0.5,
          }}
        />
      ))}
    </AbsoluteFill>
  );
};
