import React from "react";
import {AbsoluteFill, spring, useCurrentFrame, useVideoConfig} from "remotion";
import {Character, CharId} from "../components/Character";
import {Sparkles} from "../components/Chip";
import {BLUE, BODY, HEADLINE, INK} from "../theme";

const CREW: CharId[] = ["boone", "cactus", "dino", "cat", "bot", "cloud"];

export const S9Outro: React.FC = () => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const title = spring({frame: frame - 30, fps, config: {damping: 11}});
  const tag = spring({frame: frame - 74, fps, config: {damping: 12}});
  const credit = spring({frame: frame - 150, fps, config: {damping: 12}});
  return (
    <AbsoluteFill>
      <Sparkles count={10} />
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: 120,
          display: "flex",
          flexDirection: "row",
          justifyContent: "center",
          gap: 30,
        }}
      >
        {CREW.map((ch, i) => (
          <Character key={ch} ch={ch} state="happy" size={210} popAt={4 + i * 9} hop seed={i} />
        ))}
      </div>
      <div style={{position: "absolute", top: 430, left: 0, right: 0, textAlign: "center"}}>
        <div
          style={{
            fontFamily: HEADLINE,
            fontWeight: 900,
            fontSize: 128,
            color: INK,
            transform: `scale(${title})`,
          }}
        >
          Little <span style={{color: BLUE}}>Muse</span>
        </div>
        <div
          style={{
            fontFamily: BODY,
            fontWeight: 700,
            fontSize: 54,
            color: "#5A6375",
            marginTop: 16,
            transform: `scale(${tag})`,
          }}
        >
          A tiny helper for big family days.
        </div>
        <div
          style={{
            fontFamily: BODY,
            fontWeight: 700,
            fontSize: 36,
            color: "#8A93A3",
            marginTop: 34,
            transform: `scale(${credit})`,
          }}
        >
          Built for the Meta Muse Ember Hackathon
        </div>
      </div>
    </AbsoluteFill>
  );
};
