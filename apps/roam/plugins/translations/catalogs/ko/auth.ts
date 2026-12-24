// Korean catalog for pi.auth.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/auth";

export const catalog = {
	namespace: "pi.auth",
	locale: "ko",
	messages: {
		method: "로그인 방법",
		openProvider: (provider: string) => `${provider}을(를) 열어 로그인`,
		copy: "복사",
		copied: "복사됨",
		scanOther: "또는 휴대폰으로 이 코드를 스캔해 거기서 로그인하세요",
		scanLabel: (provider: string) => `${provider} 로그인용 QR 코드`,
		submit: "계속",
		show: "보기",
		hide: "숨기기",
		working: "로그인 중…",
		done: "로그인됨",
		tryAgain: "다시 시도",
		otherWay: "다른 방법으로 로그인",
		cancel: "취소",
		noSignIn: "여기서는 이 제공자에 로그인할 수 없습니다.",
		signIn: "로그인",
		doesntWork: "작동하지 않나요?",
		pasteEndedOn: "마지막으로 열린 주소 붙여넣기",
		pasteReturn: (address: string) =>
			`로그인하면 브라우저에 열리지 않는 페이지(${address})가 표시됩니다. 그 페이지의 주소를 복사해 여기에 붙여넣으세요.`,
		chooseMethod: "어떤 방법으로 로그인할까요?",
		withBrowser: "브라우저로 로그인",
		pasteCode: "대신 코드 붙여넣기",
		codeElsewhere: "다른 기기에서 코드 사용",
		enterpriseAddress: "GitHub Enterprise 주소입니다. github.com이면 비워 두세요.",
		pasteProviderCode: (provider: string) => `그곳에서 로그인한 뒤 ${provider}에 표시된 코드를 붙여넣으세요.`,
		pasteAddress: "브라우저가 열리지 않는 페이지에서 멈추면 그 주소를 복사해 여기에 붙여넣으세요.",
		finishing: "로그인을 마무리하는 중…",
		waitingForYou: "로그인을 기다리는 중…",
		enablingModels: "모델을 켜는 중…",
		enablingAccess: (provider: string) => `${provider}에서 API 접근을 활성화하는 중…`,
		failed: "로그인하지 못했습니다.",
		failedTo: (provider: string) => `${provider}에 로그인하지 못했습니다.`,
		olderCode: "이전 로그인 시도의 코드입니다. 다시 시도한 뒤 새 코드를 붙여넣으세요.",
		olderAddress: "이전 로그인 시도의 주소입니다. 다시 시도한 뒤 브라우저에 마지막으로 열린 주소를 붙여넣으세요.",
		noCode: (provider: string) => `붙여넣은 내용에 코드가 없습니다. ${provider}에 표시된 코드를 붙여넣으세요.`,
		noCodeInAddress: (provider: string) =>
			`이 주소에는 ${provider}의 코드가 없습니다. 로그인한 뒤 브라우저에 마지막으로 열린 주소 전체를 붙여넣으세요.`,
		wholeAddress: "브라우저에 마지막으로 열린 주소 전체를 붙여넣으세요.",
		otherAddress: "다른 페이지의 주소입니다. 로그인한 뒤 브라우저에 마지막으로 열린 주소를 붙여넣으세요.",
		portTaken: (provider: string) =>
			`이 Pi에서 ${provider}에 로그인하려는 다른 시도가 아직 대기 중입니다. 그 시도를 완료하거나 취소한 뒤 다시 시도하세요.`,
		notEnterprise: "GitHub Enterprise 주소가 아닙니다. company.ghe.com 같은 주소로 다시 시도하거나 비워 두세요.",
		codeRanOut: "로그인하기 전에 코드가 만료되었습니다. 다시 시도해 새 코드를 받으세요.",
		clockDrift: (provider: string) =>
			`${provider}이(가) 로그인을 확인하기 전에 코드가 만료되었습니다. 이 Pi의 시계를 확인한 뒤 다시 로그인하세요.`,
		declined: (provider: string) => `${provider} 로그인이 거절되었습니다. 다시 로그인하세요.`,
		cancelled: "로그인이 취소되었습니다.",
		slowAnswer: (provider: string) => `${provider}이(가) 응답하는 데 너무 오래 걸렸습니다. 다시 로그인하세요.`,
		noCodeSignIn: (provider: string) =>
			`여기서는 ${provider}에 코드로 로그인할 수 없습니다. 대신 브라우저로 로그인하세요.`,
		noApiKey: (provider: string) =>
			`${provider}이(가) Pi에 API 키를 주지 않았습니다. 그곳에서 계정 설정을 마친 뒤 다시 시도하세요.`,
		notAccepted: (provider: string) => `${provider}에서 로그인을 허용하지 않았습니다. 다시 로그인하세요.`,
		notCompleted: (provider: string) => `${provider} 로그인이 완료되지 않았습니다. 다시 로그인하세요.`,
		refused: (provider: string) => `${provider}이(가) 로그인을 거부했습니다.`,
		notUnderstood: (provider: string) =>
			`${provider}이(가) Pi가 이해할 수 없는 방식으로 응답했습니다. 나중에 다시 시도하세요.`,
		unreachable: (provider: string) =>
			`Pi가 ${provider}에 연결하지 못했습니다. 이 Pi의 연결을 확인한 뒤 다시 시도하세요.`,
		expired: "로그인하는 데 시간이 너무 오래 걸렸습니다.",
		stopped: "로그인이 중단되었습니다. 다시 로그인하세요.",
		noAttempt: "이 로그인 시도는 내 것이 아니거나, 이미 사용되었거나, 만료되었습니다. 다시 로그인하세요.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
