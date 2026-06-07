/**
 * StorageService
 * ──────────────
 * Manages all local SQLite storage for:
 *   - Face embeddings (AES-256 encrypted)
 *   - Attendance records (pending sync)
 *
 * Uses: react-native-sqlite-storage
 * Schema version: 1
 */

import SQLite, { SQLiteDatabase } from 'react-native-sqlite-storage';
import { FaceEmbedding, AttendanceRecord } from '../types';
import { encryptEmbedding, decryptEmbedding } from '../utils/encryption';
import 'react-native-get-random-values';
import { v4 as uuidv4 } from 'uuid';

SQLite.enablePromise(true);

const DB_NAME = 'FaceAuthNHAI.db';
const DB_VERSION = '1.0';
const DB_DISPLAY_NAME = 'FaceAuth Local DB';
const DB_SIZE = 20 * 1024 * 1024; // 20 MB

class StorageService {
  private db: SQLiteDatabase | null = null;

  async initialize(): Promise<void> {
    this.db = await SQLite.openDatabase({
      name: DB_NAME,
      location: 'default',
    });
    await this._createTables();
  }

  private async _createTables(): Promise<void> {
    await this.db!.executeSql(`
      CREATE TABLE IF NOT EXISTS face_embeddings (
        id            TEXT PRIMARY KEY,
        user_id       TEXT NOT NULL,
        employee_id   TEXT NOT NULL,
        name          TEXT NOT NULL,
        encrypted_emb TEXT NOT NULL,
        enrolled_at   INTEGER NOT NULL,
        synced        INTEGER DEFAULT 0
      );
    `);

    await this.db!.executeSql(`
      CREATE TABLE IF NOT EXISTS attendance_records (
        id            TEXT PRIMARY KEY,
        employee_id   TEXT NOT NULL,
        user_id       TEXT NOT NULL,
        timestamp     INTEGER NOT NULL,
        latitude      REAL,
        longitude     REAL,
        liveness_score REAL NOT NULL,
        confidence    REAL NOT NULL,
        image_path    TEXT,
        synced        INTEGER DEFAULT 0,
        synced_at     INTEGER
      );
    `);

    await this.db!.executeSql(
      'CREATE INDEX IF NOT EXISTS idx_attendance_synced ON attendance_records(synced);'
    );
    await this.db!.executeSql(
      'CREATE INDEX IF NOT EXISTS idx_embeddings_employee ON face_embeddings(employee_id);'
    );
  }

  // ─── Face Embeddings ────────────────────────────────────────────

  /** Enroll a new face (encrypts embedding before storing) */
  async enrollFace(params: {
    userId: string;
    employeeId: string;
    name: string;
    embedding: number[];
  }): Promise<FaceEmbedding> {
    const id = uuidv4();
    const encryptedEmbedding = await encryptEmbedding(params.embedding);
    const enrolledAt = Date.now();

    await this.db!.executeSql(
      `INSERT INTO face_embeddings (id, user_id, employee_id, name, encrypted_emb, enrolled_at, synced)
       VALUES (?, ?, ?, ?, ?, ?, 0);`,
      [id, params.userId, params.employeeId, params.name, encryptedEmbedding, enrolledAt]
    );

    return {
      id,
      userId: params.userId,
      employeeId: params.employeeId,
      name: params.name,
      embedding: params.embedding,
      encryptedEmbedding,
      enrolledAt,
      synced: false,
    };
  }

  /** Load all enrolled face embeddings for recognition */
  async getAllEmbeddings(): Promise<FaceEmbedding[]> {
    const [result] = await this.db!.executeSql(
      'SELECT * FROM face_embeddings;'
    );
    const embeddings: FaceEmbedding[] = [];
    for (let i = 0; i < result.rows.length; i++) {
      const row = result.rows.item(i);
      embeddings.push({
        id: row.id,
        userId: row.user_id,
        employeeId: row.employee_id,
        name: row.name,
        embedding: [],              // Lazy: decrypt on demand in RecognitionService
        encryptedEmbedding: row.encrypted_emb,
        enrolledAt: row.enrolled_at,
        synced: row.synced === 1,
      });
    }
    return embeddings;
  }

  /** Delete an enrolled face by employee ID */
  async deleteEnrollment(employeeId: string): Promise<void> {
    await this.db!.executeSql(
      'DELETE FROM face_embeddings WHERE employee_id = ?;',
      [employeeId]
    );
  }

  // ─── Attendance Records ─────────────────────────────────────────

  /** Save an attendance record locally */
  async saveAttendance(record: Omit<AttendanceRecord, 'id'>): Promise<AttendanceRecord> {
    const id = uuidv4();
    await this.db!.executeSql(
      `INSERT INTO attendance_records
        (id, employee_id, user_id, timestamp, latitude, longitude,
         liveness_score, confidence, image_path, synced)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0);`,
      [
        id,
        record.employeeId,
        record.userId,
        record.timestamp,
        record.latitude ?? null,
        record.longitude ?? null,
        record.livenessScore,
        record.confidence,
        record.imagePath ?? null,
      ]
    );
    return { ...record, id };
  }

  /** Fetch all unsynced attendance records */
  async getUnsyncedRecords(): Promise<AttendanceRecord[]> {
    const [result] = await this.db!.executeSql(
      'SELECT * FROM attendance_records WHERE synced = 0 ORDER BY timestamp ASC;'
    );
    const records: AttendanceRecord[] = [];
    for (let i = 0; i < result.rows.length; i++) {
      const row = result.rows.item(i);
      records.push({
        id: row.id,
        employeeId: row.employee_id,
        userId: row.user_id,
        timestamp: row.timestamp,
        latitude: row.latitude,
        longitude: row.longitude,
        livenessScore: row.liveness_score,
        confidence: row.confidence,
        imagePath: row.image_path,
        synced: false,
      });
    }
    return records;
  }

  /** Mark attendance records as synced and purge local image files */
  async markSyncedAndPurge(ids: string[]): Promise<void> {
    if (ids.length === 0) return;

    // Get image paths before purge
    const placeholders = ids.map(() => '?').join(',');
    const [result] = await this.db!.executeSql(
      `SELECT image_path FROM attendance_records WHERE id IN (${placeholders});`,
      ids
    );

    // Purge local image files
    const RNFS = require('react-native-fs');
    for (let i = 0; i < result.rows.length; i++) {
      const path = result.rows.item(i).image_path;
      if (path) {
        try { await RNFS.unlink(path); } catch (_) { /* ignore if already deleted */ }
      }
    }

    // Mark records as synced
    const now = Date.now();
    await this.db!.executeSql(
      `UPDATE attendance_records SET synced = 1, synced_at = ?, image_path = NULL
       WHERE id IN (${placeholders});`,
      [now, ...ids]
    );
  }

  /** Mark embeddings as synced */
  async markEmbeddingsSynced(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const placeholders = ids.map(() => '?').join(',');
    await this.db!.executeSql(
      `UPDATE face_embeddings SET synced = 1 WHERE id IN (${placeholders});`,
      ids
    );
  }

  /** Count of unsynced records (for status badge) */
  async unsyncedCount(): Promise<number> {
    const [result] = await this.db!.executeSql(
      'SELECT COUNT(*) as cnt FROM attendance_records WHERE synced = 0;'
    );
    return result.rows.item(0).cnt;
  }

  async close(): Promise<void> {
    await this.db?.close();
  }
}

export const storageService = new StorageService();
