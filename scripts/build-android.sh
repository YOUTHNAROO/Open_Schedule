#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"

# 1) JAVA_HOME 자동 탐색 (JDK 17 우선)
if [[ -z "${JAVA_HOME:-}" ]]; then
  if [[ -d "/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home" ]]; then
    export JAVA_HOME="/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home"
  elif [[ -d "/usr/local/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home" ]]; then
    export JAVA_HOME="/usr/local/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home"
  elif /usr/libexec/java_home -v 17 >/dev/null 2>&1; then
    export JAVA_HOME="$(/usr/libexec/java_home -v 17)"
  fi
fi

# 2) ANDROID_HOME 자동 탐색
if [[ -z "${ANDROID_HOME:-}" ]] && [[ -d "$HOME/Library/Android/sdk" ]]; then
  export ANDROID_HOME="$HOME/Library/Android/sdk"
fi
export ANDROID_SDK_ROOT="${ANDROID_HOME:-}"
export PATH="${JAVA_HOME:+$JAVA_HOME/bin:}${ANDROID_HOME:+$ANDROID_HOME/platform-tools:}$PATH"

TASK="${1:-assembleDebug}"

cd "$ROOT_DIR"
npx cap sync android

cd "$ROOT_DIR/android"
chmod +x ./gradlew
./gradlew "$TASK"

case "$TASK" in
  assembleDebug)
    echo ""
    echo "✅ Debug APK 생성 완료:"
    echo "   $ROOT_DIR/android/app/build/outputs/apk/debug/app-debug.apk"
    ;;
  assembleRelease)
    echo ""
    echo "✅ Release APK 생성 완료:"
    ls -lh "$ROOT_DIR/android/app/build/outputs/apk/release/"*.apk 2>/dev/null || true
    ;;
  bundleRelease)
    echo ""
    echo "✅ Play Store AAB 생성 완료:"
    ls -lh "$ROOT_DIR/android/app/build/outputs/bundle/release/"*.aab 2>/dev/null || true
    ;;
esac
