/**
 * LivenessChallengeUI
 * Shows animated instruction + progress bar for the active liveness challenge.
 */

import React, { useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Animated } from 'react-native';
import { LivenessChallenge } from '../types';

interface Props {
  challenge: LivenessChallenge;
  score: number;   // 0 to 1
  visible: boolean;
}

const CHALLENGE_CONFIG: Record<LivenessChallenge, { emoji: string; instruction: string }> = {
  BLINK: { emoji: '👁', instruction: 'Please blink naturally' },
  SMILE: { emoji: '😊', instruction: 'Please smile' },
  TURN_LEFT: { emoji: '⬅️', instruction: 'Turn your head left' },
  TURN_RIGHT: { emoji: '➡️', instruction: 'Turn your head right' },
  NOD: { emoji: '↕️', instruction: 'Nod your head slowly' },
};

export const LivenessChallengeUI: React.FC<Props> = ({ challenge, score, visible }) => {
  const progress = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.timing(progress, {
      toValue: score,
      duration: 200,
      useNativeDriver: false,
    }).start();
  }, [score]);

  useEffect(() => {
    const pulse_anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.08, duration: 600, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1.0, duration: 600, useNativeDriver: true }),
      ])
    );
    pulse_anim.start();
    return () => pulse_anim.stop();
  }, [challenge]);

  if (!visible) return null;

  const config = CHALLENGE_CONFIG[challenge];
  const barWidth = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  return (
    <View style={styles.container}>
      <Animated.Text style={[styles.emoji, { transform: [{ scale: pulse }] }]}>
        {config.emoji}
      </Animated.Text>
      <Text style={styles.instruction}>{config.instruction}</Text>

      {/* Progress bar */}
      <View style={styles.progressBg}>
        <Animated.View style={[styles.progressFill, { width: barWidth }]} />
      </View>
      <Text style={styles.scoreText}>{Math.round(score * 100)}%</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 60,
    left: 20,
    right: 20,
    backgroundColor: 'rgba(0,0,0,0.75)',
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
  },
  emoji: { fontSize: 48, marginBottom: 8 },
  instruction: { color: '#fff', fontSize: 18, fontWeight: '600', textAlign: 'center' },
  progressBg: {
    height: 8,
    backgroundColor: '#333',
    borderRadius: 4,
    width: '100%',
    marginTop: 16,
    overflow: 'hidden',
  },
  progressFill: { height: 8, backgroundColor: '#4CAF50', borderRadius: 4 },
  scoreText: { color: '#4CAF50', fontSize: 13, marginTop: 6 },
});
