# SKYSHIFT ARENA IV for Android

The first Android build runs the bundled game in Capacitor's Android WebView. Solo play, Auto Recovery and Auto Pickup are available offline. Profile settings and high scores are stored on the device. Online rooms and rankings require a separate server and are disabled in this build.

## Build a debug APK

Install Bun, JDK 21, Android SDK Platform 36 and Android Build Tools 35.0.0. Set `JAVA_HOME` and `ANDROID_HOME` to the installed toolchain.

From the repository root:

```sh
bun install --frozen-lockfile
bun run build:android
cd android
./gradlew assembleDebug
```

Windows uses `gradlew.bat assembleDebug` for the last command. The signed debug APK is written to `android/app/build/outputs/apk/debug/app-debug.apk` relative to the repository root.
