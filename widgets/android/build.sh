#!/bin/bash
set -eu
cd "$(dirname "$0")"
export ANDROID_HOME=${ANDROID_HOME:-$HOME/Library/Android/sdk}
tools="$ANDROID_HOME/build-tools/35.0.0"
gradleBin=${GRADLE_BIN:-$(command -v gradle || find "$HOME/.gradle/wrapper/dists" -path '*/gradle-8.11.1/bin/gradle' -print -quit)}
"$gradleBin" assembleRelease "$@"
umask 077
keys=../../.lj-signing.local
mkdir -p "$keys"
if [ ! -f "$keys/today.p12" ]; then
  openssl rand -base64 32 > "$keys/pass"
  keytool -genkeypair -alias today -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=LJ Today" -keystore "$keys/today.p12" -storepass:file "$keys/pass"
fi
"$tools/apksigner" sign --ks "$keys/today.p12" --ks-pass "file:$keys/pass" --out LJ-Today.apk build/outputs/apk/release/*-release-unsigned.apk
"$tools/apksigner" verify LJ-Today.apk
