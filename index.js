/**
 * SuperRunner entry: registers the app (name = pluginKey "superrunner", Kept GTD host facts §8)
 * and one sidebar button in NOTE. SuperRunner works on notes only, so no DOC button.
 */
import {AppRegistry, Image} from 'react-native';
import App from './App';
import {name as appName} from './app.json';
import {PluginManager} from 'sn-plugin-lib';

AppRegistry.registerComponent(appName, () => App);

PluginManager.init();

PluginManager.registerButton(1, ['NOTE'], {
  id: 100,
  name: 'SuperRunner',
  icon: Image.resolveAssetSource(require('./assets/icon.png')).uri,
  showType: 1,
});
