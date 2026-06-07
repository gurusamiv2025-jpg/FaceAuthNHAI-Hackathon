/**
 * AES-256-CBC encryption for face embeddings stored locally.
 * Key derived from device hardware ID + app salt (PBKDF2, 100k iterations).
 *
 * Dependency: react-native-aes-crypto
 */
import Aes from 'react-native-aes-crypto';
import EncryptedStorage from 'react-native-encrypted-storage';
import DeviceInfo from 'react-native-device-info';

const SALT = 'NHAI_DATALAKE_FACEAUTH_SALT_v1';
const ITERATIONS = 100000;
const KEY_LENGTH = 256;
const IV_LENGTH = 16;
const STORAGE_KEY = 'face_auth_derived_key';

/** Derive AES key from device ID + salt (cached in EncryptedStorage) */
async function getDerivedKey(): Promise<string> {
  const cached = await EncryptedStorage.getItem(STORAGE_KEY);
  if (cached) return cached;

  // Device-unique identifier used as password material for PBKDF2.
  // Android: ANDROID_ID; iOS: identifierForVendor.
  const deviceId = await DeviceInfo.getUniqueId();

  const key = await Aes.pbkdf2(deviceId, SALT, ITERATIONS, KEY_LENGTH);
  await EncryptedStorage.setItem(STORAGE_KEY, key);
  return key;
}

/** Encrypt a face embedding array → base64 ciphertext */
export async function encryptEmbedding(embedding: number[]): Promise<string> {
  const key = await getDerivedKey();
  const iv = await Aes.randomKey(IV_LENGTH);
  const text = JSON.stringify(embedding);
  const cipher = await Aes.encrypt(text, key, iv, 'aes-256-cbc');
  // Store IV prefixed (hex:ciphertext)
  return `${iv}:${cipher}`;
}

/** Decrypt a face embedding from stored base64 ciphertext */
export async function decryptEmbedding(ciphertext: string): Promise<number[]> {
  const key = await getDerivedKey();
  const [iv, cipher] = ciphertext.split(':');
  const plain = await Aes.decrypt(cipher, key, iv, 'aes-256-cbc');
  return JSON.parse(plain) as number[];
}

/** Encrypt an attendance record payload for sync */
export async function encryptPayload(data: object): Promise<string> {
  const key = await getDerivedKey();
  const iv = await Aes.randomKey(IV_LENGTH);
  const cipher = await Aes.encrypt(JSON.stringify(data), key, iv, 'aes-256-cbc');
  return `${iv}:${cipher}`;
}

/** Wipe the derived key from secure storage (call on logout / device wipe) */
export async function purgeEncryptionKey(): Promise<void> {
  await EncryptedStorage.removeItem(STORAGE_KEY);
}
