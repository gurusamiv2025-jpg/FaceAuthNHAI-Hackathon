/**
 * FaceOverlay
 * Renders a bounding box around the detected face using SVG.
 */

import React, { useEffect, useRef } from 'react';
import { StyleSheet, Animated } from 'react-native';
import Svg, { Rect, Circle } from 'react-native-svg';
import { BoundingBox } from '../types';

interface Props {
  boundingBox: BoundingBox;
  color?: string;
}

export const FaceOverlay: React.FC<Props> = ({ boundingBox, color = '#4CAF50' }) => {
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(opacity, {
      toValue: 1,
      duration: 150,
      useNativeDriver: true,
    }).start();
  }, []);

  const { x, y, width, height } = boundingBox;

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity }]}>
      <Svg style={StyleSheet.absoluteFill}>
        {/* Face bounding rectangle */}
        <Rect
          x={x}
          y={y}
          width={width}
          height={height}
          stroke={color}
          strokeWidth={2.5}
          fill="none"
          strokeDasharray="8,4"
          rx={8}
        />
        {/* Corner accents */}
        {[
          [x, y], [x + width, y], [x, y + height], [x + width, y + height],
        ].map(([cx, cy], i) => (
          <Circle key={i} cx={cx} cy={cy} r={5} fill={color} />
        ))}
      </Svg>
    </Animated.View>
  );
};
