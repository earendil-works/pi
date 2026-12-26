// Korean catalog for pi.roam-mcp.

import { formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/roam-mcp";

const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

export const catalog = {
	namespace: "pi.roam-mcp",
	locale: "ko",
	messages: {
		connectedApps: "연결된 앱",
		intro: (days: number) =>
			`MCP 클라이언트가 나를 대신해 작업할 수 있도록 워크스페이스에 연결하세요. 클라이언트는 내 권한 범위 안에서만 작업할 수 있습니다. 토큰은 ${formatNumber(days)}일 동안 사용하지 않으면 만료됩니다.`,
		yourApps: "내 앱",
		noApps: "아직 연결한 앱이 없습니다.",
		connectApp: "앱 연결…",
		thisPi: "이 Pi",
		allowGuests: "게스트의 앱 연결 허용",
		guestPolicy:
			"이 설정을 끄면 소유자만 앱을 연결할 수 있습니다. 게스트가 이미 연결한 앱은 이 설정을 다시 켤 때까지 일시 중지됩니다.",
		paused:
			"소유자가 게스트의 앱 연결을 차단했습니다. 연결된 앱은 일시 중지되었지만 접근 권한은 여전히 철회할 수 있습니다.",
		appLimit: (limit: number) =>
			`다른 앱을 연결하려면 먼저 연결된 앱 하나의 접근 권한을 철회하세요. 앱은 최대 ${formatNumber(limit)}개까지 연결할 수 있습니다.`,
		connectTitle: "앱 연결",
		appName: "앱 이름",
		workspace: "워크스페이스",
		chooseWorkspace: "워크스페이스 선택…",
		searchWorkspaces: "워크스페이스 검색",
		noWorkspaces: "사용할 수 있는 워크스페이스가 없습니다.",
		noMatches: "일치하는 항목이 없습니다.",
		role: "최대 역할",
		viewer: "뷰어",
		participant: "참여자",
		editor: "편집자",
		admin: "관리자",
		readOnly: "읽기 전용",
		readOnlyHint: "역할에 변경 권한이 있어도 변경을 차단합니다.",
		descendants: "하위 워크스페이스 포함",
		limit: "이 앱에 필요한 최소한의 접근 권한만 선택하세요. 토큰은 한 번만 표시됩니다.",
		connect: "연결",
		setup: (name: string) => `${name} 설정`,
		direct:
			"localhost 또는 신뢰할 수 있는 HTTPS 연결을 통해 이 Pi에 직접 연결하세요. 릴레이를 통한 연결은 지원하지 않습니다.",
		instructions:
			"MCP 클라이언트에서 Streamable HTTP를 선택하고 이 서버 URL을 사용하세요. Authorization 헤더 값에는 Bearer, 공백 한 칸, 토큰을 차례로 입력하세요.",
		serverUrl: "서버 URL",
		copyUrl: "서버 URL 복사",
		token: "앱 토큰",
		copyToken: "토큰 복사",
		copied: "복사됨",
		copyFailed: "복사하지 못했습니다. 텍스트를 선택해 직접 복사하세요.",
		once: "닫기 전에 토큰을 앱의 시크릿 스토어에 저장하세요. 토큰은 다시 볼 수 없습니다. URL이나 채팅에 토큰을 절대 넣지 마세요.",
		done: "완료",
		below: (place: string) => `${place} 및 하위 워크스페이스`,
		roleLimit: (role: string) => `최대 ${role}`,
		readLimit: (role: string) => `최대 ${role} · 읽기 전용`,
		neverUsed: "사용한 적 없음",
		lastUsed: (at: number) => `마지막 사용: ${formatTime(at, WHEN)}`,
		revokeApp: (name: string) => `${name}의 접근 권한 철회`,
		revokeTitle: (name: string) => `'${name}'의 접근 권한을 철회할까요?`,
		revokeHint: "이 토큰은 더 이상 사용할 수 없습니다. 이전 활동은 계속 여기에 표시됩니다.",
		revoke: "철회",
		revoked: (name: string) => `${name}의 접근 권한을 철회했습니다.`,
		activity: "최근 활동",
		noActivity: "아직 앱 활동이 없습니다.",
		started: (at: number) => `시작 · ${formatTime(at, WHEN)}`,
		completed: (at: number) => `완료 · ${formatTime(at, WHEN)}`,
		failed: (at: number) => `실패 · ${formatTime(at, WHEN)}`,
		loadMore: "더 불러오기",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
