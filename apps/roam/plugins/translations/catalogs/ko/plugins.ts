// The built-in plugins' titles and descriptions in Korean, by plugin name (their `plugin.json`s' English otherwise).

import type { PluginTextsEntry } from "@earendil-works/pi-roam/v1/web";

/** Every built-in plugin's Korean title and description. */
export const pluginTexts: PluginTextsEntry = {
	locale: "ko",
	plugins: {
		"pi.agent-to-agent": {
			title: "에이전트 간 통신",
			description:
				"세션의 메인 에이전트가 에이전트 네트워크에 있는 다른 세션의 에이전트에게 메시지를 보내고, 질문하고, 중지하며, 메시지를 보낸 에이전트에게 답장할 수 있게 합니다.",
		},
		"pi.auth": {
			title: "로그인 방법",
			description:
				"모델 제공자, MCP 서버, Radius 같은 외부 서비스 로그인: 로그인 양식과 브라우저에서 Pi로 돌아오는 과정.",
		},
		"pi.backup": {
			title: "백업",
			description: "이 Pi의 세션과 데이터를 Pi의 머신에 있는 폴더나 Radius에 백업하고, 백업에서 새 Pi를 복원합니다.",
		},
		"pi.canvas": {
			title: "캔버스",
			description: "사용자와 에이전트가 모두의 커서를 보며 실시간으로 함께 스케치하는 공유 보드.",
		},
		"pi.chrome": {
			title: "페이지 프레임",
			description: "앱 전환기와 타일, 플러그인 페이지, 그리고 모양과 언어 같은 각 사용자의 설정.",
		},
		"pi.coding": {
			title: "코딩",
			description: "코딩 앱과 그 워크스페이스 종류: 프로젝트와 프로젝트의 세션.",
		},
		"pi.commands": {
			title: "명령과 키",
			description: "명령, 명령 팔레트와 키보드 단축키, 그리고 사용자별 키 편집기.",
		},
		"pi.control": {
			title: "플러그인",
			description:
				"소유자와 에이전트가 각 플러그인의 상태를 보고, npm, Git, 폴더에서 플러그인을 추가하고, 변경 사항을 적용하고, Pi를 다시 시작할 수 있게 합니다.",
		},
		"pi.context": {
			title: "컨텍스트 도구",
			description:
				"에이전트가 자신의 컨텍스트를 다루는 도구: 대화의 이전 메시지 검색과 읽기, 그리고 새 컨텍스트로 인계.",
		},
		"pi.debug": {
			title: "세션 정보",
			description:
				"세션을 디버깅하기 위한 보기로, 세션의 대화, 최종 프롬프트와 도구, 각 실행의 추적, Durable 태스크와 문서, 저장 위치를 보여 줍니다.",
		},
		"pi.docs": {
			title: "Pi Roam 문서",
			description:
				"모든 에이전트에게 Pi와 Pi Roam이 무엇인지 알려 주고, Pi Roam과 모든 플러그인의 문서를 읽게 합니다.",
		},
		"pi.environments": {
			title: "머신",
			description:
				"세션이 작업하는 머신(이 기기 포함): 머신을 사용할 수 있는 대상, 머신 연결, 그리고 머신에서 보내는 HTTP 요청.",
		},
		"pi.files": {
			title: "파일",
			description: "세션에서 보는 머신의 파일: 탐색, 미리 보기, 다운로드와 업로드, 그리고 입력창의 첨부 파일.",
		},
		"pi.harness": {
			title: "에이전트 하네스",
			description:
				"세션의 에이전트를 실행하고 도구를 제공합니다. 각 종류가 추가하는 도구와 항목 및 위치를 다루는 도구입니다.",
		},
		"pi.home": {
			title: "홈",
			description: "홈 앱: 새 Pi에서는 Pi Roam 소개와 모델 제공자 선택, 그 뒤에는 앱, 전역의 항목, 모델.",
		},
		"pi.host-bridge": {
			title: "데스크톱 앱 브리지",
			description: "데스크톱 앱과 Radius 셸로 이어지는 채널의 페이지 쪽.",
		},
		"pi.html-widgets": {
			title: "HTML 위젯",
			description: "에이전트가 작성하는 HTML 위젯으로, 모든 버전이 보관되며 각각 자체 샌드박스 프레임에 표시됩니다.",
		},
		"pi.layout": {
			title: "창 레이아웃",
			description: "페이지의 창 그리드: 분할, 칩, 창 이동.",
		},
		"pi.markdown-documents": {
			title: "Markdown 문서",
			description:
				"에이전트와 사용자가 함께 실시간으로 편집하는 Markdown 문서로, 댓글은 세션의 에이전트에게 전달됩니다.",
		},
		"pi.mcp": {
			title: "MCP 서버",
			description: "Pi가 연결하는 Model Context Protocol 서버와 그 로그인 및 도구, 그리고 mcp.json 파일의 서버.",
		},
		"pi.mentions": {
			title: "멘션",
			description:
				"입력창의 멘션: @로 사용자, 에이전트, 기타 멘션 유형을 지정하며, 보낼 때 에이전트를 위해 펼쳐집니다.",
		},
		"pi.model-tools": {
			title: "모델 도구",
			description: "모델 제공자가 제공하는 모델을 사용하는 에이전트의 이미지 생성 및 분류 도구.",
		},
		"pi.onboarding": {
			title: "내 Pi 만들기",
			description:
				"소유자를 위해 내 Pi를 안내하는 투어: 전역의 항목, 세션과 에이전트, 에이전트가 만드는 것, 그리고 휴대폰에서 여는 Pi. 홈의 타일에서 시작하거나 코딩의 새 세션에서 '둘러보기'를 눌러 시작하세요.",
		},
		"pi.ports": {
			title: "포트 포워딩",
			description: "머신의 포트에서 대기 중인 프로그램에 비공개 또는 공개 전용 주소를 부여합니다.",
		},
		"pi.preferences": {
			title: "환경설정",
			description:
				"테마와 언어 같은 각 사용자의 설정으로, 로그인하는 모든 브라우저에 그대로 적용됩니다. 플러그인이 설정을 더 추가할 수 있습니다.",
		},
		"pi.prompt": {
			title: "프롬프트",
			description: "에이전트의 프롬프트에 들어가는 내용: 지침, AGENTS.md 파일, 스킬, 프롬프트 템플릿.",
		},
		"pi.providers": {
			title: "모델 제공자",
			description:
				"구독이나 API 키로 Pi를 제공자의 모델에 로그인하거나, 원하는 주소의 호환 엔드포인트에 연결합니다.",
		},
		"pi.public-address": {
			title: "공개 주소",
			description: "이 Pi가 localhost 외에 응답하는 호스트 이름(예: 리버스 프록시나 터널이 이 Pi로 전달하는 이름).",
		},
		"pi.radius": {
			title: "Radius",
			description: "Pi의 Radius 로그인: Radius를 통한 모델, MCP 서버, 머신, 원격 액세스.",
		},
		"pi.runner": {
			title: "세션 러너",
			description: "각 세션의 워커를 별도의 프로세스로 실행합니다.",
		},
		"pi.search": {
			title: "세션 검색",
			description: "Pi의 데이터 옆에 보관되는 색인을 사용한 세션 대화 기록 검색.",
		},
		"pi.secrets": {
			title: "시크릿",
			description: "암호화된 값, 복구 키, 그리고 파일, macOS 키체인, 플러그인 보관소 사이의 이전.",
		},
		"pi.sessions": {
			title: "세션",
			description: "세션 워크스페이스 종류와 그 에이전트.",
		},
		"pi.shell-env": {
			title: "셸 환경",
			description: "서버 머신의 로그인 셸 환경으로, 시작 파일이 바뀌면 따라서 갱신됩니다.",
		},
		"pi.sign-in": {
			title: "로그인",
			description: "토큰을 사용한 로그인, 소유자 링크, 초대 페이지.",
		},
		"pi.ssh": {
			title: "SSH 호스트",
			description: "머신으로서의 SSH 호스트: 연결, 키, 그리고 소유자의 SSH 별칭.",
		},
		"pi.subagents": {
			title: "하위 에이전트",
			description:
				"세션의 에이전트가 시작하는 하위 에이전트: 대화 기록에 표시되는 카드와 하위 에이전트의 대화로 전환하기.",
		},
		"pi.git": {
			title: "Git",
			description:
				"변경 사항 창을 위해 Git 저장소를 읽습니다: 기본 브랜치에서 갈라진 이후 브랜치의 커밋, 커밋되지 않은 변경 사항, 그리고 그 차이.",
		},
		"pi.terminals": {
			title: "터미널",
			description: "머신의 데몬이 계속 실행하는 세션의 터미널과 에이전트의 터미널 도구.",
		},
		"pi.things": {
			title: "워크스페이스",
			description: "워크스페이스와 항목의 설정 및 공유, 추가·초대·관리·이동 대화상자, 그리고 사용자와 그룹.",
		},
		"pi.tools": {
			title: "코딩 도구",
			description: "코딩 도구 read, write, edit, bash와 대화 기록에 표시되는 카드.",
		},
		"pi.transcript": {
			title: "대화 기록",
			description: "대화의 대화 기록과 입력창, 그리고 입력창의 버튼, 자동 완성, 첨부 파일.",
		},
		"pi.vcs": {
			title: "버전 관리",
			description:
				"세션의 변경 사항을 리뷰로 보여 줍니다: 기본 브랜치부터 작업 사본까지의 스택, 차이, 사용자와 에이전트 사이의 댓글. Git 같은 백엔드는 다른 플러그인이 제공합니다.",
		},
		"pi.translations": {
			title: "번역",
			description: "영어 외의 언어로 된 기본 제공 플러그인의 텍스트.",
		},
	},
};
