# 학교 특별실 예약

학교 특별실과 방과후 시간표를 관리하고, 교직원이 개인 접속 코드로 빈 시간대를 예약하는 웹앱입니다. 학교 운영 시 Vercel의 서버 기능이 Google Apps Script를 거쳐 Google 스프레드시트에 예약을 기록합니다.

## 시작하기

Node.js 22 이상을 사용합니다. Windows PowerShell에서 이 폴더를 열고 실행합니다.

```powershell
npm.cmd run dev
```

[로컬 데모 열기](http://127.0.0.1:4173). 미래 날짜의 빈 시간대를 선택한 뒤 개인 코드 `123456`을 입력하면 예약할 수 있습니다. 관리자 데모 비밀번호는 `demo-admin-2027`입니다. 데모 예약은 개발용 컴퓨터에 저장됩니다.

## GitHub에 올릴 파일

압축을 풀고 `special-room-booking` **폴더 안의 내용**을 새 GitHub 저장소의 루트에 업로드합니다. `package.json`과 `vercel.json`이 최상단에 놓이면 됩니다. `gas-dist`의 두 파일은 Apps Script 설치에 바로 사용할 수 있으며 GitHub의 소스에는 `gas` 폴더가 들어갑니다. GitHub 웹에서 업로드할 경우 `gas-dist`는 제외해도 됩니다.

| 파일·폴더 | 역할 |
| --- | --- |
| `public/` | PC·모바일 화면과 관리자 메뉴 |
| `api/`, `server/` | Vercel에서 실행하는 예약 중계 및 인증 |
| `gas/`, `shared/` | 시트 저장소와 예약·일괄 등록 규칙 |
| `gas-dist/` | Apps Script 편집기에 복사할 빌드 결과 |
| `scripts/`, `test/` | 로컬 실행, 빌드, 비밀값 생성, 자동 검수 |

GitHub에 운영 비밀번호, 비밀 키, 발급한 교직원 코드, 실제 예약 데이터를 올리지 않습니다. GitHub의 비밀값 탐지와 별개로 설치 단계에서 안내하는 위치에 직접 입력합니다.

## Google 스프레드시트 및 Apps Script

1. 학교 운영 계정으로 빈 Google 스프레드시트를 만듭니다. 시트 주소의 `/d/`와 `/edit` 사이 문자열을 스프레드시트 ID로 확인합니다. 시트 편집 권한은 운영 담당자에게만 부여합니다.

2. 압축에 포함된 `gas-dist/Code.gs`를 Apps Script 코드 파일에, `gas-dist/appsscript.json`을 프로젝트 매니페스트에 복사합니다. 소스를 수정한 뒤에는 `npm.cmd run build`로 두 파일을 다시 생성합니다. Apps Script의 프로젝트 설정에서 매니페스트 표시를 켤 수 있습니다. 고급 서비스 목록에 Google Sheets API가 표시되는지 확인합니다.

3. `npm.cmd run secret -- key`를 두 번 실행해 서로 다른 두 값을 만듭니다. Apps Script의 프로젝트 설정 → 스크립트 속성에 `SPREADSHEET_ID`, `RPC_SECRET`, `PIN_PEPPER`를 추가합니다. `RPC_SECRET`은 Vercel에도 동일한 값을 설정합니다. `PIN_PEPPER`는 Apps Script에만 둡니다.

4. Apps Script 편집기에서 `initializeSchool`을 실행하고 요청된 권한을 승인합니다. 예약, 반복 규칙, 학사일정 등에 필요한 탭이 만들어집니다. 재실행해도 기존 예약을 지우지 않습니다.

5. 배포 → 새 배포 → 웹 앱에서 실행 계정을 배포자로 지정합니다. Vercel 중계 함수가 Google 로그인 없이 호출할 수 있는 접근 범위로 배포하고 `/exec` 주소를 기록합니다. 요청 데이터는 앱의 서버 서명 검사를 통과해야 처리됩니다. 기관 정책으로 해당 공개 범위가 금지된 경우 학교 Workspace 관리자에게 배포 정책을 확인합니다.

[Apps Script 웹 앱 배포](https://developers.google.com/apps-script/guides/web) · [고급 Sheets 서비스](https://developers.google.com/apps-script/advanced/sheets) · [Content Service 응답](https://developers.google.com/apps-script/guides/content)

## GitHub 및 Vercel 배포

1. `special-room-booking` 프로젝트를 학교 운영용 GitHub 저장소에 올립니다. `.demo-data.json`, 인증 설정값, 교직원에게 발급한 코드 파일은 제외합니다.

2. Vercel에서 해당 저장소를 가져옵니다. 프레임워크는 `Other`를 선택하고 루트 디렉터리는 `package.json`과 `vercel.json`이 있는 위치로 지정합니다. 빌드 명령과 출력 폴더는 `vercel.json`의 `npm run build`, `dist`를 사용합니다.

3. `npm.cmd run secret -- admin`을 실행해 운영 관리자 비밀번호의 검증값을 생성합니다. Vercel 프로젝트 환경 변수에 아래 값을 넣고 배포합니다.

| Vercel 환경 변수 | 설정값 |
| --- | --- |
| `GAS_URL` | Apps Script 웹 앱의 `/exec` 주소 |
| `RPC_SECRET` | Apps Script와 동일한 서버 서명 키 |
| `ADMIN_PASSWORD_HASH` | 비밀번호 생성 명령의 `scrypt:`로 시작하는 값 전체 |
| `APP_ORIGIN` | 운영 주소의 출처. 예 `https://rooms.example.kr`. 마지막 `/` 없이 입력 |
| `SCHOOL_CODE_HASH` | 공통 코드 사용 시 `npm.cmd run secret -- school`로 생성한 검증값 |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_HOSTED_DOMAIN` | Workspace 접근 정책을 적용할 때 설정 |

`APP_ORIGIN`을 지정하면 해당 주소에서만 앱 요청을 보낼 수 있습니다. 별도 미리보기 배포를 운영할 때는 미리보기 환경에 해당 출처와 별도의 테스트 시트를 설정합니다. 운영 비밀번호를 바꾸려면 `ADMIN_PASSWORD_HASH`를 교체한 뒤 다시 배포합니다. 기존 관리자 세션은 새 배포에서 무효화됩니다.

[Vercel 환경 변수](https://vercel.com/docs/environment-variables) · [Vercel 함수](https://vercel.com/docs/functions/functions-api-reference)

## 학교별 초기 설정

1. 운영 주소에서 관리자 메뉴로 들어갑니다. 특별실과 운영 요일·시간을 등록하고 교시 설정을 학교 시간표와 맞춥니다. 기본 방과후 시간은 14:40~15:40, 15:40~16:40, 16:40~17:40입니다.

2. 사용 주체 메뉴에서 학년별 학급 수로 학급 목록을 만들고 전담, 특수학급, 방과후 담당 등의 사용 주체를 추가합니다. 교직원 실명 없이 운영할 수 있습니다.

3. 사용 주체마다 개인 접속 코드를 발급합니다. 같은 학급에 여러 코드를 발급해도 예약 수정 권한은 각각 별도입니다. 코드 원문은 발급 화면에서 한 번만 확인·다운로드할 수 있습니다.

4. 운영 정책에서 예약 허용 기간과 최대 이용 시간, 학기·학년도 기간을 지정합니다. 학사일정에서 공휴일·대체공휴일·방학과 특별실 이용 제한을 등록합니다.

| 조회 범위 | 접속 흐름 |
| --- | --- |
| 현황 공개 | 주소에 접속하면 시간표를 조회하고, 예약 저장에는 개인 접속 코드 사용 |
| 학교 공통 코드 | 학교 공통 코드로 조회 권한을 얻고, 예약 저장에는 개인 접속 코드 사용 |
| Google Workspace 도메인 | 학교 계정으로 조회 권한을 얻고, 예약 저장에는 개인 접속 코드 사용 |

공개 조회 정책에서는 링크를 아는 외부 방문자도 특별실 일정과 사용 주체를 볼 수 있습니다. Workspace 제한을 사용하려면 Google Cloud에서 웹 애플리케이션 OAuth 클라이언트를 만들고 승인된 리디렉션 URI를 `APP_ORIGIN` 뒤에 `/api/rpc?oauth=callback`을 붙인 주소로 등록합니다. 앱은 Google이 서명한 인증 토큰의 학교 도메인을 확인합니다. 예약 데이터에는 이메일과 Google 계정 ID를 저장하지 않습니다. [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect)

## 학기·학년도 일괄 예약

1. 관리자 → 일괄 예약에서 공통 기간과 반복 유형을 선택합니다. 학기 반복을 쓸 때는 먼저 운영 정책에서 학기를 추가합니다. 각 행의 시작일과 종료일을 입력하면 그 행에 해당 기간을 적용합니다.

2. 웹 표를 직접 작성하거나 XLSX·CSV 양식을 내려받아 입력합니다. 엑셀이나 Google 스프레드시트의 표를 바로 붙여넣을 수도 있습니다. 주간 시간표 붙여넣기에서는 첫 열에 교시, 다음 다섯 열에 월요일부터 금요일을 배치합니다. 셀 안에 `사용 주체 | 수업명` 형식으로 예외 사용 주체를 지정할 수 있습니다.

3. 예약 유형별 제외일을 확인합니다. 방학 중에 운영할 프로그램은 방과후 예약 유형의 방학 제외를 해제합니다. 격주 반복은 적용 시작일이 포함된 월요일 기준 주차부터 계산합니다.

4. 검증·미리보기에서 생성 건수, 입력 오류, 실제 날짜별 충돌을 확인합니다. 충돌이 있으면 교시를 수정해 다시 확인하거나 충돌 없는 건만 등록합니다. 기존 예약 대체를 선택하면 확인 문구를 입력합니다.

5. 작업이 저장되면 일괄 등록 이력에서 수정하거나 취소할 수 있습니다. 한 회차만 변경·취소한 경우 이후 같은 배치의 수정에서 예외가 유지됩니다. 한 작업의 입력은 원본 500행, 생성 예약 5,000건까지입니다.

## 백업 복구와 업데이트

- 백업·학년도 메뉴에서 설정과 예약을 JSON으로 저장합니다. 예약 목록만 필요할 때는 기간을 지정해 XLSX 또는 CSV로 내보냅니다.

- 같은 설치에 복구하면 아직 존재하는 예약 ID와 사용 주체가 일치할 때 기존 소유자를 연결합니다. 새 설치에 복구한 과거 예약은 관리자 권한으로 관리하고, 운영 접속 코드는 새로 발급합니다. 복구에는 세션과 인증 비밀값이 포함되지 않습니다.

- 새 학년도 설정 복사는 교시와 특별실을 이어 쓰고 학기 기간을 새 해로 옮깁니다. 과거 예약은 날짜로 조회할 수 있습니다.

- 업데이트할 때 JSON 백업을 받은 다음 `npm run build`로 생성한 Apps Script 코드를 적용하고, 기존 배포를 새 버전으로 업데이트합니다. 같은 소스 버전으로 Vercel을 다시 배포합니다.

운영 전 학교 계정으로 예약 등록·수정·취소와 접근 정책을 실제 스프레드시트에 연결해 확인합니다. 대량 작업과 조회 빈도는 Apps Script 및 Google Sheets API에 적용되는 할당량의 영향을 받습니다. [Apps Script 할당량](https://developers.google.com/apps-script/guides/services/quotas) · [Sheets API 사용 한도](https://developers.google.com/workspace/sheets/api/limits)

## 배포 직후 확인

1. 운영 주소에서 **관리자**를 눌러 설정한 비밀번호로 로그인합니다. 테스트용 특별실과 사용 주체를 한 개씩 추가합니다.
2. 해당 사용 주체의 개인 접속 코드를 발급합니다. 시크릿 창에서 운영 주소를 열고 미래 날짜의 빈 시간대를 선택한 뒤 발급 코드로 예약합니다.
3. Google 스프레드시트의 `Reservations` 탭에 기록이 생기는지 확인합니다. 브라우저를 새로고침한 뒤 같은 예약이 시간표와 내 예약에 표시되는지도 확인합니다.
4. 막히면 Apps Script의 **실행** 기록과 Vercel의 **Logs**를 확인합니다. `GAS_URL`의 끝은 `/exec`여야 합니다. `RPC_SECRET`은 두 곳에서 같아야 하고 `APP_ORIGIN`은 주소창의 출처와 일치해야 합니다.

## 검수 상태

로컬 화면, 예약 엔진, Vercel에서 Apps Script로 보내는 요청 형식을 확인했습니다. 실제 학교 계정과 연결된 운영 웹 앱은 학교별 Google 스프레드시트와 배포를 설정한 뒤 위 절차로 검증합니다. `npm.cmd test`로 자동 검수를, `npm.cmd run build`로 운영 빌드를 실행할 수 있습니다.

