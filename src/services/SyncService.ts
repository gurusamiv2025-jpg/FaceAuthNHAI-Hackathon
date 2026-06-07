/**
 * SyncService
 * ───────────
 * Handles offline-to-online sync with AWS when connectivity is restored.
 *
 * Flow:
 *  1. NetInfo detects network restoration
 *  2. Fetch unsynced attendance records from SQLite
 *  3. Upload to AWS DynamoDB (batch write, AES-encrypted payloads)
 *  4. Upload new face embeddings to S3 (for central model retraining)
 *  5. Mark records as synced and purge local image files
 *
 * AWS Services:
 *   - DynamoDB table: nhai-attendance-records
 *   - S3 bucket:      nhai-face-embeddings
 *
 * Config read from environment (never hardcoded):
 *   AWS_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, DYNAMO_TABLE, S3_BUCKET
 */

import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import { DynamoDBClient, BatchWriteItemCommand } from '@aws-sdk/client-dynamodb';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { storageService } from './StorageService';
import { encryptPayload } from '../utils/encryption';
import { SyncStatus, AttendanceRecord, FaceEmbedding } from '../types';
import Config from 'react-native-config'; // react-native-config for env vars

const BATCH_SIZE = 25; // DynamoDB max batch write

class SyncService {
  private dynamo: DynamoDBClient | null = null;
  private s3: S3Client | null = null;
  private unsubscribeNetInfo: (() => void) | null = null;
  private isSyncing = false;

  /** Initialize AWS clients and start listening for connectivity */
  initialize(): void {
    this.dynamo = new DynamoDBClient({
      region: Config.AWS_REGION || 'ap-south-1',
      credentials: {
        accessKeyId: Config.AWS_ACCESS_KEY_ID || '',
        secretAccessKey: Config.AWS_SECRET_ACCESS_KEY || '',
      },
    });

    this.s3 = new S3Client({
      region: Config.AWS_REGION || 'ap-south-1',
      credentials: {
        accessKeyId: Config.AWS_ACCESS_KEY_ID || '',
        secretAccessKey: Config.AWS_SECRET_ACCESS_KEY || '',
      },
    });

    // Auto-sync when network is restored
    this.unsubscribeNetInfo = NetInfo.addEventListener(this._handleConnectivity.bind(this));
  }

  private async _handleConnectivity(state: NetInfoState): Promise<void> {
    if (state.isConnected && state.isInternetReachable && !this.isSyncing) {
      await this.sync();
    }
  }

  /** Manually trigger sync */
  async sync(): Promise<{ synced: number; errors: number }> {
    if (this.isSyncing) return { synced: 0, errors: 0 };
    this.isSyncing = true;

    let synced = 0;
    let errors = 0;

    try {
      // 1. Sync attendance records
      const records = await storageService.getUnsyncedRecords();
      if (records.length > 0) {
        const result = await this._syncAttendanceRecords(records);
        synced += result.synced;
        errors += result.errors;
      }

      // 2. Sync new embeddings to S3 for central model updates
      const embeddings = await storageService.getAllEmbeddings();
      const unsyncedEmbeddings = embeddings.filter(e => !e.synced);
      if (unsyncedEmbeddings.length > 0) {
        await this._syncEmbeddingsToS3(unsyncedEmbeddings);
      }
    } catch (err) {
      console.error('[SyncService] Sync failed:', err);
      errors++;
    } finally {
      this.isSyncing = false;
    }

    return { synced, errors };
  }

  private async _syncAttendanceRecords(
    records: AttendanceRecord[]
  ): Promise<{ synced: number; errors: number }> {
    let synced = 0;
    let errors = 0;

    // Process in batches of 25 (DynamoDB limit)
    for (let i = 0; i < records.length; i += BATCH_SIZE) {
      const batch = records.slice(i, i + BATCH_SIZE);
      const syncedIds: string[] = [];

      try {
        const writeRequests = await Promise.all(
          batch.map(async (record) => {
            // Encrypt the payload before upload
            const encrypted = await encryptPayload({
              id: record.id,
              employeeId: record.employeeId,
              timestamp: record.timestamp,
              latitude: record.latitude,
              longitude: record.longitude,
              livenessScore: record.livenessScore,
              confidence: record.confidence,
            });

            return {
              PutRequest: {
                Item: {
                  PK: { S: `ATTENDANCE#${record.employeeId}` },
                  SK: { S: `TS#${record.timestamp}` },
                  id: { S: record.id },
                  encrypted_payload: { S: encrypted },
                  uploaded_at: { N: String(Date.now()) },
                },
              },
            };
          })
        );

        await this.dynamo!.send(
          new BatchWriteItemCommand({
            RequestItems: {
              [Config.DYNAMO_TABLE || 'nhai-attendance-records']: writeRequests,
            },
          })
        );

        // Mark as synced and purge local images
        const ids = batch.map(r => r.id);
        await storageService.markSyncedAndPurge(ids);
        synced += batch.length;
      } catch (err) {
        console.error('[SyncService] Batch failed:', err);
        errors += batch.length;
      }
    }

    return { synced, errors };
  }

  private async _syncEmbeddingsToS3(embeddings: FaceEmbedding[]): Promise<void> {
    const bucket = Config.S3_BUCKET || 'nhai-face-embeddings';
    const syncedIds: string[] = [];

    for (const emb of embeddings) {
      try {
        const key = `embeddings/${emb.employeeId}/${emb.id}.json`;
        const encrypted = await encryptPayload({
          id: emb.id,
          employeeId: emb.employeeId,
          enrolledAt: emb.enrolledAt,
          encryptedEmbedding: emb.encryptedEmbedding,
        });

        await this.s3!.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            Body: encrypted,
            ContentType: 'application/json',
            ServerSideEncryption: 'AES256',
          })
        );

        syncedIds.push(emb.id);
      } catch (err) {
        console.error('[SyncService] S3 upload failed for', emb.id, err);
      }
    }

    if (syncedIds.length > 0) {
      await storageService.markEmbeddingsSynced(syncedIds);
    }
  }

  /** Get current sync status */
  async getStatus(): Promise<SyncStatus> {
    const netState = await NetInfo.fetch();
    const pending = await storageService.unsyncedCount();
    return {
      pending,
      isOnline: !!(netState.isConnected && netState.isInternetReachable),
    };
  }

  destroy(): void {
    this.unsubscribeNetInfo?.();
  }
}

export const syncService = new SyncService();
