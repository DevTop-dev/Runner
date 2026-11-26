// Android keret: a felület a Runner weboldal, a futásmérés (lezárt képernyőnél is) natív.
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import Storage from 'expo-sqlite/kv-store';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, KeyboardAvoidingView, Pressable, Share, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { discardRun, finishRun, getPoints, locate, resumeRun, snapshot, startRun } from './src/tracker';

const BUILT_IN = clean(Constants.expoConfig?.extra?.serverUrl || '');
const ORANGE = '#FF6B00';

function clean(url) {
  const m = String(url).trim().match(/^(?:https:\/\/)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)\/?$/i);
  return m ? `https://${m[1].toLowerCase()}` : '';
}

// Csak ezeket kérheti a weboldal a telefontól
const COMMANDS = {
  locate: () => locate(),
  start: (args) => startRun(args),
  snapshot: () => snapshot(),
  points: () => getPoints(),
  finish: () => finishRun(),
  discard: () => discardRun(),
  share: ({ text }) => Share.share({ message: String(text) }).then(() => null),
};

const Button = ({ title, onPress }) => (
  <Pressable onPress={onPress} style={({ pressed }) => [s.button, pressed && { opacity: 0.7 }]}>
    <Text style={s.buttonText}>{title}</Text>
  </Pressable>
);

function Setup({ onSave }) {
  const [text, setText] = useState(''), [error, setError] = useState('');
  return (
    <View style={s.center}>
      <Text style={s.title}>RUNNER</Text>
      <Text style={s.text}>Írd be a Runner szerver címét (az edződtől vagy az üzemeltetőtől kapod).</Text>
      <TextInput style={s.input} value={text} onChangeText={setText} autoCapitalize="none" autoCorrect={false}
        keyboardType="url" placeholder="runner.valami.workers.dev" placeholderTextColor="#7A4A20" />
      {error ? <Text style={s.text}>{error}</Text> : null}
      <Button title="Mentés" onPress={() => (clean(text) ? onSave(clean(text)) : setError('Hibás cím.'))} />
    </View>
  );
}

function Shell() {
  const web = useRef(null), loaded = useRef(false), invite = useRef(null);
  const [server, setServer] = useState(() => BUILT_IN || Storage.getItemSync('server') || '');
  const [failed, setFailed] = useState(false), [attempt, setAttempt] = useState(0);
  const link = Linking.useURL();
  const run = (js) => web.current?.injectJavaScript(`${js}; true;`);
  const openInvite = () => {
    if (!loaded.current || !invite.current) return;
    run(`location.hash = '#/join/${invite.current}'`);
    invite.current = null;
  };

  useEffect(() => { resumeRun().catch((e) => console.warn('Runner:', e.message)); }, []);
  useEffect(() => {
    const code = link?.match(/join\/([A-Za-z0-9]{8})(?![A-Za-z0-9])/)?.[1];
    if (code) { invite.current = code.toUpperCase(); openInvite(); }
  }, [link]);
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!loaded.current || failed) return false;
      run(`if (history.state && history.state.d > 0) history.back(); else window.ReactNativeWebView.postMessage('{"cmd":"exit"}')`);
      return true;
    });
    return () => back.remove();
  }, [failed]);

  const ours = (url) => url === server || url.startsWith(`${server}/`);

  const onMessage = async ({ nativeEvent }) => {
    if (!ours(nativeEvent.url)) return;
    let message;
    try { message = JSON.parse(nativeEvent.data); } catch { return; }
    if (message.cmd === 'exit') { BackHandler.exitApp(); return; }
    let reply;
    try {
      if (!Object.prototype.hasOwnProperty.call(COMMANDS, message.cmd)) throw new Error('Ismeretlen parancs.');
      reply = { id: message.id, ok: true, data: (await COMMANDS[message.cmd](message.args || {})) ?? null };
    } catch (e) { reply = { id: message.id, ok: false, error: e.message }; }
    run(`window.__runnerReply && window.__runnerReply(${JSON.stringify(reply)})`);
  };

  if (!server) return <Setup onSave={(url) => { Storage.setItemSync('server', url); setServer(url); }} />;
  if (failed) {
    return (
      <View style={s.center}>
        <Text style={s.title}>RUNNER</Text>
        <Text style={s.text}>Nem érem el a szervert. Ellenőrizd az internetet. A folyamatban lévő futás mérése közben is megy tovább.</Text>
        <Button title="Újra" onPress={() => { setFailed(false); setAttempt(attempt + 1); }} />
        {!BUILT_IN ? <Button title="Szerver címének módosítása" onPress={() => { Storage.removeItemSync('server'); setServer(''); setFailed(false); }} /> : null}
      </View>
    );
  }
  return (
    <KeyboardAvoidingView style={s.fill} behavior="padding">
      <WebView
        key={attempt}
        ref={web}
        source={{ uri: `${server}/` }}
        style={s.fill}
        containerStyle={s.fill}
        originWhitelist={['https://*']}
        domStorageEnabled
        setSupportMultipleWindows={false}
        overScrollMode="never"
        startInLoadingState
        renderLoading={() => <View style={[StyleSheet.absoluteFill, s.center]}><ActivityIndicator size="large" color={ORANGE} /></View>}
        onMessage={onMessage}
        onLoadStart={() => { loaded.current = false; }}
        onLoadEnd={() => { loaded.current = true; openInvite(); }}
        onError={() => setFailed(true)}
        onHttpError={({ nativeEvent }) => { if (nativeEvent.url === `${server}/`) setFailed(true); }}
        onShouldStartLoadWithRequest={({ url }) => {
          if (ours(url)) return true;
          Linking.openURL(url).catch(() => {});
          return false;
        }}
      />
    </KeyboardAvoidingView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" backgroundColor="#000000" />
      <SafeAreaView style={s.fill}><Shell /></SafeAreaView>
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#000000' },
  center: { flex: 1, backgroundColor: '#000000', alignItems: 'center', justifyContent: 'center', padding: 28, gap: 16 },
  title: { color: ORANGE, fontSize: 44, fontWeight: '900', fontStyle: 'italic', letterSpacing: 3 },
  text: { color: '#FFB06A', fontSize: 16, textAlign: 'center' },
  input: { alignSelf: 'stretch', color: '#FFC999', borderWidth: 1.5, borderColor: ORANGE, borderRadius: 14, padding: 14, fontSize: 16 },
  button: { alignSelf: 'stretch', backgroundColor: ORANGE, borderRadius: 14, padding: 16, alignItems: 'center' },
  buttonText: { color: '#000000', fontWeight: '900', fontSize: 16 },
});
