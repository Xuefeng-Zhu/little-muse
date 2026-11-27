import React from "react";
import {AbsoluteFill, spring, useCurrentFrame, useVideoConfig} from "remotion";
import {LaptopFrame} from "../components/Devices";
import {BLUE, BODY, HEADLINE, INK} from "../theme";

export const S7Desktop: React.FC = () => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const head = spring({frame: frame - 2, fps, config: {damping: 12}});
  const entered = spring({frame: frame - 4, fps, config: {damping: 14}});
  const second = frame > 196;
  const keyPop = spring({frame: frame - 300, fps, config: {damping: 10}});
  return (
    <AbsoluteFill>
      <div style={{position: "absolute", top: 48, left: 0, right: 0, textAlign: "center"}}>
        <div style={{fontFamily: HEADLINE, fontWeight: 900, fontSize: 60, color: INK, transform: `scale(${head})`}}>
          Phone or desktop. Same little helper.
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: 126,
          transform: `translateX(-50%) scale(${entered})`,
        }}
      >
        <LaptopFrame src="shots/d-home.png" width={1500} clip={second ? {src: "rec/desk.mp4", from: 197, startFrom: 20, rate: 1.9} : undefined} />
      </div>
      <div
        style={{
          position: "absolute",
          left: 120,
          bottom: 100,
          backgroundColor: INK,
          color: "#fff",
          borderRadius: 999,
          padding: "18px 34px",
          fontFamily: BODY,
          fontWeight: 700,
          fontSize: 36,
        }}
      >
        {second ? "Jump anywhere with the keyboard" : "Home dashboard, on the big screen"}
      </div>
      <div
        style={{
          position: "absolute",
          right: 120,
          bottom: 110,
          transform: `scale(${keyPop})`,
          backgroundColor: "#fff",
          borderRadius: 20,
          padding: "16px 24px",
          fontFamily: BODY,
          fontWeight: 800,
          fontSize: 36,
          color: INK,
          boxShadow: "0 14px 32px rgba(31,36,48,0.2)",
          display: "flex",
          gap: 12,
          alignItems: "center",
        }}
      >
        <span
          style={{
            backgroundColor: "#EEF1F5",
            border: "2px solid #C9C2B8",
            borderRadius: 10,
            padding: "4px 14px",
          }}
        >
          ⌘
        </span>
        <span
          style={{
            backgroundColor: "#EEF1F5",
            border: "2px solid #C9C2B8",
            borderRadius: 10,
            padding: "4px 14px",
          }}
        >
          K
        </span>
        <span style={{color: BLUE}}>jump anywhere</span>
      </div>
    </AbsoluteFill>
  );
};
