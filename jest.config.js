// Unit and scenario tests; the SDK is mocked by __mocks__/sn-plugin-lib.ts, the native file module
// by jest.setup.js, both backed by test-helpers/fakeDevice.ts.
module.exports = {
  preset: 'react-native',
  setupFiles: ['<rootDir>/jest.setup.js'],
  testPathIgnorePatterns: ['/node_modules/', '/spike-s0/', '/spike-i2/'],
};
