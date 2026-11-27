// Összerakja a teljes Android projektet a build/ mappába (a csomagok mindig az Expo SDK-hoz illő verziók).
// Használat a repó gyökeréből:  node app/setup.mjs
import { execSync } from 'node:child_process';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = dirname(fileURLToPath(import.meta.url)), root = join(app, '..'), out = join(root, 'build');
const run = (command, cwd) => { console.log(`\n> ${command}`); execSync(command, { cwd, stdio: 'inherit', env: { ...process.env, CI: '1' } }); };

rmSync(out, { recursive: true, force: true });
run('npx --yes create-expo-app@latest build --template blank@sdk-58', root);
run('npx expo install expo-location expo-task-manager expo-notifications expo-sqlite expo-linking expo-constants expo-splash-screen react-native-webview react-native-safe-area-context', out);

for (const extra of ['app.json', 'App.tsx', 'index.ts']) rmSync(join(out, extra), { force: true });
for (const item of ['App.js', 'index.js', 'app.config.js', 'src', 'assets']) cpSync(join(app, item), join(out, item), { recursive: true });
// a GPS-számítás és a fordítások ugyanazok a fájlok, mint a weboldalon és a szerveren
for (const shared of ['geo.js', 'i18n.js']) cpSync(join(root, 'web', shared), join(out, 'src', shared));

const pkg = JSON.parse(readFileSync(join(out, 'package.json'), 'utf8'));
pkg.name = 'runner';
pkg.main = 'index.js';
writeFileSync(join(out, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);
console.log('\nDone: build/');
