# Spool

[English](README.md) · [한국어](README.ko.md) · [日本語](README.ja.md)

Chrome에서 YouTube 영상과 음성을 MP4 또는 MP3로 저장합니다. 다운로드와 변환은 브라우저에서 처리합니다.

## Windows 설치

1. **Spool-Setup.exe**를 실행합니다. 자동 업데이트를 원하면 체크박스를 선택하고 **설치 준비**를 누릅니다. 설치 파일은 `문서\Spool\Extension`에 저장됩니다. [최신 릴리스](https://github.com/atoriea/Spool/releases/latest)
2. 자동으로 열리는 **Chrome 148 이상**의 확장 프로그램 화면에서 **개발자 모드**를 켜고 **압축해제된 확장 프로그램을 로드합니다**를 누릅니다.
3. 폴더 선택 창에 복사된 경로를 붙여넣고 선택합니다. Chrome 도구 모음의 **확장 프로그램** 메뉴에서 **Spool**을 열 수 있습니다.

이 Chrome 등록 단계는 처음 한 번 필요합니다. 설치 창의 **경로 복사**와 **Chrome 열기** 버튼을 다시 사용할 수 있습니다.

### ZIP으로 설치

최신 릴리스에서 **Spool.zip**을 내려받아 압축을 풉니다. Chrome에서 `chrome://extensions`를 열어 **개발자 모드**를 켠 뒤 **압축해제된 확장 프로그램을 로드합니다**로 `manifest.json`이 있는 폴더를 선택합니다.

## 업데이트

Windows 설치 도구에서 자동 업데이트를 선택하면 Spool이 Chrome 실행 중에 약 6시간마다 업데이트를 확인합니다. GitHub에 게시된 ZIP의 체크섬을 확인하고, Spool에서 저장 중인 작업이 끝나면 적용합니다. 권한이 변경되는 버전은 직접 설치해야 합니다.

자동 업데이트를 끄려면 `%LOCALAPPDATA%\Spool\Spool Setup.exe`를 다시 열고 체크박스를 해제한 뒤 **설치 준비**를 누릅니다. ZIP으로 설치한 경우에는 패널의 업데이트 링크에서 새 **Spool.zip**을 받아 기존 확장 프로그램 폴더에 풀고, `chrome://extensions`에서 Spool을 새로고침합니다.

## 영상 또는 오디오 저장

1. YouTube 영상이나 Shorts를 열고 **Spool** 아이콘을 눌러 사이드 패널을 엽니다. 다른 영상을 저장하려면 링크를 붙여넣거나 영상 제목 옆 링크 아이콘을 눌러 주소를 바꿉니다.
2. 영상은 **MP4**, 오디오만 저장하려면 **MP3**를 선택합니다. 아래 드롭다운에서 화질이나 음질을 고릅니다.
3. **다운로드**를 누릅니다. 패널을 닫아도 저장은 계속됩니다. **저장 기록**에서 완료·실패 상태를 보고, 실패한 작업은 다시 시도할 수 있습니다. 폴더 아이콘을 누르면 저장된 파일의 위치가 열립니다.

파일 이름은 영상 제목을 사용합니다. 기본 저장 위치는 Chrome 다운로드 폴더 안의 `Spool` 폴더입니다. **저장 기록** 옆 슬라이더 아이콘으로 **다운로드 설정**을 열면 Chrome 기본 폴더를 사용하거나 저장할 때마다 위치를 고를 수 있습니다.

Spool은 Chrome의 표시 언어에 따라 영어, 한국어, 일본어로 표시됩니다.

## 개발

`npm ci`와 `npm run build`를 실행한 뒤 Chrome에서 `extension` 폴더를 로드하세요. 다운로드 엔진 테스트는 `npm test`로 실행합니다.

Windows 설치 도구를 빌드하려면 `extension` 폴더의 내용으로 `Spool.zip`을 만든 뒤 `./scripts/build-windows-setup.ps1`을 실행합니다.

[서드파티 라이선스 및 고지](extension/vendor/NOTICE.md)
