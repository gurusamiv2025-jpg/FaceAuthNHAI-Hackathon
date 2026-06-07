/**
 * AuthScreen
 * ──────────
 * Full authentication flow:
 *   1. Camera opens → BlazeFace detects face
 *   2. Random liveness challenge presented (BLINK / SMILE / TURN)
 *   3. MobileFaceNet extracts embedding
 *   4. Compare against local encrypted database
 *   5. On success → save attendance record locally
 *   6. Background sync when online
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  TouchableOpacity,
} from 'react-native';
import {
  Camera,
  useCameraDevice,
} from 'react-native-vision-camera';
import * as tf from '@tensorflow/tfjs';
import { faceRecognitionService } from '../services/FaceRecognitionService';
import { livenessService, LivenessService } from '../services/LivenessService';
import { storageService } from '../services/StorageService';
import { syncService } from '../services/SyncService';
import { FaceDetectionResult, LivenessChallenge } from '../types';
import { FaceOverlay } from '../components/FaceOverlay';
import { LivenessChallengeUI } from '../components/LivenessChallenge';

type AuthState =
  | 'INITIALIZING'
  | 'DETECTING'
  | 'LIVENESS'
  | 'RECOGNIZING'
  | 'SUCCESS'
  | 'FAILED'
  | 'NO_FACE';

const CHALLENGE_TIMEOUT_MS = 8000; // 8 seconds per challenge
const MAX_RECOGNITION_ATTEMPTS = 3;

export default function AuthScreen() {
  const [authState, setAuthState] = useState<AuthState>('INITIALIZING');
  const [challenge, setChallenge] = useState<LivenessChallenge>('BLINK');
  const [livenessScore, setLivenessScore] = useState(0);
  const [detectionResult, setDetectionResult] = useState<FaceDetectionResult | null>(null);
  const [recognizedName, setRecognizedName] = useState<string>('');
  const [totalTimeMs, setTotalTimeMs] = useState(0);
  const [pendingSync, setPendingSync] = useState(0);

  const device = useCameraDevice('front');
  const cameraRef = useRef<Camera>(null);
  const startTimeRef = useRef<number>(Date.now());
  const attemptRef = useRef(0);
  const challengeTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const enrolledFacesRef = useRef<Awaited<ReturnType<typeof storageService.getAllEmbeddings>>>([]);

  // ─── Initialize ────────────────────────────────────────────────
  useEffect(() => {
    (async () => {
      await faceRecognitionService.initialize();
      await livenessService.initialize();
      await storageService.initialize();
      syncService.initialize();

      enrolledFacesRef.current = await storageService.getAllEmbeddings();
      const status = await syncService.getStatus();
      setPendingSync(status.pending);

      const newChallenge = LivenessService.randomChallenge();
      setChallenge(newChallenge);
      livenessService.setChallenge(newChallenge);
      setAuthState('DETECTING');
    })();

    return () => {
      clearTimeout(challengeTimerRef.current);
      faceRecognitionService.dispose();
      livenessService.dispose();
      syncService.destroy();
    };
  }, []);

  // ─── Frame Processor (JS-side) ─────────────────────────────────
  // NOTE: vision-camera frame processors run on the UI thread via worklets;
  // for the TFJS path we use a JS pipeline driven from snapshots. See
  // docs/ARCHITECTURE.md for the worklet wrapper.
  const processFrame = useCallback(
    async (imageTensor: tf.Tensor4D) => {
      if (authState === 'DETECTING' || authState === 'NO_FACE') {
        // Step 1: Detect face
        const detection = await faceRecognitionService.detectFace(imageTensor);
        setDetectionResult(detection);

        if (detection.detected) {
          setAuthState('LIVENESS');
          challengeTimerRef.current = setTimeout(
            handleChallengeTimeout,
            CHALLENGE_TIMEOUT_MS,
          );
        } else {
          setAuthState('NO_FACE');
        }
      } else if (authState === 'LIVENESS') {
        // Step 2: Liveness challenge
        const liveness = await livenessService.processFrame(imageTensor);
        setLivenessScore(liveness.score);

        if (liveness.completed) {
          clearTimeout(challengeTimerRef.current);
          setAuthState('RECOGNIZING');
          await recognizeFace(imageTensor);
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [authState],
  );

  const recognizeFace = async (imageTensor: tf.Tensor4D) => {
    const embedding = await faceRecognitionService.extractEmbedding(imageTensor);
    const result = await faceRecognitionService.recognizeFace(
      embedding,
      enrolledFacesRef.current
    );

    const elapsed = Date.now() - startTimeRef.current;
    setTotalTimeMs(elapsed);

    if (result.recognized && result.employeeId) {
      // Save attendance record
      await storageService.saveAttendance({
        employeeId: result.employeeId,
        userId: result.userId!,
        timestamp: Date.now(),
        livenessScore,
        confidence: result.confidence,
        synced: false,
      });

      setRecognizedName(result.name || result.employeeId);
      setAuthState('SUCCESS');

      // Trigger background sync
      syncService.sync().then(() => syncService.getStatus().then(s => setPendingSync(s.pending)));
    } else {
      attemptRef.current++;
      if (attemptRef.current >= MAX_RECOGNITION_ATTEMPTS) {
        setAuthState('FAILED');
      } else {
        // Retry
        const newChallenge = LivenessService.randomChallenge();
        setChallenge(newChallenge);
        livenessService.setChallenge(newChallenge);
        startTimeRef.current = Date.now();
        setAuthState('DETECTING');
      }
    }
  };

  const handleChallengeTimeout = () => {
    const newChallenge = LivenessService.randomChallenge();
    setChallenge(newChallenge);
    livenessService.setChallenge(newChallenge);
    setAuthState('DETECTING');
  };

  const handleRetry = () => {
    attemptRef.current = 0;
    startTimeRef.current = Date.now();
    const newChallenge = LivenessService.randomChallenge();
    setChallenge(newChallenge);
    livenessService.setChallenge(newChallenge);
    setAuthState('DETECTING');
  };

  // ─── Render ────────────────────────────────────────────────────
  if (authState === 'INITIALIZING' || !device) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#1976D2" />
        <Text style={styles.statusText}>Loading AI Models…</Text>
      </View>
    );
  }

  if (authState === 'SUCCESS') {
    return (
      <View style={[styles.center, styles.successBg]}>
        <Text style={styles.successIcon}>✓</Text>
        <Text style={styles.successName}>{recognizedName}</Text>
        <Text style={styles.successSub}>Attendance Marked</Text>
        <Text style={styles.timeSub}>{totalTimeMs}ms total</Text>
        {pendingSync > 0 && (
          <Text style={styles.syncNote}>{pendingSync} records pending sync</Text>
        )}
        <TouchableOpacity style={styles.retryBtn} onPress={handleRetry}>
          <Text style={styles.retryBtnText}>Next Authentication</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (authState === 'FAILED') {
    return (
      <View style={[styles.center, styles.failedBg]}>
        <Text style={styles.failedIcon}>✗</Text>
        <Text style={styles.failedText}>Authentication Failed</Text>
        <Text style={styles.failedSub}>Face not recognized after {MAX_RECOGNITION_ATTEMPTS} attempts</Text>
        <TouchableOpacity style={styles.retryBtn} onPress={handleRetry}>
          <Text style={styles.retryBtnText}>Try Again</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Camera
        ref={cameraRef}
        style={StyleSheet.absoluteFill}
        device={device}
        isActive
        photo
      />
      {/* NOTE: frameProcessor is wired in via the worklet wrapper —
          see src/services/FrameWorklet.ts (out of scope for this revision).
          processFrame is invoked from there via runOnJS. */}

      {/* Face bounding box overlay */}
      {detectionResult?.boundingBox && (
        <FaceOverlay boundingBox={detectionResult.boundingBox} />
      )}

      {/* Liveness challenge instruction */}
      <LivenessChallengeUI
        challenge={challenge}
        score={livenessScore}
        visible={authState === 'LIVENESS'}
      />

      {/* Status bar */}
      <View style={styles.statusBar}>
        <Text style={styles.stateLabel}>
          {authState === 'DETECTING' && '🔍 Position your face in the frame'}
          {authState === 'NO_FACE' && '⚠️ No face detected'}
          {authState === 'LIVENESS' && '👁 Complete the challenge'}
          {authState === 'RECOGNIZING' && '🔐 Verifying identity…'}
        </Text>
        {pendingSync > 0 && (
          <View style={styles.syncBadge}>
            <Text style={styles.syncBadgeText}>{pendingSync}</Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0d1117' },
  successBg: { backgroundColor: '#0a2f1a' },
  failedBg: { backgroundColor: '#2f0a0a' },
  statusText: { color: '#fff', marginTop: 12, fontSize: 16 },
  successIcon: { fontSize: 72, color: '#4CAF50' },
  successName: { fontSize: 28, fontWeight: 'bold', color: '#fff', marginTop: 16 },
  successSub: { fontSize: 16, color: '#4CAF50', marginTop: 8 },
  timeSub: { fontSize: 12, color: '#888', marginTop: 4 },
  syncNote: { fontSize: 12, color: '#FFA000', marginTop: 8 },
  failedIcon: { fontSize: 72, color: '#F44336' },
  failedText: { fontSize: 24, fontWeight: 'bold', color: '#fff', marginTop: 16 },
  failedSub: { fontSize: 14, color: '#F44336', marginTop: 8, textAlign: 'center', paddingHorizontal: 32 },
  retryBtn: { marginTop: 32, backgroundColor: '#1976D2', paddingHorizontal: 32, paddingVertical: 14, borderRadius: 8 },
  retryBtnText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  statusBar: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    backgroundColor: 'rgba(0,0,0,0.7)', padding: 16,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  },
  stateLabel: { color: '#fff', fontSize: 15, flex: 1 },
  syncBadge: {
    backgroundColor: '#FFA000', borderRadius: 12,
    paddingHorizontal: 8, paddingVertical: 4,
  },
  syncBadgeText: { color: '#000', fontWeight: 'bold', fontSize: 12 },
});
