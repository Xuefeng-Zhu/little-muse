import React from "react";
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from "remotion";
import {Character, CHAR_NAMES, CharId, CharState} from "../components/Character";
import {CaptionChip} from "../components/Chip";
import {HEADLINE, INK} from "../theme";

const CREW: CharId[] = ["boone", "cactus", "dino", "cat", "bot", "cloud"];
const STATES: {state: CharState; label: string}[] = [
  {state: "idle", label: "napping away"},
  {state: "thinking", label: "figuring it out"},
  {state: "working", label: "working on a tiny laptop"},
  {state: "happy", label: "happy and dancing"},
];

export const S4Crew: React.FC = () => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const head = spring({frame: frame - 2, fps, config: {damping: 12}});
  const half = frame < 224;
  return (
    <AbsoluteFill>
      <div style={{position: "absolute", top: 84, left: 0, right: 0, textAlign: "center"}}>
        <div style={{fontFamily: HEADLINE, fontWeight: 900, fontSize: 88, color: INK, transform: `scale(${head})`}}>
          Pick your Muse.
        </div>
        <div style={{fontSize: 44, fontWeight: 700, color: "#5A6375", marginTop: 6, fontFamily: "Inter, sans-serif"}}>
          {half ? "It reacts to what it's doing." : "Four moods, one little helper."}
        </div>
      </div>
      {half ? (
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: 330,
            display: "flex",
            flexDirection: "row",
            justifyContent: "center",
            gap: 34,
          }}
        >
          {CREW.map((ch, i) => {
            const at = 14 + i * 18;
            const state: CharState = frame > at + 60 ? "happy" : "idle";
            return (
              <div key={ch} style={{display: "flex", flexDirection: "column", alignItems: "center", gap: 10}}>
                <Character ch={ch} state={state} size={220} popAt={at} hop={state === "happy"} seed={i} />
                <div
                  style={{
                    fontFamily: "Inter, sans-serif",
                    fontWeight: 800,
                    fontSize: 36,
                    color: INK,
                    opacity: interpolate(frame, [at, at + 14], [0, 1], {
                      extrapolateLeft: "clamp",
                      extrapolateRight: "clamp",
                    }),
                  }}
                >
                  {CHAR_NAMES[ch]}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: 330,
            display: "flex",
            flexDirection: "row",
            justifyContent: "center",
            gap: 48,
          }}
        >
          {STATES.map((s, i) => {
            const at = 230 + i * 40;
            return (
              <div key={s.state} style={{display: "flex", flexDirection: "column", alignItems: "center", gap: 14}}>
                <Character ch="boone" state={s.state} size={270} popAt={at} hop={s.state === "happy"} seed={i} />
                <div
                  style={{
                    fontFamily: "Inter, sans-serif",
                    fontWeight: 800,
                    fontSize: 34,
                    color: INK,
                    opacity: interpolate(frame, [at, at + 14], [0, 1], {
                      extrapolateLeft: "clamp",
                      extrapolateRight: "clamp",
                    }),
                    maxWidth: 320,
                    textAlign: "center",
                  }}
                >
                  {s.label}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <CaptionChip text={half ? "Six little helpers, one family" : "Boone, in four moods"} at={4} />
    </AbsoluteFill>
  );
};
