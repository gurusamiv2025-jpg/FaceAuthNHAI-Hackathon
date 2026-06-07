/**
 * FaceAuthNHAI — Root App
 * NHAI Hackathon 7.0: Offline Facial Recognition & Liveness Detection
 */

import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import AuthScreen from './src/screens/AuthScreen';
import EnrollScreen from './src/screens/EnrollScreen';

export type RootStackParamList = {
  Home: undefined;
  Auth: undefined;
  Enroll: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

type HomeNavProp = {
  navigation: { navigate: (screen: keyof RootStackParamList) => void };
};

function HomeScreen({ navigation }: HomeNavProp) {
  return (
    <View style={styles.home}>
      <StatusBar barStyle="light-content" backgroundColor="#0d1117" />
      <Text style={styles.logo}>🔐</Text>
      <Text style={styles.appName}>FaceAuth NHAI</Text>
      <Text style={styles.appSub}>Datalake 3.0 — Offline Identity</Text>

      <TouchableOpacity
        style={styles.primaryBtn}
        onPress={() => navigation.navigate('Auth')}
      >
        <Text style={styles.primaryBtnText}>Mark Attendance</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.secondaryBtn}
        onPress={() => navigation.navigate('Enroll')}
      >
        <Text style={styles.secondaryBtnText}>Enroll New Employee</Text>
      </TouchableOpacity>

      <Text style={styles.offlineBadge}>⚡ 100% Offline — No internet required</Text>
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <NavigationContainer>
        <Stack.Navigator
          initialRouteName="Home"
          screenOptions={{
            headerStyle: { backgroundColor: '#0d1117' },
            headerTintColor: '#fff',
            headerTitleStyle: { fontWeight: 'bold' },
            contentStyle: { backgroundColor: '#0d1117' },
          }}
        >
          <Stack.Screen name="Home" component={HomeScreen} options={{ headerShown: false }} />
          <Stack.Screen name="Auth" component={AuthScreen} options={{ title: 'Face Authentication' }} />
          <Stack.Screen name="Enroll" component={EnrollScreen} options={{ title: 'Employee Enrollment' }} />
        </Stack.Navigator>
      </NavigationContainer>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  home: {
    flex: 1, backgroundColor: '#0d1117',
    alignItems: 'center', justifyContent: 'center', padding: 32,
  },
  logo: { fontSize: 80 },
  appName: { color: '#fff', fontSize: 28, fontWeight: 'bold', marginTop: 16 },
  appSub: { color: '#555', fontSize: 14, marginTop: 4, marginBottom: 48 },
  primaryBtn: {
    backgroundColor: '#1976D2', width: '100%', padding: 18,
    borderRadius: 12, alignItems: 'center', marginBottom: 16,
  },
  primaryBtnText: { color: '#fff', fontSize: 18, fontWeight: '700' },
  secondaryBtn: {
    backgroundColor: '#1e2a3a', width: '100%', padding: 18,
    borderRadius: 12, alignItems: 'center', borderWidth: 1, borderColor: '#2d4060',
  },
  secondaryBtnText: { color: '#90CAF9', fontSize: 16, fontWeight: '600' },
  offlineBadge: { color: '#4CAF50', fontSize: 13, marginTop: 40 },
});
