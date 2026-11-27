import React from "react";
import {Img, OffthreadVideo, Sequence, staticFile} from "remotion";

export type Clip = {src: string; startFrom?: number; rate?: number; from?: number};

const ClipView: React.FC<{clip: Clip}> = ({clip}) => (
  <Sequence from={clip.from ?? 0} layout="none">
    <OffthreadVideo src={staticFile(clip.src)} startFrom={clip.startFrom ?? 0} playbackRate={clip.rate ?? 1} muted style={{width: "100%", height: "100%", objectFit: "cover"}} />
  </Sequence>
);

export const IPhoneFrame: React.FC<{
  src: string;
  width?: number;
  panY?: number;
  // 0..1: scroll the (zoomed) screenshot vertically inside the screen.
  scroll?: number;
  clip?: Clip;
}> = ({src, width = 330, panY = 0, scroll, clip}) => {
  // Screenshots are 390x844 @3x = 1170x2532, so height = width * 2532/1170.
  const height = Math.round(width * 2.165);
  return (
    <div
      style={{
        width: width + 26,
        height: height + 26 + 18,
        backgroundColor: "#181C24",
        borderRadius: 66,
        padding: 13,
        boxShadow: "0 30px 60px rgba(31,36,48,0.28)",
        position: "relative",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: 13,
          left: "50%",
          transform: "translateX(-50%)",
          width: 84,
          height: 20,
          backgroundColor: "#181C24",
          borderRadius: 16,
          zIndex: 3,
        }}
      />
      <div
        style={{
          width: "100%",
          height: "100%",
          borderRadius: 52,
          overflow: "hidden",
          backgroundColor: "#fff",
          position: "relative",
        }}
      >
        {clip ? <ClipView clip={clip} /> : <Img
          src={staticFile(src)}
          style={
            scroll !== undefined
              ? {
                  position: "absolute",
                  left: 0,
                  top: 0,
                  width: "100%",
                  height: "auto",
                  // scale 1.10 gives ~91px of vertical overflow at width 420;
                  // translate (pre-scale coords) scrolls top -> bottom of the thread.
                  transform: `scale(1.1) translateY(${-scroll * 80}px)`,
                  transformOrigin: "top center",
                }
              : {
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  objectPosition: `center ${50 + panY}%`,
                  transform: `translateY(${panY * 0.4}px)`,
                }
          }
        />}
      </div>
    </div>
  );
};

export const LaptopFrame: React.FC<{src: string; width?: number; clip?: Clip}> = ({src, width = 1180, clip}) => {
  // Screen height from the inner width (padding 18x2 + border 2x2 = 40).
  const height = Math.round((width - 40) * (900 / 1440));
  return (
    <div style={{width, filter: "drop-shadow(0 30px 60px rgba(31,36,48,0.28))"}}>
      <div
        style={{
          width: "100%",
          height: height + 18,
          backgroundColor: "#E8E4DE",
          borderRadius: "22px 22px 10px 10px",
          padding: "18px 18px 0",
          border: "2px solid #C9C2B8",
        }}
      >
        <div style={{width: "100%", height: height, borderRadius: 8, overflow: "hidden"}}>
          {clip ? <ClipView clip={clip} /> : <Img src={staticFile(src)} style={{width: "100%", height: "100%", objectFit: "cover"}} />}
        </div>
      </div>
      <div
        style={{
          width: "108%",
          marginLeft: "-4%",
          height: 20,
          backgroundColor: "#D8D2C9",
          borderRadius: "0 0 18px 18px",
          border: "2px solid #C9C2B8",
          borderTop: "none",
        }}
      />
    </div>
  );
};
