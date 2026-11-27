import React from "react";
import {Composition} from "remotion";
import {DURATION, FPS, LittleMuseDemo} from "./LittleMuseDemo";

export const Root: React.FC = () => (
  <Composition
    id="LittleMuseDemo"
    component={LittleMuseDemo}
    durationInFrames={DURATION}
    fps={FPS}
    width={1920}
    height={1080}
  />
);
