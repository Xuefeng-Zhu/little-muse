import React from "react";
import {AbsoluteFill, Audio, Sequence, interpolate, staticFile, useCurrentFrame} from "remotion";
import {Background} from "./components/Background";
import {S1ColdOpen} from "./scenes/S1ColdOpen";
import {S2Problem} from "./scenes/S2Problem";
import {S3Chat} from "./scenes/S3Chat";
import {S4Crew} from "./scenes/S4Crew";
import {S5WorksForYou} from "./scenes/S5WorksForYou";
import {S6Montage} from "./scenes/S6Montage";
import {S7Desktop} from "./scenes/S7Desktop";
import {S8Ember} from "./scenes/S8Ember";
import {S9Outro} from "./scenes/S9Outro";

export const FPS = 30;
export const DURATION = 3696;

// Scene boundaries (bars of ~56 frames @129 BPM, from the storyboard):
// 0:00-0:08 / 0:08-0:18 / 0:18-0:38 / 0:38-0:52 / 0:52-1:08 / 1:08-1:22 / 1:22-1:36 / 1:36-1:50 / 1:50-2:03
const BOUNDS = [0, 224, 504, 1120, 1568, 2016, 2464, 2856, 3304, 3696];

const SCENES = [S1ColdOpen, S2Problem, S3Chat, S4Crew, S5WorksForYou, S6Montage, S7Desktop, S8Ember, S9Outro];

export const LittleMuseDemo: React.FC = () => {
  const frame = useCurrentFrame();
  const volume = interpolate(
    frame,
    [0, 15, DURATION - 90, DURATION - 1],
    [0, 0.9, 0.9, 0],
    {extrapolateLeft: "clamp", extrapolateRight: "clamp"}
  );
  return (
    <AbsoluteFill>
      <Background />
      {SCENES.map((Scene, i) => (
        <Sequence key={i} from={BOUNDS[i]} durationInFrames={BOUNDS[i + 1] - BOUNDS[i]}>
          <Scene />
        </Sequence>
      ))}
      <Audio src={staticFile("music.mp3")} volume={volume} />
    </AbsoluteFill>
  );
};
