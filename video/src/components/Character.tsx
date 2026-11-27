import React from "react";
import {Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from "remotion";

export type CharId = "boone" | "cactus" | "dino" | "cat" | "bot" | "cloud";
export type CharState = "idle" | "thinking" | "happy" | "working";

export const CHAR_NAMES: Record<CharId, string> = {
  boone: "Boone",
  cactus: "Cactus",
  dino: "Dino",
  cat: "Kitty",
  bot: "Bot",
  cloud: "Cloud",
};

export const Character: React.FC<{
  ch: CharId;
  state: CharState;
  size: number;
  popAt?: number;
  hop?: boolean;
  seed?: number;
}> = ({ch, state, size, popAt = 0, hop = true, seed = 0}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const pop = spring({frame: frame - popAt, fps, config: {damping: 12, stiffness: 160}});
  const bob = hop ? Math.abs(Math.sin((frame + seed * 20) * 0.12)) * size * 0.08 : 0;
  const squash = hop ? 1 + Math.sin((frame + seed * 20) * 0.12) * 0.05 : 1;
  return (
    <div
      style={{
        width: size,
        height: size,
        transform: `scale(${pop}) translateY(${-bob}px) scaleY(${squash})`,
      }}
    >
      <Img
        src={staticFile(`avatars/${ch}-${state}-384.webp`)}
        style={{width: size, height: size, borderRadius: "50%"}}
      />
    </div>
  );
};
