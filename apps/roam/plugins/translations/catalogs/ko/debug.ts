// Korean catalog for pi.debug.

import { formatBytes, formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/debug";

// Module constants: `formatTime` and `formatNumber` cache their formatters per language and options object.
const MOMENT: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "medium" };
const CLOCK: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" };
const COMPACT: Intl.NumberFormatOptions = { notation: "compact", maximumFractionDigits: 1 };
const LIST = new Intl.ListFormat("ko", { type: "conjunction" });
const DOLLARS: Intl.NumberFormatOptions = { style: "currency", currency: "USD", maximumFractionDigits: 4 };

/** A span of milliseconds the way the trace shows it: 840ms, 2.4초, 3분 12초. */
function duration(ms: number): string {
	if (ms < 1000) return `${formatNumber(Math.round(ms))}ms`;
	if (ms < 60_000) return `${formatNumber(Math.round(ms / 100) / 10)}초`;
	const minutes = Math.floor(ms / 60_000);
	return `${formatNumber(minutes)}분 ${formatNumber(Math.round((ms % 60_000) / 1000))}초`;
}

export const catalog = {
	namespace: "pi.debug",
	locale: "ko",
	messages: {
		title: "세션 정보",
		loading: "불러오는 중…",
		refresh: "새로 고침",
		noAccess:
			"세션 정보를 보려면 이 세션의 편집자 역할이 필요합니다. 세션 정보에는 에이전트의 프롬프트와 세션의 모든 스토어가 표시됩니다.",
		conversation: "대화",
		conversationName: (name: string, key: string) => `${name} · ${key}`,
		main: "메인",
		copy: "복사",
		copied: "복사됨",
		none: "없음",
		yes: "예",
		no: "아니요",
		tabOverview: "개요",
		tabTrace: "추적",
		tabPrompt: "프롬프트",
		tabContext: "컨텍스트",
		tabTasks: "태스크",
		tabData: "데이터",
		tabs: "세션 정보 섹션",
		count: (n: number) => formatNumber(n),
		compact: (n: number) => formatNumber(n, COMPACT),
		bytes: (n: number) => formatBytes(n),
		dollars: (n: number) => formatNumber(n, DOLLARS),
		duration,
		moment: (at: number) => formatTime(at, MOMENT),
		clock: (at: number) => formatTime(at, CLOCK),
		estimatedTokens: (n: number) => `약 ${formatNumber(n, COMPACT)} 토큰`,
		chars: (n: number) => `${formatNumber(n)}자`,
		entry: (n: number) => `엔트리 ${formatNumber(n)}`,

		// Overview
		session: "세션",
		sessionId: "세션 ID",
		mainConversation: "메인 대화",
		model: "모델",
		modelProvider: "모델 제공자",
		thinking: "사고",
		location: "작업 위치",
		conversations: "대화",
		runState: "실행",
		lastActivity: "마지막 활동",
		workerProcess: "워커 프로세스",
		pid: "프로세스 ID",
		runtime: "런타임",
		uptime: "가동 시간",
		memory: "메모리(RSS)",
		heap: "JavaScript 힙",
		heapOf: (used: number, total: number) => `${formatBytes(total)} 중 ${formatBytes(used)}`,
		storage: "스토리지",
		folder: "폴더",
		storageNote: "워커의 비공개 폴더입니다. 이 폴더의 스토어에 Durable의 대화, 엔트리, 문서, 태스크가 저장됩니다.",
		durable: "Durable",
		scheduling: "스케줄링",
		workToRun: "실행할 작업",
		nextWake: "다음 깨어날 시각",
		liveTasks: "활성 태스크",
		submissions: "대기 중이거나 배치된 입력",
		usage: "사용량",
		usageNote: "모든 대화의 모델 호출이며, 실패하거나 중단된 호출도 포함합니다.",
		input: "입력",
		output: "출력",
		cacheRead: "캐시 읽기",
		cacheWrite: "캐시 쓰기",
		cost: "비용",
		runSettings: "실행 설정",

		// Trace
		runs: "실행",
		modelCalls: "모델 호출",
		toolCalls: "도구 호출",
		errors: "오류",
		cacheHit: "캐시 적중",
		contextPerRequest: "요청별 컨텍스트",
		contextPerRequestNote: "각 모델 호출의 입력 토큰입니다. 더 어두운 부분은 제공자의 캐시에서 읽은 토큰입니다.",
		contextBar: (n: number, cached: number) =>
			`${formatNumber(n, COMPACT)} 토큰, 캐시에서 ${formatNumber(cached, COMPACT)}`,
		earlierRun: "불러온 엔트리 이전에 시작됨",
		loadEarlier: "이전 엔트리 불러오기",
		noEntries: "아직 아무것도 없습니다.",
		promptChange: (set: readonly string[], removed: readonly string[], toolsAdded: number, toolsRemoved: number) => {
			const parts = [
				set.length > 0 ? `${LIST.format(set)} 설정` : undefined,
				removed.length > 0 ? `${LIST.format(removed)} 제거` : undefined,
				toolsAdded > 0 ? `도구 ${formatNumber(toolsAdded)}개 추가됨` : undefined,
				toolsRemoved > 0 ? `도구 ${formatNumber(toolsRemoved)}개 제거됨` : undefined,
			].filter((part) => part !== undefined);
			return parts.length === 0 ? "프롬프트 변경됨" : `프롬프트 변경됨: ${parts.join(" · ")}`;
		},
		compacted: "컨텍스트 압축됨",
		reset: "컨텍스트 초기화됨",
		otherEntry: (kind: string) => kind,
		modelCall: (model: string) => model,
		nestedNote: "스크립트가 한 호출입니다. 각 호출의 소요 시간을 차례로 나열합니다.",
		started: "시작",
		took: "소요 시간",
		stopReason: "중지 사유",
		respondedAs: "응답 모델",
		api: "API",
		reasoning: "추론",
		text: "텍스트",
		thinkingChars: "사고",
		calls: "호출",
		call: "호출",
		outcome: "처리 결과",
		ok: "성공",
		failed: "실패",
		unfinished: "완료되지 않음",
		arguments: "인수",
		role: "역할",
		called: "호출 시각",
		noResultYet: "대기 중",
		noResultYetNote: "결과 없음: 아직 실행 중이거나, 응답하기 전에 실행이 중지되었습니다",
		images: "이미지",
		error: "오류",
		showEntry: "엔트리 보기",
		hideEntry: "엔트리 숨기기",
		task: "태스크",

		// Prompt
		promptInEffect: "적용 중인 시스템 프롬프트",
		promptNote: "컨텍스트의 pi.system 엔트리에서 재구성했습니다. 모델이 받은 내용 그대로, 받은 순서대로입니다.",
		sectionCount: (n: number) => `섹션 ${formatNumber(n)}개`,
		copyPrompt: "프롬프트 복사",
		toolsInEffect: "적용 중인 도구",
		toolCount: (n: number) => `도구 ${formatNumber(n)}개`,
		renderedNothing: "에이전트가 렌더링하지만 지금은 아무것도 표시하지 않는 섹션",
		agent: "에이전트",
		workingFolder: "작업 폴더",
		turnLimit: "턴 제한",
		instructions: "지침",
		compaction: "압축",
		extensions: "확장",
		offered: "모델에 제공됨",
		callable: "스크립트에서 호출 가능",
		hooks: "훅",
		systemEntries: "시스템 엔트리",

		// Context
		nextRequest: "다음 요청의 컨텍스트",
		contextNote: "크기는 문자 수로 추정합니다(토큰당 약 4자). 마지막 요청의 토큰 수는 제공자가 알려 준 값입니다.",
		startsAt: "시작 위치",
		start: "대화 시작",
		lastRequest: "마지막 요청",
		messages: "메시지",
		roleSystem: "시스템",
		roleUser: "사용자",
		roleAssistant: "어시스턴트",
		roleToolResult: "도구 결과",
		tool: "도구",
		size: "크기",

		// Tasks
		tasksNote:
			"Durable의 활성 태스크를 바뀌는 대로 보여 줍니다. 각 실행의 모델 응답 생성, 도구 호출, 압축, 하위 에이전트입니다.",
		noTasks: "활성 태스크 없음: 실행 중이거나 대기 중인 것이 없습니다.",
		state: "상태",
		background: "백그라운드",
		aborting: "중단 중",
		scheduler: "스케줄러",
		blocked: (reason: string) => `차단됨: ${reason}`,
		waitingOn: (tasks: readonly string[]) => `${LIST.format(tasks)} 대기 중`,
		sleepingUntil: (at: number) => `${formatTime(at, CLOCK)}까지 대기`,

		// Data
		documents: "문서",
		record: "대화 레코드",
		agentThing: "에이전트 항목(서버의 행)",
		entries: "엔트리",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
