import React from 'react';
import { G, Rect, Path } from 'react-native-svg';

/** The artwork's own square coordinate space. */
const VIEWBOX = 512;

/** Foot of the pole, in artwork coordinates — what gets placed at (x, y). */
const ANCHOR_X = 77.6;
const ANCHOR_Y = VIEWBOX;

interface Props {
  /** Where the foot of the pole lands, in the parent `Svg`'s coordinates. */
  x: number;
  y: number;
  /** Height in those same coordinates. The flag is square. */
  size?: number;
  fill?: string;
  testID?: string;
}

/**
 * A checkered flag, drawn as a group rather than its own `Svg` so it can be
 * placed and scaled inside a parent chart without a nested viewport.
 */
export default function CheckeredFlag({
  x,
  y,
  size = 24,
  fill = '#000000',
  testID,
}: Props) {
  const scale = size / VIEWBOX;

  return (
    <G
      testID={testID}
      transform={`translate(${x - ANCHOR_X * scale} ${y - ANCHOR_Y * scale}) scale(${scale})`}
    >
      <Rect
        x="277.421"
        y="105.59"
        fill={fill}
        width="84.408"
        height="84.428"
      />
      <Path
        fill={fill}
        d="M110.086,0H92.15H45.162v512h64.924V296.207h356.752v-15.562V0H110.086z M435.734,190.019h-73.905v75.08 h-84.408v-75.08h-84.42v75.08h-69.752v-75.08h69.752V105.59h-69.752V31.108h69.752v74.482h84.42V31.108h84.408v74.482h73.905 V190.019z"
      />
    </G>
  );
}
