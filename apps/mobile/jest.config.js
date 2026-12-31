module.exports = {
  preset: '@react-native/jest-preset',
  setupFiles: ['./jest.setup.js'],
  // These packages ship untranspiled modules.
  transformIgnorePatterns: [
    'node_modules/(?!(@react-native|react-native|react-native-[a-z-]+|lucide-react-native)/)',
  ],
};
