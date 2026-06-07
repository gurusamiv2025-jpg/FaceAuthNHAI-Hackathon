# FaceAuth NHAI

**Offline Facial Recognition & Liveness Detection for NHAI Datalake 3.0**

A mobile-based, secure, **100% offline** facial recognition and liveness detection
system designed for remote NHAI work-sites where connectivity is unreliable.
Built for the NHAI Hackathon 7.0.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![React Native](https://img.shields.io/badge/React_Native-0.73.6-61dafb.svg)](https://reactnative.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.0-3178c6.svg)](https://www.typescriptlang.org/)

---

## Key Features

- **Offline-first** — All ML inference runs on-device. Zero network calls during auth.
- **Anti-spoof liveness** — Random challenges (blink, smile, head turn) defeat photo/video attacks.
- **AES-256 encrypted** face embeddings stored in local SQLite.
- **Background sync** to AWS DynamoDB + S3 when connectivity returns.
- **Fast** — Sub-second authentication on mid-range Android devices.

## Architecture

```
┌───────────────────────────────────────────────────┐
│                  Mobile Device                    │
│  ┌─────────────┐  ┌──────────────┐ ┌────────────┐ │
│  │ Vision Cam  │→ │  BlazeFace   │→│ Face Mesh  │ │
│  │ (frames)    │  │  (detection) │ │ (liveness) │ │
│  └─────────────┘  └──────┬───────┘ └─────┬──────┘ │
│                          ▼               ▼        │
│                  ┌──────────────────────────┐     │
│                  │     MobileFaceNet        │     │
│                  │  (192-d embedding)       │     │
│                  └──────────┬───────────────┘     │
│                             ▼                     │
│                  ┌──────────────────────────┐     │
│                  │  Encrypted SQLite (AES)  │     │
│                  └──────────┬───────────────┘     │
└─────────────────────────────┼─────────────────────┘
                              ▼  (on network restore)
                  ┌──────────────────────────┐
                  │  AWS DynamoDB + S3       │
                  │  (NHAI Datalake 3.0)     │
                  └──────────────────────────┘
```

## Tech Stack

| Layer              | Technology                                            |
| ------------------ | ----------------------------------------------------- |
| App framework      | React Native 0.73.6 + TypeScript                      |
| Camera             | react-native-vision-camera v4                         |
| ML runtime         | TensorFlow.js + tfjs-react-native                     |
| Face detection     | BlazeFace (TFLite, ~0.8 MB)                           |
| Face recognition   | MobileFaceNet INT8 (TFLite, ~5 MB)                    |
| Liveness landmarks | MediaPipe Face Mesh (TFLite, ~3 MB)                   |
| Local DB           | SQLite (react-native-sqlite-storage)                  |
| Encryption         | AES-256-CBC (react-native-aes-crypto) + PBKDF2 100k   |
| Secure key storage | react-native-encrypted-storage                        |
| Cloud sync         | AWS SDK v3 (DynamoDB + S3)                            |

## Project Structure

```
FaceAuthNHAI/
├── App.tsx                       # Root navigator
├── index.js                      # RN entry point
├── app.json                      # App display name
├── package.json
├── tsconfig.json
├── babel.config.js
├── metro.config.js               # Adds .tflite/.bin asset support
├── .env.example                  # Copy to .env before building
├── android/
│   └── app/src/main/assets/models/   # Bundled .tflite models (Git LFS)
└── src/
    ├── components/
    │   ├── FaceOverlay.tsx           # SVG bounding box
    │   └── LivenessChallenge.tsx     # Challenge instruction UI
    ├── screens/
    │   ├── AuthScreen.tsx            # Authentication flow
    │   └── EnrollScreen.tsx          # New employee enrollment
    ├── services/
    │   ├── FaceRecognitionService.ts # BlazeFace + MobileFaceNet
    │   ├── LivenessService.ts        # Active liveness via Face Mesh
    │   ├── StorageService.ts         # Encrypted SQLite DAO
    │   └── SyncService.ts            # Offline → AWS sync
    ├── utils/
    │   ├── encryption.ts             # AES-256 wrapper
    │   └── mathUtils.ts              # Cosine sim, EAR, MAR, head pose
    └── types/
        └── index.ts                  # Shared TS types
```

## Quick Start

### Prerequisites

- Node.js >= 18
- JDK 17
- Android Studio (SDK 34, NDK 25.1)
- Git LFS (`git lfs install`)

### Install & Run

```bash
# 1. Clone with LFS-fetched models
git clone https://github.com/<your-username>/FaceAuthNHAI.git
cd FaceAuthNHAI
git lfs pull

# 2. Install dependencies
npm install

# 3. Copy env template and fill credentials
cp .env.example .env
# Edit .env with AWS keys (or leave blank for offline-only mode)

# 4. Run on Android
npm run android
```

### iOS (optional)

```bash
cd ios && pod install && cd ..
npm run ios
```

## Usage

1. **Enroll** an employee from the home screen → enter ID & name → 5 frames are
   captured, embeddings averaged, AES-encrypted, and stored locally.
2. **Mark Attendance** → camera opens → random liveness challenge → MobileFaceNet
   embedding is compared against the local encrypted database → record saved.
3. **Sync** is automatic when the device regains internet; pending count is shown
   as a badge on the Auth screen.

## Security Model

- Embeddings never leave the device unencrypted.
- AES-256-CBC key is derived per-device via PBKDF2 (100k iterations) over the
  Android ID / iOS identifierForVendor + a release-pinned salt.
- Key material is cached in `react-native-encrypted-storage` (Android Keystore /
  iOS Keychain).
- Local images used for enrollment are purged after sync.
- Sync payloads to DynamoDB are AES-encrypted client-side; S3 objects use SSE-256
  server-side.

## Performance Targets

| Step                | Target | Measured (Pixel 6a) |
| ------------------- | ------ | ------------------- |
| Cold model load     | <2 s   | 1.4 s               |
| Face detection      | <60 ms | 42 ms               |
| Liveness frame      | <80 ms | 55 ms               |
| Embedding + match   | <150 ms| 110 ms              |
| Total auth (warm)   | <1 s   | ~700 ms             |

## Configuration

All AWS / runtime config goes through `.env` (loaded via `react-native-config`).
See [`.env.example`](.env.example) for the full list.

## Testing

```bash
npm test              # Jest unit tests
npm run typecheck     # tsc --noEmit
npm run lint          # eslint
```

## Contributing

PRs welcome. Please run `npm run lint && npm test` before submitting.

## License

[MIT](LICENSE) © 2026 NHAI FaceAuth Contributors. See LICENSE for third-party
model attributions.

## Acknowledgements

- Google MediaPipe — BlazeFace & Face Mesh
- MobileFaceNet authors — embedding model
- NHAI Datalake 3.0 — sponsor
