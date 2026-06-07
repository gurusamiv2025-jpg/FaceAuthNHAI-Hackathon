/**
 * LivenessService
 * ───────────────
 * Active liveness detection using facial landmarks (MediaPipe Face Mesh TFLite).
 * Challenges: BLINK, SMILE, TURN_LEFT, TURN_RIGHT
 *
 * Strategy:
 *  1. Load face_mesh.tflite to get 468 3D facial landmarks
 *  2. Analyze Eye Aspect Ratio (EAR) → blink
 *  3. Analyze Mouth Aspect Ratio (MAR) → smile
 *  4. Analyze head yaw via nose-ear offset → head turn
 *
 * Anti-spoofing: Requires REAL facial motion; static photos/screens fail
 * each challenge within the time window.
 */

import * as tf from '@tensorflow/tfjs';
import '@tensorflow/tfjs-react-native';
import { bundleResourceIO } from '@tensorflow/tfjs-react-native';
import {
  LivenessResult,
  LivenessChallenge,
  FaceLandmark,
} from '../types';
import {
  eyeAspectRatio,
  mouthAspectRatio,
  estimateHeadYaw,
  RunningAverage,
} from '../utils/mathUtils';

// MediaPipe Face Mesh landmark indices
const LEFT_EYE_IDX: [number, number, number, number, number, number] = [
  362, 385, 387, 263, 373, 380,
];
const RIGHT_EYE_IDX: [number, number, number, number, number, number] = [
  33, 160, 158, 133, 153, 144,
];
const MOUTH_IDX: [number, number, number, number, number, number] = [
  61, 291, 39, 181, 0, 17,
];
const NOSE_TIP_IDX = 1;
const LEFT_EAR_IDX = 234;
const RIGHT_EAR_IDX = 454;

// Thresholds
const EAR_BLINK_THRESHOLD = 0.20;    // EAR below this = eye closed
const MAR_SMILE_THRESHOLD = 0.45;    // MAR above this = smiling
const YAW_TURN_THRESHOLD = 18;       // Degrees to count as head turn
const BLINK_CONSECUTIVE_FRAMES = 3;
const CHALLENGE_FRAMES_REQUIRED = 5; // Frames confirming challenge passed
const FACE_MESH_INPUT_SIZE = 192;

type LandmarkArray = { x: number; y: number; z: number }[];

class LivenessService {
  private meshModel: tf.GraphModel | null = null;
  private isInitialized = false;

  // Challenge state
  private currentChallenge: LivenessChallenge = 'BLINK';
  private frameCount = 0;
  private challengeFrames = 0;
  private blinkConsecutive = 0;
  private earAverage = new RunningAverage(5);
  private marAverage = new RunningAverage(5);

  async initialize(): Promise<void> {
    if (this.isInitialized) return;
    await tf.ready();

    this.meshModel = await tf.loadGraphModel(
      bundleResourceIO(
        require('../../assets/models/face_mesh/model.json'),
        [require('../../assets/models/face_mesh/group1-shard1of1.bin')],
      ),
    );

    // Warmup
    const dummy = tf.zeros([1, FACE_MESH_INPUT_SIZE, FACE_MESH_INPUT_SIZE, 3]);
    await this.meshModel.predict(dummy);
    dummy.dispose();

    this.isInitialized = true;
  }

  /** Set a new liveness challenge (randomized to prevent replay attacks) */
  setChallenge(challenge: LivenessChallenge): void {
    this.currentChallenge = challenge;
    this.frameCount = 0;
    this.challengeFrames = 0;
    this.blinkConsecutive = 0;
    this.earAverage.reset();
    this.marAverage.reset();
  }

  /** Pick a random challenge from the list */
  static randomChallenge(): LivenessChallenge {
    const challenges: LivenessChallenge[] = [
      'BLINK', 'SMILE', 'TURN_LEFT', 'TURN_RIGHT',
    ];
    return challenges[Math.floor(Math.random() * challenges.length)];
  }

  /**
   * Process a single camera frame for liveness.
   * Call on each frame while challenge is active.
   */
  async processFrame(imageTensor: tf.Tensor4D): Promise<LivenessResult> {
    if (!this.meshModel) throw new Error('LivenessService not initialized');
    const t0 = Date.now();
    this.frameCount++;

    // Run face mesh inference
    const resized = tf.image.resizeBilinear(imageTensor, [
      FACE_MESH_INPUT_SIZE, FACE_MESH_INPUT_SIZE,
    ]);
    const normalized = resized.div(255.0);
    const batched = normalized.expandDims(0);

    const output = this.meshModel.predict(batched) as tf.Tensor;
    const rawLandmarks = Array.from(await output.data()) as number[];

    resized.dispose();
    normalized.dispose();
    batched.dispose();
    output.dispose();

    // Parse 468 landmarks (x, y, z per landmark, normalized to [0,1])
    const landmarks: LandmarkArray = [];
    for (let i = 0; i < 468; i++) {
      landmarks.push({
        x: rawLandmarks[i * 3],
        y: rawLandmarks[i * 3 + 1],
        z: rawLandmarks[i * 3 + 2],
      });
    }

    // Evaluate the current challenge
    const { passed, score } = this._evaluateChallenge(landmarks);

    if (passed) {
      this.challengeFrames++;
    } else {
      this.challengeFrames = Math.max(0, this.challengeFrames - 1);
    }

    const completed = this.challengeFrames >= CHALLENGE_FRAMES_REQUIRED;

    return {
      passed: completed,
      score,
      challenge: this.currentChallenge,
      completed,
      inferenceTimeMs: Date.now() - t0,
    };
  }

  private _evaluateChallenge(landmarks: LandmarkArray): { passed: boolean; score: number } {
    switch (this.currentChallenge) {
      case 'BLINK': {
        const earLeft = eyeAspectRatio(landmarks, LEFT_EYE_IDX);
        const earRight = eyeAspectRatio(landmarks, RIGHT_EYE_IDX);
        const ear = (earLeft + earRight) / 2;
        this.earAverage.push(ear);

        if (ear < EAR_BLINK_THRESHOLD) {
          this.blinkConsecutive++;
        } else {
          this.blinkConsecutive = 0;
        }

        const blinkDetected = this.blinkConsecutive >= BLINK_CONSECUTIVE_FRAMES;
        return { passed: blinkDetected, score: Math.max(0, 1 - ear / EAR_BLINK_THRESHOLD) };
      }

      case 'SMILE': {
        const mar = mouthAspectRatio(landmarks, MOUTH_IDX);
        this.marAverage.push(mar);
        const avg = this.marAverage.average();
        return {
          passed: avg > MAR_SMILE_THRESHOLD,
          score: Math.min(1, avg / MAR_SMILE_THRESHOLD),
        };
      }

      case 'TURN_LEFT': {
        const yaw = estimateHeadYaw(
          landmarks[NOSE_TIP_IDX],
          landmarks[LEFT_EAR_IDX],
          landmarks[RIGHT_EAR_IDX]
        );
        return { passed: yaw < -YAW_TURN_THRESHOLD, score: Math.min(1, -yaw / YAW_TURN_THRESHOLD) };
      }

      case 'TURN_RIGHT': {
        const yaw = estimateHeadYaw(
          landmarks[NOSE_TIP_IDX],
          landmarks[LEFT_EAR_IDX],
          landmarks[RIGHT_EAR_IDX]
        );
        return { passed: yaw > YAW_TURN_THRESHOLD, score: Math.min(1, yaw / YAW_TURN_THRESHOLD) };
      }

      default:
        return { passed: false, score: 0 };
    }
  }

  dispose(): void {
    this.meshModel?.dispose();
    this.isInitialized = false;
  }
}

export const livenessService = new LivenessService();
