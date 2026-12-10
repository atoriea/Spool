# Spool

[English](README.md) · [한국어](README.ko.md) · [日本語](README.ja.md)

Chrome에서 YouTube 영상과 음성을 MP4 또는 MP3로 저장합니다. 다운로드와 변환은 브라우저에서 처리합니다.

## 설치

1. [최신 릴리스](https://github.com/atoriea/Spool/releases/latest)에서 **Spool.zip**을 받아 압축을 푸세요.
2. **Chrome 148 이상**에서 `chrome://extensions`를 열고 **개발자 모드**를 켜세요.
3. **압축해제된 확장 프로그램을 로드합니다**를 눌러 `manifest.json`이 들어 있는 폴더를 선택하세요.

YouTube 영상에서 Spool을 열거나 링크를 붙여넣으세요. MP4 또는 MP3를 선택해 화질이나 음질을 정한 뒤 **다운로드**를 누르세요. 팝업을 닫아도 저장이 계속되며 **저장 기록**에서 확인할 수 있습니다.

Spool은 Chrome의 표시 언어에 따라 영어, 한국어, 일본어로 표시됩니다.

## 개발

`npm ci`와 `npm run build`를 실행한 뒤 Chrome에서 `extension` 폴더를 로드하세요. 다운로드 엔진 테스트는 `npm test`로 실행합니다.

[서드파티 라이선스 및 고지](extension/vendor/NOTICE.md)
