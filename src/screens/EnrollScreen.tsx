/**
 * EnrollScreen
 * ────────────
 * Registers a new employee's face into the local encrypted database.
 * Captures 5 frames, averages embeddings for robustness, encrypts, and stores.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity,
  StyleSheet, Alert, ActivityIndicator,
} from 'react-native';
import { Camera, useCameraDevice } from 'react-native-vision-camera';
import * as tf from '@tensorflow/tfjs';
import { faceRecognitionService } from '../services/FaceRecognitionService';
import { storageService } from '../services/StorageService';
import { l2Normalize } from '../utils/mathUtils';

const CAPTURE_FRAMES = 5;
const CAPTURE_INTERVAL_MS = 500;

type EnrollState = 'FORM' | 'CAPTURING' | 'PROCESSING' | 'DONE';

export default function EnrollScreen() {
  const [state, setState] = useState<EnrollState>('FORM');
  const [employeeId, setEmployeeId] = useState('');
  const [name, setName] = useState('');
  const [capturedCount, setCapturedCount] = useState(0);

  const device = useCameraDevice('front');
  const cameraRef = useRef<Camera>(null);
  const capturedEmbeddings = useRef<number[][]>([]);

  useEffect(() => {
    faceRecognitionService.initialize();
    storageService.initialize();
  }, []);

  const startCapture = () => {
    if (!employeeId.trim() || !name.trim()) {
      Alert.alert('Missing Info', 'Please enter Employee ID and Name.');
      return;
    }
    capturedEmbeddings.current = [];
    setCapturedCount(0);
    setState('CAPTURING');

    // Capture CAPTURE_FRAMES frames at intervals
    let count = 0;
    const interval = setInterval(async () => {
      if (!cameraRef.current) return;
      try {
        const photo = await cameraRef.current.takePhoto({ qualityPrioritization: 'speed' });
        // In production: decode JPEG to tensor via @tensorflow/tfjs-react-native decodeJpeg
        // Here we simulate with a placeholder tensor
        const frameTensor = tf.zeros([1, 112, 112, 3]) as tf.Tensor4D;
        const embedding = await faceRecognitionService.extractEmbedding(frameTensor);
        frameTensor.dispose();

        capturedEmbeddings.current.push(embedding);
        count++;
        setCapturedCount(count);

        if (count >= CAPTURE_FRAMES) {
          clearInterval(interval);
          await processEnrollment();
        }
      } catch (e) {
        console.error('Capture error:', e);
      }
    }, CAPTURE_INTERVAL_MS);
  };

  const processEnrollment = async () => {
    setState('PROCESSING');

    // Average the captured embeddings → more robust enrollment
    const dim = capturedEmbeddings.current[0].length;
    const avgEmbedding = new Array(dim).fill(0);

    for (const emb of capturedEmbeddings.current) {
      for (let i = 0; i < dim; i++) avgEmbedding[i] += emb[i];
    }
    for (let i = 0; i < dim; i++) {
      avgEmbedding[i] /= capturedEmbeddings.current.length;
    }
    const normalizedEmbedding = l2Normalize(avgEmbedding);

    await storageService.enrollFace({
      userId: `user_${employeeId}`,
      employeeId,
      name,
      embedding: normalizedEmbedding,
    });

    setState('DONE');
  };

  if (state === 'FORM') {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Enroll New Employee</Text>

        <TextInput
          style={styles.input}
          placeholder="Employee ID"
          placeholderTextColor="#666"
          value={employeeId}
          onChangeText={setEmployeeId}
          autoCapitalize="characters"
        />
        <TextInput
          style={styles.input}
          placeholder="Full Name"
          placeholderTextColor="#666"
          value={name}
          onChangeText={setName}
        />

        <TouchableOpacity style={styles.btn} onPress={startCapture}>
          <Text style={styles.btnText}>Start Face Enrollment</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (state === 'CAPTURING' && device) {
    return (
      <View style={styles.container}>
        <Camera
          ref={cameraRef}
          style={styles.camera}
          device={device}
          isActive
          photo
        />
        <View style={styles.captureOverlay}>
          <Text style={styles.captureText}>
            Capturing frame {capturedCount}/{CAPTURE_FRAMES}
          </Text>
          <Text style={styles.captureHint}>Keep face steady and look at camera</Text>
        </View>
      </View>
    );
  }

  if (state === 'PROCESSING') {
    return (
      <View style={[styles.container, { justifyContent: 'center' }]}>
        <ActivityIndicator size="large" color="#1976D2" />
        <Text style={styles.processingText}>Processing & Encrypting…</Text>
      </View>
    );
  }

  if (state === 'DONE') {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <Text style={{ fontSize: 64 }}>✅</Text>
        <Text style={styles.doneText}>{name}</Text>
        <Text style={styles.doneSub}>Enrolled successfully</Text>
        <Text style={styles.doneSub2}>Face data encrypted and stored locally</Text>
        <TouchableOpacity style={styles.btn} onPress={() => {
          setEmployeeId('');
          setName('');
          setState('FORM');
        }}>
          <Text style={styles.btnText}>Enroll Another</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return null;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0d1117', padding: 24 },
  title: { color: '#fff', fontSize: 22, fontWeight: 'bold', marginBottom: 32, marginTop: 16 },
  input: {
    backgroundColor: '#1e2a3a', color: '#fff', borderRadius: 8,
    padding: 14, fontSize: 16, marginBottom: 16, borderWidth: 1, borderColor: '#2d4060',
  },
  btn: { backgroundColor: '#1976D2', borderRadius: 8, padding: 16, alignItems: 'center', marginTop: 8 },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  camera: { flex: 1, borderRadius: 12, overflow: 'hidden' },
  captureOverlay: {
    position: 'absolute', bottom: 40, left: 0, right: 0,
    alignItems: 'center',
  },
  captureText: { color: '#fff', fontSize: 20, fontWeight: 'bold' },
  captureHint: { color: '#aaa', fontSize: 14, marginTop: 8 },
  processingText: { color: '#fff', fontSize: 16, marginTop: 16, textAlign: 'center' },
  doneText: { color: '#fff', fontSize: 24, fontWeight: 'bold', marginTop: 16 },
  doneSub: { color: '#4CAF50', fontSize: 15, marginTop: 8 },
  doneSub2: { color: '#888', fontSize: 13, marginTop: 4, marginBottom: 32 },
});
