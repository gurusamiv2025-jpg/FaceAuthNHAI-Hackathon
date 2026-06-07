/**
 * Math utilities for face recognition and liveness detection
 */

/**
 * Cosine similarity between two embedding vectors.
 * Returns value in [-1, 1]; higher = more similar.
 * Threshold for same person: >= 0.75
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) throw new Error('Embedding dimension mismatch');
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB) + 1e-10);
}

/**
 * L2-normalize an embedding vector (unit sphere).
 * MobileFaceNet outputs must be L2-normalized before comparison.
 */
export function l2Normalize(vec: number[]): number[] {
  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0)) + 1e-10;
  return vec.map(v => v / norm);
}

/**
 * Eye Aspect Ratio (EAR) for blink detection.
 * Uses 6 eye landmarks (p1..p6) per eye.
 *
 *  EAR = (||p2-p6|| + ||p3-p5||) / (2 * ||p1-p4||)
 *
 * EAR < 0.2 for ~3 consecutive frames → blink detected
 */
export function eyeAspectRatio(
  landmarks: { x: number; y: number }[],
  indices: [number, number, number, number, number, number]
): number {
  const [i1, i2, i3, i4, i5, i6] = indices;
  const p = (i: number) => landmarks[i];
  const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);

  const vertical1 = dist(p(i2), p(i6));
  const vertical2 = dist(p(i3), p(i5));
  const horizontal = dist(p(i1), p(i4));
  return (vertical1 + vertical2) / (2.0 * horizontal + 1e-10);
}

/**
 * Mouth Aspect Ratio (MAR) for smile/open-mouth detection.
 * MAR > 0.6 → mouth open / smile
 */
export function mouthAspectRatio(
  landmarks: { x: number; y: number }[],
  indices: [number, number, number, number, number, number]
): number {
  const [i1, i2, i3, i4, i5, i6] = indices;
  const p = (i: number) => landmarks[i];
  const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);

  return (dist(p(i2), p(i6)) + dist(p(i3), p(i5))) / (2.0 * dist(p(i1), p(i4)) + 1e-10);
}

/**
 * Head pose estimation (yaw) from key facial landmarks.
 * Returns yaw angle in degrees; >15° = head turned.
 */
export function estimateHeadYaw(
  noseTip: { x: number; y: number },
  leftEar: { x: number; y: number },
  rightEar: { x: number; y: number }
): number {
  const faceWidth = Math.abs(rightEar.x - leftEar.x);
  const noseOffset = noseTip.x - (leftEar.x + rightEar.x) / 2;
  return (noseOffset / (faceWidth / 2 + 1e-10)) * 45; // Approximate degrees
}

/**
 * Euclidean distance between two points.
 */
export function euclideanDistance(
  a: { x: number; y: number },
  b: { x: number; y: number }
): number {
  return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
}

/**
 * Softmax for converting raw scores to probabilities.
 */
export function softmax(logits: number[]): number[] {
  const max = Math.max(...logits);
  const exp = logits.map(v => Math.exp(v - max));
  const sum = exp.reduce((a, b) => a + b, 0);
  return exp.map(v => v / sum);
}

/**
 * Running average for smoothing liveness scores over frames.
 */
export class RunningAverage {
  private values: number[] = [];
  constructor(private windowSize: number) {}

  push(val: number): number {
    this.values.push(val);
    if (this.values.length > this.windowSize) this.values.shift();
    return this.average();
  }

  average(): number {
    if (this.values.length === 0) return 0;
    return this.values.reduce((a, b) => a + b, 0) / this.values.length;
  }

  reset(): void { this.values = []; }
}
