import React from "react";
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from "remotion";
import {Character} from "../components/Character";
import {Sparkles} from "../components/Chip";
import {BODY, BLUE, HEADLINE, INK} from "../theme";

export const S1ColdOpen: React.FC = () => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const state = frame < 68 ? "idle" : frame < 118 ? "thinking" : "happy";
  const title = spring({frame: frame - 96, fps, config: {damping: 11}});
  const sub = spring({frame: frame - 122, fps, config: {damping: 12}});
  const ring = interpolate(frame, [66, 118], [0, 1], {extrapolateLeft: "clamp", extrapolateRight: "clamp"});
  const ringBack = frame > 118 ? 1 - interpolate(frame, [118, 160], [0, 1], {extrapolateLeft: "clamp", extrapolateRight: "clamp"}) : 0;
  return (
    <AbsoluteFill>
      <Sparkles count={6} />
      <div style={{position: "absolute", top: 90, left: 0, right: 0, textAlign: "center"}}>
        <div
          style={{
            fontFamily: HEADLINE,
            fontWeight: 900,
            fontSize: 116,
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
            fontSize: 48,
            color: "#5A6375",
            marginTop: 8,
            transform: `scale(${sub})`,
          }}
        >
          your family's tiny helper
        </div>
      </div>
      <div style={{position: "absolute", top: 420, left: "50%", transform: "translateX(-50%)"}}>
        {ring > 0 && ringBack > 0 ? (
          <div
            style={{
              position: "absolute",
              left: "50%",
              top: "50%",
              width: 520 * ring,
              height: 520 * ring,
              marginLeft: -260 * ring,
              marginTop: -260 * ring,
              border: `6px solid ${BLUE}`,
              borderRadius: "50%",
              opacity: 0.5 * ringBack,
            }}
          />
        ) : null}
        <Character ch="boone" state={state} size={360} popAt={4} hop={state === "happy"} />
      </div>
    </AbsoluteFill>
  );
};
