#!/usr/bin/env bash
# Telepíti és elindítja a kész APK-t egy Android emulátoron, és ellenőrzi, hogy nem omlik össze.
set -u
adb install -r Runner.apk || { echo "::error::A telepítés nem sikerült"; exit 1; }
adb logcat -c
adb shell am start -W -n ro.runnerapp.cluj/.MainActivity
sleep 40
pid=$(adb shell pidof ro.runnerapp.cluj | tr -d '\r')
texts=""
for _ in 1 2 3 4; do
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  texts=$(adb shell cat /sdcard/ui.xml | grep -oE '(text|content-desc)="[^"]+"' | head -14 | tr '\n' ' ')
  echo "$texts" | grep -qi "sign up" && break
  sleep 15
done
crash=$(adb logcat -d | grep -E -A12 "FATAL EXCEPTION|E ReactNativeJS" | head -40 | sed 's/%/%25/g' | awk '{printf "%s%%0A", $0}')
echo "::notice title=Képernyő::${texts:-nincs szöveg}"
if [ -z "$pid" ] || [ -n "$crash" ]; then echo "::error title=Összeomlás::${crash:-az app nem fut}"; exit 1; fi
if echo "$texts" | grep -qi "sign up"; then echo "::notice title=Eredmény::Az app elindult, és betöltötte az éles weboldal kezdőképernyőjét."
else echo "::error::Nem jelent meg a Runner kezdőképernyője"; exit 1; fi
