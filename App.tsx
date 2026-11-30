/**
 * SuperRunner's shell: first start (permissions explained, §3.4.1), then the tab bar with Scripts,
 * Data, Outputs, Last run, Settings and help. Runs and their results live in runner/runController.ts, so they survive
 * closing and reopening the plugin view. Settings load once at start (they need FILE:READ); then the
 * bundled examples are written when due (runner/examples.ts).
 * A script with settings (`// @param`) opens its settings panel instead of the tabs (Run…).
 */
import React, {useCallback, useEffect, useState} from 'react';
import {StatusBar, StyleSheet, View} from 'react-native';
import {PluginManager} from 'sn-plugin-lib';
import TabBar, {AppTab} from './src/ui/TabBar';
import FirstStartScreen from './src/screens/FirstStartScreen';
import ScriptsScreen from './src/screens/ScriptsScreen';
import ParamsScreen from './src/screens/ParamsScreen';
import {RunInput} from './src/runner/gates';
import {ScriptEntry} from './src/runner/scriptCatalog';
import LastRunScreen from './src/screens/LastRunScreen';
import OwnFilesScreen from './src/screens/OwnFilesScreen';
import HelpScreen from './src/screens/HelpScreen';
import {HELP_PAGE_FOR_TAB} from './src/domain/helpTopics';
import SettingsScreen from './src/screens/SettingsScreen';
import {FILE_READ_PERMISSION, FILE_WRITE_PERMISSION, hasPluginPermission} from './src/supernote/pluginPermissions';
import {getRunState, isRunning, needsAttention, startRun, subscribeRun} from './src/runner/runController';
import {loadSettings} from './src/runner/settingsStore';
import {writeExamplesIfDue} from './src/runner/examples';
import {loadPolicy} from './src/runner/policyStore';
import {subscribePhase} from './src/supernote/writeLock';
import {COLORS} from './src/ui/theme';

type Mode = 'loading' | 'firstStart' | 'tabs';

function App(): React.JSX.Element {
  const [mode, setMode] = useState<Mode>('loading');
  const [tab, setTab] = useState<AppTab | 'help'>('scripts');
  /** The tab "?" was tapped on: help opens at its page, and "?" again returns to it. */
  const [helpFrom, setHelpFrom] = useState<AppTab>('scripts');
  const [lastRuns, setLastRuns] = useState<Record<string, number>>({});
  /** The script whose settings panel is open (Run…), or null. */
  const [filling, setFilling] = useState<ScriptEntry | null>(null);
  /** Scripts with settings opened this session: Run again opens their settings, never runs blind. */
  const [withSettings, setWithSettings] = useState<Record<string, ScriptEntry>>({});
  /** An output tapped in Last run: the Outputs tab opens with it selected ("find-pages/report.txt"). */
  const [outputFocus, setOutputFocus] = useState<string | null>(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    loadPolicy().catch(() => undefined);
    (async () => {
      const read = await hasPluginPermission(FILE_READ_PERMISSION);
      const write = await hasPluginPermission(FILE_WRITE_PERMISSION);
      if (alive) {setMode(read && write ? 'tabs' : 'firstStart');}
      if (read) {
        await loadSettings();
        if (write) {await writeExamplesIfDue().catch(() => null);}
      }
    })();
    const unsubRun = subscribeRun(() => setTick(t => t + 1));
    const unsubPhase = subscribePhase(() => setTick(t => t + 1));
    if (getRunState()) {setTab('lastRun');}
    return () => {
      alive = false;
      unsubRun();
      unsubPhase();
    };
  }, []);

  const run = useCallback((file: string, input?: RunInput) => {
    if (isRunning()) {return;}
    setLastRuns(prev => ({...prev, [file]: Date.now()}));
    setFilling(null);
    setTab('lastRun');
    void startRun(file, input ? {input} : {});
  }, []);

  const fill = useCallback((script: ScriptEntry) => {
    setWithSettings(prev => ({...prev, [script.file]: script}));
    setFilling(script);
  }, []);

  const runAgain = useCallback((file: string) => {
    const script = withSettings[file];
    if (script) {setFilling(script);} else {run(file);}
  }, [withSettings, run]);

  const badge = needsAttention();
  const closeView = useCallback(() => {
    PluginManager.closePluginView();
  }, []);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={COLORS.background} />
      {mode === 'firstStart' ? (
        <FirstStartScreen
          onDone={() => {
            setMode('tabs');
            loadSettings()
              .then(() => writeExamplesIfDue())
              .catch(() => undefined);
          }}
        />
      ) : mode === 'tabs' && filling ? (
        <ParamsScreen
          script={filling}
          onBack={() => setFilling(null)}
          onRun={input => run(filling.file, input)}
          onClose={closeView}
          onOpenSettings={() => {
            setFilling(null);
            setTab('settings');
          }}
          running={isRunning()}
        />
      ) : mode === 'tabs' ? (
        <>
          <TabBar
            active={tab}
            onSelect={t => {
              setOutputFocus(null);
              setTab(t);
            }}
            onHelp={() => {
              if (tab === 'help') {
                setTab(helpFrom);
              } else {
                setHelpFrom(tab);
                setTab('help');
              }
            }}
            onClose={closeView}
            lastRunBadge={badge}
          />
          {tab === 'scripts' ? (
            <ScriptsScreen onRun={run} onFill={fill} lastRuns={lastRuns} running={isRunning()} onOpenSettings={() => setTab('settings')} />
          ) : tab === 'lastRun' ? (
            <LastRunScreen
              onRunAgain={runAgain}
              onDone={() => setTab('scripts')}
              onShowNote={closeView}
              onOpenSettings={() => setTab('settings')}
              onOpenOutput={path => {
                setOutputFocus(path);
                setTab('outputs');
              }}
            />
          ) : tab === 'data' ? (
            <OwnFilesScreen key="data" area="data" />
          ) : tab === 'outputs' ? (
            <OwnFilesScreen key="outputs" area="outputs" focus={outputFocus} />
          ) : tab === 'settings' ? (
            <SettingsScreen />
          ) : (
            <HelpScreen start={HELP_PAGE_FOR_TAB[helpFrom] ?? null} />
          )}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: COLORS.background},
});

export default App;
