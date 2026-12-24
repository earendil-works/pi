// Traditional Chinese catalog for pi.auth.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/auth";
import { afterHan, beforeHan, spaced } from "./spacing.ts";

export const catalog = {
	namespace: "pi.auth",
	locale: "zh-Hant",
	messages: {
		method: "登入方式",
		openProvider: (provider: string) => `開啟${spaced(provider)}以登入`,
		copy: "複製",
		copied: "已複製",
		scanOther: "或用手機掃描此碼，在手機上登入",
		scanLabel: (provider: string) => `用於登入${spaced(provider)}的 QR 碼`,
		submit: "繼續",
		show: "顯示",
		hide: "隱藏",
		working: "登入中…",
		done: "已登入",
		tryAgain: "再試一次",
		otherWay: "使用其他方式登入",
		cancel: "取消",
		noSignIn: "無法在此登入此供應商。",
		signIn: "登入",
		doesntWork: "無法使用？",
		pasteEndedOn: "貼上您最後停留頁面的網址",
		pasteReturn: (address: string) =>
			`登入後，您的瀏覽器會顯示一個無法載入的頁面（${address}）。請複製該頁面的網址並貼到這裡。`,
		chooseMethod: "您要如何登入？",
		withBrowser: "使用瀏覽器登入",
		pasteCode: "改為貼上授權碼",
		codeElsewhere: "在另一部裝置上使用驗證碼",
		enterpriseAddress: "您的 GitHub Enterprise 網址。若使用 github.com，請留空。",
		pasteProviderCode: (provider: string) => `請在該處登入，然後貼上${spaced(provider)}顯示的授權碼。`,
		pasteAddress: "如果瀏覽器最後停在無法開啟的頁面，請複製該頁面的網址並貼到這裡。",
		finishing: "正在完成登入…",
		waitingForYou: "正在等待您登入…",
		enablingModels: "正在啟用您的模型…",
		enablingAccess: (provider: string) => `正在啟用${spaced(provider)}的 API 存取權…`,
		failed: "登入失敗。",
		failedTo: (provider: string) => `登入${spaced(provider)}失敗。`,
		olderCode: "此授權碼來自先前的登入嘗試。請再試一次，然後貼上新的授權碼。",
		olderAddress: "此網址來自先前的登入嘗試。請再試一次，然後貼上瀏覽器最後停留頁面的網址。",
		noCode: (provider: string) => `您貼上的內容中沒有授權碼。請貼上${spaced(provider)}顯示的授權碼。`,
		noCodeInAddress: (provider: string) =>
			`此網址不含來自${spaced(provider)}的授權碼。請貼上登入後瀏覽器最後停留頁面的完整網址。`,
		wholeAddress: "請貼上瀏覽器最後停留頁面的完整網址。",
		otherAddress: "此網址來自其他頁面。請貼上登入後瀏覽器最後停留頁面的網址。",
		portTaken: (provider: string) =>
			`此 Pi 上仍有另一個登入${spaced(provider)}的嘗試在等待中。請完成或取消該嘗試，然後再試一次。`,
		notEnterprise: "這不是 GitHub Enterprise 網址。請使用類似 company.ghe.com 的網址再試一次，或留空。",
		codeRanOut: "驗證碼在您登入前已過期。請再試一次以取得新的驗證碼。",
		clockDrift: (provider: string) =>
			`驗證碼在${spaced(provider)}確認您已登入前就過期了。請檢查此 Pi 的時鐘，然後重新登入。`,
		declined: (provider: string) => `登入${spaced(provider)}遭到拒絕。請重新登入。`,
		cancelled: "已取消登入。",
		slowAnswer: (provider: string) => `${beforeHan(provider)}回應時間過長。請重新登入。`,
		noCodeSignIn: (provider: string) => `${beforeHan(provider)}不允許在此使用驗證碼登入。請改用瀏覽器登入。`,
		noApiKey: (provider: string) =>
			`${beforeHan(provider)}未提供 API 金鑰給 Pi。請在該處完成帳號設定，然後再試一次。`,
		notAccepted: (provider: string) => `${beforeHan(provider)}不允許您登入。請重新登入。`,
		notCompleted: (provider: string) => `登入${spaced(provider)}未完成。請重新登入。`,
		refused: (provider: string) => `${beforeHan(provider)}拒絕讓您登入。`,
		notUnderstood: (provider: string) => `Pi 無法解讀${spaced(provider)}的回應。請稍後再試。`,
		unreachable: (provider: string) => `Pi 無法連線到${afterHan(provider)}。請檢查此 Pi 的連線，然後再試一次。`,
		expired: "登入逾時。",
		stopped: "登入已中斷。請重新登入。",
		noAttempt: "此登入嘗試不屬於您、已被使用或已過期。請重新登入。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
