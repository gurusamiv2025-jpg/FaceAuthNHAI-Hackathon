const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * Adds .tflite + .bin asset support for on-device TFLite models.
 */
const config = {
  resolver: {
    assetExts: ['tflite', 'bin', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'ttf', 'otf'],
  },
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
