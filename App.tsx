/**
 * SuperRunner's shell: first start (permissions explained, §3.4.1), then the tab bar with Scripts,
 * Last run, Settings and help. Runs and their results live in runner/runController.ts, so they survive
 * closing and reopening the plugin view. Settings load once at start (they need FILE:READ).
 */
import React, {useCallback, useEffect, useState} from 'react';
import {StatusBar, StyleSheet, View} from 'react-native';
import {PluginManager} from 'sn-plugin-lib';
import TabBar, {AppTab} from './src/ui/TabBar';
import FirstStartScreen from './src/screens/FirstStartScreen';
import ScriptsScreen from './src/screens/ScriptsScreen';
import LastRunScreen from './src/screens/LastRunScreen';
import HelpScreen from './src/screens/HelpScreen';
import {HELP_PAGE_FOR_TAB} from './src/domain/helpTopics';
import SettingsScreen from './src/screens/SettingsScreen';
import {FILE_READ_PERMISSION, FILE_WRITE_PERMISSION, hasPluginPermission} from './src/supernote/pluginPermissions';
import {getRunState, isRunning, needsAttention, startRun, subscribeRun} from './src/runner/runController';
import {loadSettings} from './src/runner/settingsStore';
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
  const [, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    loadPolicy().catch(() => undefined);
    (async () => {
      const read = await hasPluginPermission(FILE_READ_PERMISSION);
      const write = await hasPluginPermission(FILE_WRITE_PERMISSION);
      if (alive) {setMode(read && write ? 'tabs' : 'firstStart');}
      if (read) {await loadSettings();}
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

  const run = useCallback((file: string) => {
    if (isRunning()) {return;}
    setLastRuns(prev => ({...prev, [file]: Date.now()}));
    setTab('lastRun');
    void startRun(file);
  }, []);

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
            loadSettings().catch(() => undefined);
          }}
        />
      ) : mode === 'tabs' ? (
        <>
          <TabBar
            active={tab}
            onSelect={setTab}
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
            <ScriptsScreen onRun={run} lastRuns={lastRuns} running={isRunning()} onOpenSettings={() => setTab('settings')} />
          ) : tab === 'lastRun' ? (
            <LastRunScreen onRunAgain={run} onDone={() => setTab('scripts')} onShowNote={closeView} onOpenSettings={() => setTab('settings')} />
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
