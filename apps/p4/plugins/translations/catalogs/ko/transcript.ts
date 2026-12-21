// Korean catalog for pi.transcript.

import { formatBytes, formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/transcript";

const CLOCK: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
const WEEKDAY: Intl.DateTimeFormatOptions = { weekday: "long" };
const DAY: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
const DAY_IN_YEAR: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };
const TOKENS: Intl.NumberFormatOptions = {
	notation: "compact",
	maximumFractionDigits: 1,
	maximumSignificantDigits: 3,
	roundingPriority: "lessPrecision",
};
const DOLLARS: Intl.NumberFormatOptions = { style: "currency", currency: "USD", maximumFractionDigits: 0 };
const KILODOLLARS: Intl.NumberFormatOptions = {
	style: "currency",
	currency: "USD",
	notation: "compact",
	maximumFractionDigits: 1,
};
const CENTS: Intl.NumberFormatOptions = { style: "currency", currency: "USD" };
const FRACTION: Intl.NumberFormatOptions = { style: "currency", currency: "USD", maximumSignificantDigits: 2 };
const PERCENT: Intl.NumberFormatOptions = { style: "percent" };
/** An amount as exact as it is worth reading: "$12.40", "$0.031", "$0.00". */
function exactDollars(amount: number): string {
	return formatNumber(amount, amount === 0 || amount >= 1 ? CENTS : FRACTION);
}

/** `why` ending as a sentence does: a reason given as words gets its full stop, one given as a sentence keeps its own. */
function sentence(why: string): string {
	return /[.!?]$/.test(why) ? why : `${why}.`;
}

export const catalog = {
	namespace: "pi.transcript",
	locale: "ko",
	messages: {
		sessionView: "대화",
		denied: "이 대화를 읽을 권한이 없습니다.",
		missing: "이 대화가 여기에 없습니다.",
		messageUnavailable: "이 메시지를 볼 수 없습니다.",
		composerUnavailable: "여기서는 이 대화에 메시지를 보낼 수 없습니다.",
		loading: "불러오는 중…",
		loadingConversation: "대화를 불러오는 중…",
		earlier: "이전 메시지",
		loadingEarlier: "이전 메시지를 불러오는 중…",
		start: "대화 시작",
		gap: "더 불러오기",
		conversationFailed: "대화를 불러오지 못했습니다.",
		revealFailed: "이 메시지를 불러오지 못했습니다.",
		findingMessage: "메시지를 찾는 중…",
		earlierFailed: "이전 메시지를 불러오지 못했습니다.",
		gapFailed: "이 메시지를 불러오지 못했습니다.",
		toEnd: "맨 아래로 스크롤",
		copyAnswer: "답변 복사",
		copied: "복사됨",
		thought: "생각",
		note: "메모",
		compacted: "컨텍스트 압축됨",
		handoff: "컨텍스트 인계됨",
		viewSummaryLabel: "컨텍스트 압축됨, 요약 보기",
		viewNoteLabel: "컨텍스트 인계됨, 인계 메모 보기",
		compactionSummary: "압축 요약",
		handoffNote: "인계 메모",
		summaryTab: (entry: number) => `요약 #${entry}`,
		handoffTab: (entry: number) => `인계 #${entry}`,
		reset: "새 컨텍스트",
		compacting: "컨텍스트 압축 중…",
		cancelCompaction: "취소",
		cancelCompactionLabel: "압축 취소",
		stopped: "중지됨",
		answerFailed: "답변 실패",
		runFailed: "답변 없이 실행 종료",
		pickModel: "모델 선택",
		used: (tool: string, count: number) =>
			count === 1 ? `${tool} 사용 완료` : `${tool} 사용 ${formatNumber(count)}번 완료`,
		failures: (count: number) => `${formatNumber(count)}건 실패`,
		working: "작업 중…",
		thinking: "생각 중…",
		steps: (count: number) => `${formatNumber(count)}단계`,
		stepTime: (ms: number) =>
			ms < 1000
				? `${Math.round(ms)}ms`
				: ms < 10_000
					? `${(Math.floor(ms / 100) / 10).toFixed(1)}초`
					: ms < 60_000
						? `${Math.floor(ms / 1000)}초`
						: `${Math.floor(ms / 60_000)}분 ${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}초`,
		elapsed: (seconds: number) =>
			seconds < 60 ? `${seconds}초` : `${Math.floor(seconds / 60)}분 ${String(seconds % 60).padStart(2, "0")}초`,
		joined: (parts: readonly string[]) => parts.join(", "),
		running: (tool: string) => `${tool} 실행 중`,
		statusParked: "대기 중",
		statusError: "실패",
		statusInterrupted: "중단됨",
		statusCancelled: "취소됨",
		ranScript: "스크립트 실행 완료",
		runningScript: "스크립트 실행 중",
		questionAsked: "질문하기 완료",
		questionAsking: "질문 중",
		elevationAsked: "관리자 권한 요청 완료",
		elevationAsking: "관리자 권한 요청 중",
		elevationDropped: "관리자 권한 반납 완료",
		elevationDropping: "관리자 권한 반납 중",
		elevationEndedPlain: "에이전트의 관리자 권한이 종료되었습니다",
		elevationExpired: (place: string) => `시간이 다 되어 ${place}에서 에이전트의 관리자 권한이 종료되었습니다`,
		elevationTakenBack: (place: string) => `${place}에서 에이전트의 관리자 권한이 회수되었습니다`,
		elevationTakenBackBy: (place: string, by: string) =>
			`${by}이(가) ${place}에서 에이전트의 관리자 권한을 회수했습니다`,
		elevationRemoved: (place: string) => `위치가 삭제되어 ${place}에서 에이전트의 관리자 권한이 종료되었습니다`,
		thingRequested: "항목 요청 완료",
		thingRequesting: "항목 요청 중",
		questionReply: "질문 답변",
		questionResolved: "질문 답변됨",
		questionDeclined: "질문 거절됨",
		questionExpired: "질문 만료됨",
		questionClosed: "질문 닫힘",
		requestReply: "요청 업데이트",
		requestStatusResolved: "요청 해결됨",
		requestStatusDeclined: "거절됨",
		requestStatusExpired: "만료됨",
		requestStatusClosed: "닫힘",
		ranScripts: (count: number) =>
			count === 1 ? "스크립트 실행 완료" : `스크립트 ${formatNumber(count)}개 실행 완료`,
		scriptCalls: (count: number, failed: number) =>
			`호출 ${formatNumber(count)}건${failed === 0 ? "" : `, ${formatNumber(failed)}건 실패`}`,
		script: "스크립트",
		output: "출력",
		stepsTitle: "단계",
		stepsEmpty: "단계를 보려면 대화 기록에서 에이전트의 실행을 누르세요.",
		runFurther: "이 실행은 대화의 더 앞부분에 있습니다.",
		loadEarlier: "이전 메시지 불러오기",
		runGone: "이 실행은 이 대화에 없습니다.",
		input: "입력",
		error: "오류",
		images: (_count: number) => "이미지",
		noOutput: "출력이 없습니다.",
		outputNotKept: "이 호출의 출력은 호출이 끝난 뒤에는 저장되지 않습니다.",
		runningNow: "실행 중…",
		copy: "복사",
		detailGroup: "대화 기록",
		detail: "세부 수준",
		detailHint: "대화 기록에 각 턴을 얼마나 자세히 표시할지",
		detailLevel: (level: number): string =>
			level === 1 ? "답변만" : level === 2 ? "표준" : level === 3 ? "생각 포함" : "모든 단계",
		message: "메시지",
		placeholder: "Pi에게 메시지 보내기…",
		placeholderTo: (name: string) => `${name}에게 메시지 보내기…`,
		placeholderChat: "여기 있는 사용자에게 메시지 보내기… @Pi로 Pi에게 질문",
		chatMode: "채팅 모드",
		chatModeOn: "채팅 모드 켜짐: 메시지가 여기 있는 사용자에게 전송됩니다. Pi에게 물어보려면 @Pi를 멘션하세요.",
		chatModeOff: "채팅 모드 꺼짐: 메시지가 Pi에게 전송됩니다.",
		chatMessage: "채팅",
		noModelChosen: "선택된 모델 없음",
		chooseModel: "모델 선택",
		restoresSubagent: "보내면 이 하위 에이전트가 복원됩니다",
		send: "보내기",
		steer: "방향 조정",
		queue: "대기열에 추가",
		sendToPi: "Pi에게 보내기",
		sendToPeople: "사용자에게 보내기",
		stop: "중지",
		sendCommand: "메시지 보내기",
		queueCommand: "메시지를 대기열에 추가",
		sendOtherCommand: "채팅 모드에서는 Pi에게, 아니면 사용자에게 보내기",
		chatModeCommand: "채팅 모드 켜고 끄기",
		stopCommand: "에이전트 중지",
		stopRun: "실행 중지",
		detailCommand: "세부 수준…",
		compactCommand: "컨텍스트 압축…",
		compactTitle: "요약용 사용자 지정 지침(선택 사항)",
		compactNow: "지금 압축",
		compactWith: (instructions: string) => `다음 지침으로 압축: ${instructions}`,
		commandsTitle: "명령",
		compactHint: "[지침] · 세션 컨텍스트를 직접 압축",
		close: "닫기",
		draftNotSaved: "작성 중인 메시지를 이 기기에 저장할 수 없습니다. 브라우저 스토리지가 가득 찼거나 꺼져 있습니다.",
		suggestions: "제안",
		nothingFound: "결과 없음",
		searching: "검색 중…",
		goInto: "이 폴더로 들어가기",
		more: "더 보기",
		mentioned: (label: string, what: string) => `${label} · ${what}`,
		mentionOpens: (label: string, what: string) => `@${label}, ${what}`,
		mentionOpensWarned: (label: string, what: string, warning: string) => `@${label}, ${what}: ${warning}`,
		mentionOpensAfter: (what: string) => `, ${what}`,
		mentionOpensAfterWarned: (what: string, warning: string) => `, ${what}: ${warning}`,
		unavailable: "Pi가 읽을 수 없음",
		notRead: "Pi가 읽지 못함",
		pasted: "붙여넣음",
		pastedText: "붙여넣은 텍스트",
		lines: (count: number) => `${formatNumber(count)}줄`,
		quoted: "인용한 답변:",
		quotedShort: "인용:",
		quotedResponse: "인용한 답변",
		chipSelected: (name: string, description: string, key: string) =>
			`${name}, ${description}, 선택됨. 제거하려면 ${key} 키를 누르세요`,
		chipRemoved: (name: string) => `${name} 제거됨`,
		quote: "인용",
		upload: "업로드",
		uploadedFile: "파일",
		attach: "파일 첨부",
		uploading: (name: string) => `${name} 업로드 중`,
		uploadFailedTip: (why: string) => `업로드 실패: ${why}`,
		fileSize: (bytes: number) => formatBytes(bytes),
		uploadsAtSend: "보낼 때 업로드됩니다",
		sendingOnce: (files: number) =>
			files === 1 ? "파일 업로드가 끝나면 보냅니다" : `파일 ${formatNumber(files)}개의 업로드가 끝나면 보냅니다`,
		attachNothing: "여기에는 파일을 받는 곳이 없습니다",
		handedUploading: "파일 업로드 중…",
		handedSending: "보내는 중…",
		handedNotSent: "세션은 만들어졌지만 이 메시지를 세션에 보내지 못했습니다.",
		didntUpload: (failed: readonly { readonly name: string; readonly why: string }[]) =>
			failed.length === 1
				? `${failed[0]?.name}을(를) 업로드하지 못했습니다: ${sentence(failed[0]?.why ?? "")}`
				: `파일 ${formatNumber(failed.length)}개를 업로드하지 못했습니다: ${failed.map(({ name, why }) => `${name} (${why})`).join(", ")}.`,
		retry: "다시 시도",
		retryGone: "업로드하던 곳을 여기서 더 이상 사용할 수 없으니 다시 첨부하세요",
		uploadStranded: (names: readonly string[]) =>
			names.length === 1
				? `보내지 않음: ${names[0]}은(는) 업데이트 전에 업로드를 시작했습니다. 업로드가 끝난 뒤 보내거나 제거하세요.`
				: `보내지 않음: ${names.join(", ")}은(는) 업데이트 전에 업로드를 시작했습니다. 업로드가 끝난 뒤 보내거나 제거하세요.`,
		uploadUnheld: (names: readonly string[]) =>
			names.length === 1
				? `보내지 않음: ${names[0]}은(는) 업데이트 전에 첨부되었습니다. 다시 첨부하거나 제거하세요.`
				: `보내지 않음: ${names.join(", ")}은(는) 업데이트 전에 첨부되었습니다. 다시 첨부하거나 제거하세요.`,
		leftOut: (names: readonly string[], limit: string) =>
			`파일 ${formatNumber(names.length)}개를 첨부하지 못했습니다: ${names
				.map((name) => `${name}이(가) ${limit}보다 큽니다`)
				.join(", ")}.`,
		dropFiles: "파일을 놓아 첨부",
		dropMentions: "놓아서 멘션",
		modelRefused: (name: string, reason: string) => `${name}을(를) 선택하지 못했습니다: ${reason}`,
		levelRefused: (level: string, reason: string) => `사고 수준 ${level}을(를) 설정하지 못했습니다: ${reason}`,
		sentToday: (at: number) => formatTime(at, CLOCK),
		sentYesterday: (at: number) => `어제 ${formatTime(at, CLOCK)}`,
		sentThisWeek: (at: number) => `${formatTime(at, WEEKDAY)} ${formatTime(at, CLOCK)}`,
		sentThisYear: (at: number) => `${formatTime(at, DAY)} ${formatTime(at, CLOCK)}`,
		sentBefore: (at: number) => `${formatTime(at, DAY_IN_YEAR)} ${formatTime(at, CLOCK)}`,
		you: "나",
		messageRole: "메시지",
		someone: "알 수 없는 사용자",
		anAgent: "에이전트",
		subagentFailed: (name: string) => `${name} · 실패`,
		openSubagent: (name: string) => `${name} 열기`,
		subagentStopped: (name: string) => `${name} · 중지됨`,
		showMore: "더 보기",
		showLess: "간략히 보기",
		imageOf: (index: number, count: number) => `이미지 ${formatNumber(count)}개 중 ${formatNumber(index)}번째`,
		morePictures: (count: number) => `+${formatNumber(count)}`,
		pictureFailed: "이미지를 불러오지 못했습니다.",
		pictureCount: (index: number, count: number) => `${formatNumber(index)} / ${formatNumber(count)}`,
		pictureActions: "작업",
		pictureDownload: "다운로드",
		pictureOpen: "새 탭에서 열기",
		pathChoose: "어느 것을 열까요?",
		pathNotFound: (path: string, folder: string) => `${folder} 또는 그 아래에 ${path}이(가) 없습니다.`,
		pathNotThere: (path: string) => `${path}이(가) 없습니다.`,
		pathPartial: "폴더가 커서 검색에서 일부를 놓쳤을 수 있습니다.",
		itemOpen: (name: string) => `${name} 열기`,
		itemNotAvailable: "사용할 수 없음",
		pictureClose: "닫기",
		picturePrevious: "이전 이미지",
		pictureNext: "다음 이미지",
		queuedSteer: "대기 중 (방향 조정)",
		queuedFollowUp: "대기 중 (후속 메시지)",
		editQueued: "편집",
		cancelQueued: "취소",
		queuedGone: "그 메시지는 더 이상 대기열에 없습니다.",
		contextSize: (size: number | null) => `/${size === null ? "–" : formatNumber(size, TOKENS)}`,
		contextFigureName: (used: number, size: number | null) =>
			size === null
				? `컨텍스트: ${formatNumber(used)} 토큰`
				: `컨텍스트: ${formatNumber(size)} 토큰 중 ${formatNumber(used)} 토큰 사용`,
		contextName: "컨텍스트",
		contextUnknownName: "컨텍스트: 이전 메시지를 불러오기 전에는 알 수 없음",
		contextShare: (share: number) => `${formatNumber(share, PERCENT)} 사용`,
		contextUsed: "사용",
		contextFree: "여유",
		contextOf: (size: number) => `/ ${formatNumber(size, TOKENS)}`,
		tokenCount: (count: number) => formatNumber(count, TOKENS),
		cacheFigure: (rate: number | null) => `캐시 ${rate === null ? "–" : formatNumber(rate, PERCENT)}`,
		cacheFigureName: (rate: number | null) =>
			rate === null ? "캐시 적중률: 아직 요청 없음" : `캐시 적중률: ${formatNumber(rate, PERCENT)}`,
		cacheName: "캐시 적중률",
		cacheTitle: "캐시 적중률(마지막 요청)",
		cacheRead: "캐시에서 읽음",
		cacheWritten: "캐시에 기록함",
		cacheMissed: "캐시되지 않음",
		cacheConversation: "이 대화",
		share: (share: number) => formatNumber(share, PERCENT),
		costLessThan: (amount: number) => `<${formatNumber(amount, CENTS)}`,
		costCents: (amount: number) => formatNumber(amount, CENTS),
		costDollars: (amount: number) => formatNumber(amount, DOLLARS),
		costCompact: (amount: number) => formatNumber(amount, KILODOLLARS),
		costFigureName: (amount: number) => `이 대화의 비용: ${exactDollars(amount)}`,
		costName: "비용",
		costTitle: "비용(이 대화)",
		costInput: "입력",
		costOutput: "출력",
		costCacheRead: "캐시 읽기",
		costCacheWrite: "캐시 쓰기",
		costLast: "마지막 답변",
		money: (amount: number) => exactDollars(amount),
		noFigure: "–",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
