// ─────────────────────────────────────────────────
// Core type definitions for FaceAuthNHAI
// ─────────────────────────────────────────────────

export interface FaceEmbedding {
  id: string;
  userId: string;
  employeeId: string;
  name: string;
  embedding: number[];       // 192-dimensional MobileFaceNet vector
  enrolledAt: number;        // Unix timestamp
  synced: boolean;
  encryptedEmbedding?: string; // AES-256 encrypted, stored in DB
}

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  userId: string;
  timestamp: number;
  latitude?: number;
  longitude?: number;
  livenessScore: number;
  confidence: number;        // Recognition confidence 0-1
  imagePath?: string;        // Local path, purged after sync
  synced: boolean;
  syncedAt?: number;
}

export interface FaceDetectionResult {
  detected: boolean;
  boundingBox?: BoundingBox;
  landmarks?: FaceLandmark[];
  confidence: number;
  inferenceTimeMs: number;
}

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FaceLandmark {
  x: number;
  y: number;
  z?: number;
}

export interface RecognitionResult {
  recognized: boolean;
  userId?: string;
  employeeId?: string;
  name?: string;
  confidence: number;        // Cosine similarity score
  inferenceTimeMs: number;
}

export interface LivenessResult {
  passed: boolean;
  score: number;             // 0-1 liveness confidence
  challenge: LivenessChallenge;
  completed: boolean;
  inferenceTimeMs: number;
}

export type LivenessChallenge = 'BLINK' | 'SMILE' | 'TURN_LEFT' | 'TURN_RIGHT' | 'NOD';

export interface AuthResult {
  success: boolean;
  record?: AttendanceRecord;
  error?: string;
  totalTimeMs: number;
}

export interface SyncStatus {
  pending: number;
  lastSyncAt?: number;
  isOnline: boolean;
}

export interface ModelConfig {
  faceDetectionModel: string;     // blazeface.tflite
  faceRecognitionModel: string;   // mobilefacenet.tflite
  faceMeshModel: string;          // face_mesh.tflite
  recognitionThreshold: number;   // Default: 0.75 cosine similarity
  livenessFrames: number;         // Frames to evaluate liveness
}
