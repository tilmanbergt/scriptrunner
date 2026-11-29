// The SDK in tests: everything goes to the fake device (test-helpers/fakeDevice.ts).
import {fakeCommAPI, fakeFileAPI, fakeNativePluginManager, fakeNoteAPI, fakePluginManager} from '../test-helpers/fakeDevice';

export const PluginManager = fakePluginManager;
export const NativePluginManager = fakeNativePluginManager;
export const PluginCommAPI = fakeCommAPI;
export const PluginFileAPI = fakeFileAPI;
export const PluginNoteAPI = fakeNoteAPI;
export const FileUtils = {};
