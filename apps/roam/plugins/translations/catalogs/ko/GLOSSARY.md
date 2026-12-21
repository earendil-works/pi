# Korean: style and glossary

How the Korean catalogs (`ko`) read, so every catalog reads as one app: the first pass an agent writes, the texts an
agent adds with a new key, and a translator's corrections all follow it. A term it lacks: choose the most common Korean
software term, use it everywhere, and add it here in the same change. The README's "Translating" says how the work
goes.

## Style

- **Register:** sentences (notes, explanations, errors, confirmations) in the polite formal style, `-습니다` /
  `-ㅂ니다`, requests as `-세요`. Labels (buttons, menu items, column headings, tick labels, titles) are nouns or noun
  phrases, no ending: `Save` → `저장`, `Rename` → `이름 바꾸기`, `Delete session` → `세션 삭제`.
- **Address:** no pronoun (no 당신); `your settings` → `설정`, or `내 설정` where the contrast matters.
- **Questions in confirmations:** `Delete "${name}"?` → `'${name}'을(를) 삭제할까요?`; a particle after a
  placeholder takes both forms, `을(를)`, `이(가)`, `은(는)`, `과(와)`, `(으)로`, since the value's last sound is
  unknown.
- **Errors and refusals:** `You may not read that meter.` → `이 미터를 읽을 권한이 없습니다.`
- **Punctuation and spacing:** Western punctuation, Korean word spacing; quotes `'…'` for names and titles; ellipsis
  `…`. No full stop on labels; sentences end with `.`.
- **Kept as is:** product and protocol names and code: Pi, Pi Roam, Radius, MCP, SSH, Git, GitHub, npm, Node,
  AGENTS.md, JSON, URL, HTTP, API, OAuth; file names, commands, keys, anything in backticks; keyboard keys.
- **Placeholders:** every `${…}` of the English stays, its expression unchanged; move it where Korean word order needs
  it. A sentence is one message with its values as parameters (a card's verb takes its object: `Opened by ${person}` →
  `${person}이(가) 시작`); where the code still builds a text from pieces in English order, phrase each piece to read whole
  and report it, never a dangling label.
- **Counts:** no plural: one text for every count, with a counter: 개 (most things), 명 (people), 건 (messages,
  changes, requests), 대 (machines), 번 (times), 줄 (lines), 일 / 시간 / 분 / 초; a parameter the text no longer
  needs keeps its place as `_count`. Numbers through `formatNumber(n)`.
- **Dates, times, money, bytes, percentages:** the same helpers and `Intl` options as the German catalog;
  `toLocaleString("de")` there becomes `toLocaleString("ko")`.
- **Cards** (a tool call's line): no ending; done and under way as a noun phrase and `… 중` (`보드 만들기 완료` /
  `보드 만드는 중`). Every done card ends in `완료`, a run summary's parts too (`명령 2개 실행 완료, 파일 3개 읽기 완료`);
  failed ones in `실패`.
- **Under way** (`Connecting…`, a status): a status alone takes the verbal noun and `중…` (`연결 중…`, `설치 중…`,
  `로그인 중…`, `다시 시도 중…`); with a complement that needs a particle, the verb (`Radius에 연결하는 중…`,
  `세션을 만드는 중…`); a native verb always `-는 중` (`불러오는 중…`, `읽는 중…`).
- **Failures:** `Couldn't X.` / `The X failed.` → `X하지 못했습니다.` (a label: `X하지 못함`); `can't` (not possible) →
  `X할 수 없습니다`; `Failed` as a state → `실패`. A command or program that fails is the subject: `키 명령이
  실패했습니다.`
- **Here:** `여기서` (not `여기에서`), `여기 있는 …` for `… here`; `here and below` → `여기와 그 아래`; `meanwhile` →
  `그사이`.

## Glossary

| English | Korean | Notes |
| --- | --- | --- |
| Pi | Pi | never translated |
| Global (the top place) | 전역 | |
| workspace; place (a workspace or Global) | 워크스페이스; 위치 | |
| location (a machine and a folder) | 작업 위치 | |
| project; session | 프로젝트; 세션 | |
| thing | 항목 | anything kept in a place |
| kind (of thing); configuration | 종류; 구성 | |
| agent; main agent; subagent | 에이전트; 메인 에이전트; 하위 에이전트 | |
| agent network; Agent to agent | 에이전트 네트워크; 에이전트 간 통신 | |
| person, people; member; owner; group | 사용자; 멤버; 소유자; 그룹 | |
| role; Viewer / Participant / Editor / Admin | 역할; 뷰어 / 참여자 / 편집자 / 관리자 | |
| tick (one right) | 권한 | |
| Read / Write / Use / Edit (ticks) | 읽기 / 쓰기 / 사용 / 편집 | |
| Make / Move / Rename / Share / Disable (ticks) | 만들기 / 이동 / 이름 바꾸기 / 공유 / 비활성화 | |
| Present (tick) | 참여 | |
| Request; Inbox | 요청; 받은 편지함 | |
| elevation; Take back | 권한 상승; 회수 | ask for Admin: 관리자 권한 요청 |
| Private | 비공개 | |
| Override here / Disable here / Enable here | 여기서 재정의 / 여기서 비활성화 / 여기서 활성화 | |
| Disabled here: … (a state line) | 여기서 비활성화됨: … | |
| Settings; preferences; Defaults | 설정; 환경설정; 기본값 | |
| Instructions; Skills; Prompt templates | 지침; 스킬; 프롬프트 템플릿 | |
| tool; Coding tools; code mode | 도구; 코딩 도구; 코드 모드 | |
| model; provider | 모델; 제공자 | |
| key (API key); SSH key | 키; 키 | |
| plugin; Apply; Restart | 플러그인; 적용; 다시 시작 | |
| sign in; sign out; invite | 로그인; 로그아웃; 초대 | |
| machine; This device; server | 머신; 이 기기; 서버 | |
| folder; file; path | 폴더; 파일; 경로 | |
| terminal; port forward | 터미널; 포트 포워딩 | |
| conversation; transcript; message; mention | 대화; 대화 기록; 메시지; 멘션 | |
| run; turn; context; compaction | 실행; 턴; 컨텍스트; 압축 | |
| document; widget; board; board items | 문서; 위젯; 보드; 요소 | |
| backup; recovery key; secret; vault | 백업; 복구 키; 시크릿; 보관소 | |
| archive; restore; pin | 보관; 복원; 고정 | |
| search; filter | 검색; 필터 | |
| repository; branch; commit; diff; comment | 저장소; 브랜치; 커밋; 차이; 댓글 | |
| app; view; pane; tab | 앱; 보기; 창; 탭 | |
| theme: System / Light / Dark; Browser language | 시스템 / 라이트 / 다크; 브라우저 언어 | |
| New / Add / Remove / Delete | 새로 만들기 / 추가 / 제거 / 삭제 | |
| Cancel / Close / Back / Done / Retry | 취소 / 닫기 / 뒤로 / 완료 / 다시 시도 | |
| Copy / Copied; Loading…; Show more | 복사 / 복사됨; 불러오는 중…; 더 보기 | |
| You (an author, a presence name) | 나 | `${name}(나)` |
| policy; device policy | 정책; 기기 정책 | |
| this machine's administrator | 시스템 관리자 | 관리자 is the Admin role |
| access; grant access; revoke | 접근 권한; 접근 권한 부여; 철회 | |
| handoff; scratch folder | 인계; 임시 폴더 | |
| thinking level | 사고 수준 | |
| Steer / Queue | 방향 조정 / 대기열에 추가 | |
| Inherit things | 항목 상속 | |
| store; storage | 스토어; 스토리지 | 저장소 is a repository |
| entry (a stored record) | 엔트리 | 항목 stays for things |
| task (Durable) | 태스크 | 작업 is work |
| Work (the tick on a machine) | 여기서 작업 | |
| SSH: passphrase, private / public key, fingerprint | 패스프레이즈, 개인 키 / 공개 키, 지문 | |
| a folder on a machine ("~/code/pi at build-box") | `${machine}의 ${folder}` | machine first |
| places below (a workspace's) | 하위 위치 | |
| remote access (the Radius feature) | 원격 액세스 | a right is 접근 권한 (`3 with access` → `3명 접근 가능`) |
| sign-in (a signed-in browser or device); Sign-ins; Other sign-ins | 로그인; 로그인; 다른 로그인 | |
| Not signed in; Not set up | 로그인 안 됨; 설정 안 됨 | state labels |
| Here now (presence mark) | 지금 여기 | |
| Show / Hide; Show less | 보기 / 숨기기; 간략히 보기 | 표시 only for displaying in a setting (`…을 Pi에 표시`) |
| Open in tab | 새 탭에서 열기 | |
| Stop / Stopped; interrupted, aborted | 중지 / 중지됨; 중단됨 | |
| Clear (a field, a search, a value); Clear (a board) | 지우기; 비우기 | 비우기 empties a container |
| Replace (text, a file's content); Replace (a key, a password, an agent), Rotate key | 바꾸기; 교체, 키 교체 | |
| refused (by a system); declined (by a person) | 거부; 거절 | |
| answer (to a request); answer (an agent's, a session's, a question's) | 응답; 답변 | reply (to a comment): 답글 |
| recipient | 받는 사람 | a role's beneficiary: 역할 받을 대상 |
| list (a card's verb: Listed the plugins) | 목록 조회 | |
| load; reload; Refresh (a view) | 불러오기; 다시 불러오기; 새로 고침 | never 로드 |
| Join (through an invite link) | 참여 | |
| OK / Failed (an outcome) | 성공 / 실패 | |
| one-time, one-use (link) | 일회용 | |
| Turn X on or off (a label) | X 켜고 끄기 | |
| base (Pi Roam's core); plugin source | 기반; 소스 | |
| uses (of an invite link) | N회 사용 | 번 stays for times |
| someone (unknown author) | 알 수 없는 사용자 | |
| Focus the pane …; roster group | … 창으로 포커스 이동; 동기화된 그룹 | |
| draft (an unsent comment); a composer's unsent message | 초안; 작성 중인 메시지 | 임시 저장 is the "save draft" action |
| Details (an error's) | 세부 정보 | |
| a pane by its name | 파일 창, 변경 사항 창 | |
| retention tiers Short / Long | 단기 / 장기 | |
| unavailable (a message, a request) | 볼 수 없음 / 볼 수 없습니다 | |
| Disabled here: agents get no X | …에이전트에게는 X이(가) 제공되지 않습니다 | |
| Kill (a terminal); exit code | 강제 종료; 종료 코드 | |
| counter for places | 곳 | `위치 3곳` |
| revoke (invite links too) | 철회 | |
| inbox (a session's: who may message it) | 메시지 수신 설정 | its setting's label `다른 세션의 메시지`; 받은 편지함 is only the requests' Inbox |
| Docs (the docs kind and plugin) | Pi Roam 문서 | 문서 alone is a Markdown document |
| until taken back (an elevation) | 회수할 때까지 | |
| Last used … | 마지막 사용: … | |
| N times (a done card's count) | `구성 읽기 ${n}번 완료` | the count after the action, never `구성 ${n}번 읽기` (reads as "item No. n") |
| Needed by (a plugin's details) | 의존하는 플러그인 | |
| More for ${name}; Actions for ${name} (a menu's label) | `${name} 기타 작업`; `${name} 관련 작업` | 추가 is Add |
| New (a pane opened unseen) | 새로 열림 | |
| paste | 붙여넣기 | one word |
| This device in a sentence | 이 기기 | no quotes |
