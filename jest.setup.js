/* eslint-env jest */
jest.mock('react-native-reanimated', () =>
  require('react-native-reanimated/mock'),
);

jest.mock('react-native-encrypted-storage', () => ({
  setItem: jest.fn(),
  getItem: jest.fn(() => Promise.resolve(null)),
  removeItem: jest.fn(),
  clear: jest.fn(),
}));

jest.mock('react-native-aes-crypto', () => ({
  pbkdf2: jest.fn(() => Promise.resolve('mock-key')),
  encrypt: jest.fn(() => Promise.resolve('mock-cipher')),
  decrypt: jest.fn(() => Promise.resolve('[]')),
  randomKey: jest.fn(() => Promise.resolve('mock-iv')),
}));
