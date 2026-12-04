# 유스나루 Android 앱 빌드 및 배포 가이드

Capacitor 6 기반으로 `public/` 웹앱(예약 + 커뮤니티 + 관리자)을 Android 앱(`kr.or.youthnaroo.space`)으로 패키징했습니다.

## 1. 앱 기본 정보

| 항목 | 값 |
|---|---|
| 패키지 ID | `kr.or.youthnaroo.space` |
| 앱 이름 | `유스나루` |
| 앱 내부 Origin | `https://space.youthnaroo.or.kr` (로컬 번들 서빙 + 공유 링크 일치) |
| SDK 버전 | `minSdk 23` / `targetSdk 35` / `compileSdk 36` |
| 네이티브 기능 | 뒤로가기(모달→히스토리→홈→두 번 눌러 종료), Android 15+ Edge-to-Edge 안전영역·키보드 대응, 딥링크(`space.youthnaroo.or.kr`), OneSignal 네이티브 푸시 브리지 |

## 2. 빌드 명령어

`scripts/build-android.sh`가 JDK 17(`/opt/homebrew/opt/openjdk@17`)과 Android SDK(`~/Library/Android/sdk`)를 자동으로 잡아 `npx cap sync android` + Gradle 빌드를 한 번에 수행합니다.

```bash
# 1) 테스트/내부 공유용 Debug APK
npm run android:apk
# 출력: android/app/build/outputs/apk/debug/app-debug.apk

# 2) USB 연결된 Android 기기에 바로 설치
npm run android:install

# 3) 릴리스 서명 APK (android/keystore.properties 설정 후)
npm run android:release-apk
# 출력: android/app/build/outputs/apk/release/app-release.apk

# 4) Google Play Store 업로드용 AAB (android/keystore.properties 설정 후)
npm run android:aab
# 출력: android/app/build/outputs/bundle/release/app-release.aab
```

> `public/` 코드를 수정한 뒤에는 위 빌드 명령을 다시 실행하면 자동으로 `android/`에 반영됩니다.

## 3. 네이티브 푸시 알림(OneSignal + FCM) 활성화

서버(`supabase/functions/admin-auth`)는 이미 OneSignal `external_id` 기반으로 푸시를 발송하므로 **백엔드 수정 없이** 아래 2가지만 추가하면 Android 네이티브 푸시가 즉시 작동합니다.

1. **Firebase 콘솔 → 프로젝트 설정 → Android 앱 추가**
   - 패키지 이름: `kr.or.youthnaroo.space`
   - 다운로드한 `google-services.json`을 `android/app/google-services.json`에 저장 (gitignore 대상)
   - `android/app/build.gradle`이 파일 존재를 자동 감지해 `com.google.gms.google-services` 플러그인을 적용합니다.
2. **OneSignal 대시보드 → Settings → Platforms → Google Android (FCM)**
   - Firebase 서비스 계정 JSON(Firebase 콘솔 → 프로젝트 설정 → 서비스 계정 → 새 비공개 키 생성)을 업로드합니다.
3. `npm run android:apk`로 다시 빌드하면 로그인 시 `OneSignalPush` 네이티브 플러그인이 자동으로 기기를 등록합니다.

## 4. 릴리스 서명 설정 (APK 정식 배포 / Google Play)

```bash
# 1) 릴리스 키스토어 1회 생성 (비밀번호와 파일은 반드시 안전하게 백업)
/opt/homebrew/opt/openjdk@17/bin/keytool -genkey -v \
  -keystore android/app/youthnaroo-release.jks \
  -keyalg RSA -keysize 2048 -validity 10000 -alias youthnaroo

# 2) 서명 설정 파일 작성 (gitignore 대상)
cp android/keystore.properties.example android/keystore.properties
# storePassword / keyPassword 값 입력 후 빌드:
npm run android:release-apk   # 또는 npm run android:aab
```

> 버전 업데이트 시 `android/app/build.gradle`의 `versionCode`(정수 +1)와 `versionName`을 올려주세요.
