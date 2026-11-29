/* eslint-env jest */
// Routes NativeModules.SuperRunnerFile to the fake device (test-helpers/fakeDevice.ts).
const {NativeModules} = require('react-native');
const {fakeSuperRunnerFile} = require('./test-helpers/fakeDevice');
NativeModules.SuperRunnerFile = fakeSuperRunnerFile;
global.requestAnimationFrame = global.requestAnimationFrame || (cb => setTimeout(cb, 0));
// SuperRunner's own log lines go to the console; keep test output readable.
jest.spyOn(console, 'log').mockImplementation(() => undefined);
jest.spyOn(console, 'warn').mockImplementation(() => undefined);
jest.spyOn(console, 'error').mockImplementation(() => undefined);
