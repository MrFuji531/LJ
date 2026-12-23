#!/bin/bash
set -eu
cd "$(dirname "$0")"
source ../../.env.production
sdk=${ANDROID_HOME:-$HOME/Library/Android/sdk}
tools="$sdk/build-tools/35.0.0"
jar="$sdk/platforms/android-35/android.jar"
out=$(mktemp -d)
mkdir "$out/classes"
echo "package app.lj.today; class Config {static final String URL=\"$VITE_SUPABASE_URL/functions/v1/lj-today\", ANON=\"$VITE_SUPABASE_ANON_KEY\";}" > "$out/Config.java"
"$tools/aapt2" compile --dir res -o "$out/res.zip"
"$tools/aapt2" link -I "$jar" --manifest AndroidManifest.xml --java "$out" -o "$out/base.apk" "$out/res.zip"
javac -source 8 -target 8 -classpath "$jar" -d "$out/classes" *.java "$out/Config.java" "$out/app/lj/today/R.java"
"$tools/d8" --min-api 26 --lib "$jar" --output "$out" "$out"/classes/app/lj/today/*.class
(cd "$out" && zip -q base.apk classes.dex)
"$tools/zipalign" -p 4 "$out/base.apk" "$out/ready.apk"
umask 077
keys=../../.lj-signing.local
mkdir -p "$keys"
if [ ! -f "$keys/today.p12" ]; then
  openssl rand -base64 32 > "$keys/pass"
  keytool -genkeypair -alias today -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=LJ Today" -keystore "$keys/today.p12" -storepass:file "$keys/pass"
fi
"$tools/apksigner" sign --ks "$keys/today.p12" --ks-pass "file:$keys/pass" --out LJ-Today.apk "$out/ready.apk"
"$tools/apksigner" verify LJ-Today.apk
