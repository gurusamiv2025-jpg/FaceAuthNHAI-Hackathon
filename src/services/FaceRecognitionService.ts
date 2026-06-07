/**
 * FaceRecognitionService
 * ──────────────────────
 * Wraps TFLite inference for:
 *   1. BlazeFace  → face detection + bounding box
 *   2. MobileFaceNet (INT8 quantized) → 192-d embedding
 *
 * Model files (bundled in app assets, ~9 MB total):
 *   assets/models/blazeface.tflite        (~0.8 MB)
 *   assets/models/mobilefacenet_int8.tflite  (~5.0 MB)
 *   assets/models/face_mesh.tflite        (~3.0 MB)
 *
 * All inference runs on-device; zero network calls.
 */

import * as tf from '@tensorflow/tfjs';
import '@tensorflow/tfjs-react-native';
import { bundleResourceIO } from '@tensorflow/tfjs-react-native';
import {
  FaceDetectionResult,
  RecognitionResult,
  BoundingBox,
  FaceEmbedding,
} from '../types';
import { cosineSimilarity, l2Normalize } from '../utils/mathUtils';
import { decryptEmbedding } from '../utils/encryption';

// Recognition threshold (cosine similarity, tuned on NHAI staff dataset)
const RECOGNITION_THRESHOLD = 0.75;

// Input sizes for the bundled models
const BLAZEFACE_INPUT_SIZE = 128;
const MOBILEFACENET_INPUT_SIZE = 112;

/**
 * Loads models packaged as TFJS graph (model.json + weights.bin) under
 * android/app/src/main/assets/models. To regenerate from the .tflite files
 * shipped in this repo, run `scripts/convert_models.sh` (see docs).
 *
 * The .tflite files (blazeface.tflite, mobilefacenet_int8.tflite,
 * face_mesh.tflite) are kept in-tree via Git LFS as the source-of-truth
 * artifacts for future re-conversion or native TFLite delegate usage.
 */
class FaceRecognitionService {
  private detectionModel: tf.GraphModel | null = null;
  private recognitionModel: tf.GraphModel | null = null;
  private isInitialized = false;

  /** Load models from bundled assets. Call once at app startup. */
  async initialize(): Promise<void> {
    if (this.isInitialized) return;

    await tf.ready();

    // Load BlazeFace for detection (TFJS graph format)
    this.detectionModel = await tf.loadGraphModel(
      bundleResourceIO(
        require('../../assets/models/blazeface/model.json'),
        [require('../../assets/models/blazeface/group1-shard1of1.bin')],
      ),
    );

    // Load MobileFaceNet for recognition
    this.recognitionModel = await tf.loadGraphModel(
      bundleResourceIO(
        require('../../assets/models/mobilefacenet/model.json'),
        [require('../../assets/models/mobilefacenet/group1-shard1of1.bin')],
      ),
    );

    // Warm-up inference (avoids cold-start latency on first real call)
    await this._warmup();
    this.isInitialized = true;
  }

  private async _warmup(): Promise<void> {
    const dummyDetect = tf.zeros([1, BLAZEFACE_INPUT_SIZE, BLAZEFACE_INPUT_SIZE, 3]);
    const dummyRecog = tf.zeros([1, MOBILEFACENET_INPUT_SIZE, MOBILEFACENET_INPUT_SIZE, 3]);
    await this.detectionModel!.predict(dummyDetect);
    await this.recognitionModel!.predict(dummyRecog);
    dummyDetect.dispose();
    dummyRecog.dispose();
  }

  /**
   * Detect face(s) in a camera frame.
   * @param imageTensor - [1, H, W, 3] float32 tensor, values [0,1]
   */
  async detectFace(imageTensor: tf.Tensor4D): Promise<FaceDetectionResult> {
    if (!this.detectionModel) throw new Error('Model not initialized');
    const t0 = Date.now();

    const resized = tf.image.resizeBilinear(imageTensor, [
      BLAZEFACE_INPUT_SIZE,
      BLAZEFACE_INPUT_SIZE,
    ]);
    const normalized = resized.mul(2).sub(1); // Normalize to [-1, 1]
    const batched = normalized.expandDims(0);

    const predictions = this.detectionModel.predict(batched) as tf.Tensor;
    const data = await predictions.data();

    // BlazeFace output: [confidence, x1, y1, x2, y2, ...]
    const confidence = data[0];
    const detected = confidence > 0.75;

    let boundingBox: BoundingBox | undefined;

    if (detected) {
      boundingBox = {
        x: data[1],
        y: data[2],
        width: data[3] - data[1],
        height: data[4] - data[2],
      };
    }

    // Cleanup
    resized.dispose();
    normalized.dispose();
    batched.dispose();
    predictions.dispose();

    return {
      detected,
      boundingBox,
      confidence,
      inferenceTimeMs: Date.now() - t0,
    };
  }

  /**
   * Extract 192-d face embedding from a cropped face image.
   * @param faceTensor - [1, 112, 112, 3] float32 tensor, values [0,1]
   */
  async extractEmbedding(faceTensor: tf.Tensor4D): Promise<number[]> {
    if (!this.recognitionModel) throw new Error('Model not initialized');

    const resized = tf.image.resizeBilinear(faceTensor, [
      MOBILEFACENET_INPUT_SIZE,
      MOBILEFACENET_INPUT_SIZE,
    ]);
    const normalized = resized.sub(0.5).div(0.5); // Normalize to [-1, 1]
    const batched = normalized.expandDims(0);

    const embeddingTensor = this.recognitionModel.predict(batched) as tf.Tensor;
    const rawEmbedding = Array.from(await embeddingTensor.data()) as number[];

    resized.dispose();
    normalized.dispose();
    batched.dispose();
    embeddingTensor.dispose();

    return l2Normalize(rawEmbedding); // L2-normalize before comparison
  }

  /**
   * Match an embedding against enrolled face database.
   * Returns the best match if cosine similarity > RECOGNITION_THRESHOLD.
   */
  async recognizeFace(
    queryEmbedding: number[],
    enrolledFaces: FaceEmbedding[]
  ): Promise<RecognitionResult> {
    const t0 = Date.now();
    let bestMatch: FaceEmbedding | null = null;
    let bestScore = -1;

    for (const face of enrolledFaces) {
      // Decrypt embedding for comparison
      const storedEmbedding = face.encryptedEmbedding
        ? await decryptEmbedding(face.encryptedEmbedding)
        : face.embedding;

      const score = cosineSimilarity(queryEmbedding, storedEmbedding);
      if (score > bestScore) {
        bestScore = score;
        bestMatch = face;
      }
    }

    const recognized = bestScore >= RECOGNITION_THRESHOLD;

    return {
      recognized,
      userId: recognized ? bestMatch?.userId : undefined,
      employeeId: recognized ? bestMatch?.employeeId : undefined,
      name: recognized ? bestMatch?.name : undefined,
      confidence: bestScore,
      inferenceTimeMs: Date.now() - t0,
    };
  }

  /** Dispose models to free memory */
  dispose(): void {
    this.detectionModel?.dispose();
    this.recognitionModel?.dispose();
    this.isInitialized = false;
  }
}

// Singleton export
export const faceRecognitionService = new FaceRecognitionService();
