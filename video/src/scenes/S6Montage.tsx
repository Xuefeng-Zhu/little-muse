import React from "react";
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from "remotion";
import {IPhoneFrame} from "../components/Devices";
import {BODY, HEADLINE, INK} from "../theme";

const PAGES = [
  {src: "shots/m-home.png", label: "Your day at a glance", sub: "Home", at: 6},
  {src: "shots/m-discover-ideas.png", label: "Ideas it noticed", sub: "Discover · Ideas", at: 150},
  {src: "shots/m-goals.png", label: "Swap your Muse anytime", sub: "Six characters, or your own photo", at: 294},
];

export const S6Montage: React.FC = () => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const idx = frame < 148 ? 0 : frame < 296 ? 1 : 2;
  const page = PAGES[idx];
  const entered = spring({frame: frame - page.at, fps, config: {damping: 13}});
  const labelPop = spring({frame: frame - page.at - 10, fps, config: {damping: 12}});
  const local = frame - page.at;
  const zoom = interpolate(local, [0, 148], [1, 1.12], {extrapolateLeft: "clamp", extrapolateRight: "clamp"});
  return (
    <AbsoluteFill>
      <div style={{position: "absolute", left: 90, top: 110, maxWidth: 820}}>
        <div
          style={{
            fontFamily: HEADLINE,
            fontWeight: 900,
            fontSize: 96,
            color: INK,
            transform: `scale(${labelPop})`,
          }}
        >
          {page.label}
        </div>
        <div style={{fontFamily: BODY, fontWeight: 700, fontSize: 44, color: "#5A6375", marginTop: 12}}>
          {page.sub}
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          right: 210,
          top: "50%",
          transform: `translateY(-50%) scale(${entered})`,
        }}
      >
        <div style={{transform: `scale(${zoom})`}}>
          <IPhoneFrame src={page.src} width={420} clip={idx === 2 ? {src: "rec/avatar.mp4", from: 296, startFrom: 60, rate: 1.7} : {src: "rec/scroll.mp4", rate: 1.5}} />
        </div>
      </div>
    </AbsoluteFill>
  );
};
