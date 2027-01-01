// Traditional Chinese catalog for pi.sign-in.

import { formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/sign-in";
import { spaced } from "./spacing.ts";

/** When a device link stops working: its hour and minute. */
const UNTIL: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };

export const catalog = {
	namespace: "pi.sign-in",
	locale: "zh-Hant",
	messages: {
		owner: "擁有者連結",
		invite: "邀請連結",
		link: "登入連結",
		signingIn: "登入中…",
		linkUsed: "此連結已用完或已過期。",
		stillSignedIn: (name: string) => `您已經以${spaced(name)}的身分登入。`,
		nextTime: (address: string) => `下次請在 ${address} 開啟 Pi：這個瀏覽器會保持登入。`,
		continueToPi: "前往 Pi",
		yourName: "您的名稱",
		yourNameHint: "此處其他人會看到的名稱。",
		join: "加入",
		refusedInvalid: "此連結已用完，或不是有效的邀請連結。",
		refusedExpired: "此連結已過期。請向傳送連結的人索取新的連結。",
		refusedGone: "此連結指向的位置已不存在。",
		refusedInviter: "建立此連結的人已無法邀請他人加入這裡。請向那裡的其他人索取新的連結。",
		refusedGroupGone: "此連結要將您加入的群組已不存在。請向傳送連結的人索取新的連結。",
		linkFailed: "發生錯誤。請重新載入頁面再試一次。",
		ownerNotSignedOut: "無法在此登出擁有者。",
		noAccess: (owner: string) => `您沒有此 Pi 的存取權。請向${spaced(owner)}要求共用此 Pi。`,
		relayedSignInFailed: "無法讓您登入此 Pi。請重新載入再試一次。",
		signInAnotherDevice: "登入另一部裝置",
		signInAnotherBrowser: "登入這部裝置上的另一個瀏覽器",
		deviceLinkHint: "一次性連結可讓另一個瀏覽器或裝置以您的身分登入。請在該處開啟連結，或掃描它的 QR 碼。",
		deviceLinkHere: "一次性連結可讓另一個瀏覽器以您的身分登入，但僅限這部裝置：此 Pi 沒有其他裝置能連線的主機名稱。",
		newDeviceLink: "建立新連結",
		deviceLinkOpen: (until: number) =>
			`請在 ${formatTime(until, UNTIL)} 之前於另一部裝置上開啟此連結。連結只能使用一次；建立新連結後，舊連結即失效。`,
		deviceLinkLabel: "登入連結",
		deviceLinkQr: "登入連結的 QR 碼",
		deviceLinkOpenHere: (until: number) =>
			`請在 ${formatTime(until, UNTIL)} 之前於這部裝置的另一個瀏覽器中開啟此連結。連結只能使用一次；建立新連結後，舊連結即失效。`,
		deviceLinkExpired: "連結已過期。請建立新的連結。",
		copy: "複製",
		linkNoAddress:
			"登入連結需要此 Pi 自己的網址，但此頁面是透過中繼連線的。請為 Pi 設定公開網址，或在 Pi 執行的地方建立連結。",
		linkNotHere: "無法在此處建立登入連結。請在瀏覽器中開啟 Pi 並在那裡建立。",
		homeScreen: "主畫面",
		homeTitle: "將 Pi 加入主畫面",
		homeText: "Pi 會有自己的圖像，開啟時沒有瀏覽器介面。第一次開啟時，它會自動以您的身分登入。",
		homeShow: "查看步驟",
		homeShare: "點一下「分享」（在「•••」裡，iOS 27 在網址列的「≡」裡），如有「檢視較多」，再點一下它。",
		homeAdd: "點一下「加入主畫面」。可能需要向下捲動。",
		homeConfirm: "保持「打開為網頁App」開啟，然後點一下「加入」。",
		homeOpenSoon: "接著在一天之內從新圖像開啟 Pi，它才能自動登入。",
		homeOpenOnceMore: "接著從新圖像開啟 Pi。您需要再登入一次。",
		homeOldIcon: "如果舊的 Pi 圖像要求您登入，可以將它刪除。",
		homeSignInFirst: "請先在這個瀏覽器登入 Pi",
		homeSignInFirstText:
			"在已登入 Pi 的地方開啟「您的設定」中的「登入另一部裝置」，然後在這裡開啟該連結。之後再將 Pi 加入主畫面。",
		homeSignInFirstOwner: "在執行 Pi 的電腦上，指令 pi-roam login 也會建立這樣的連結。",
		homeElsewhere: "請在 iPhone 或 iPad 上開啟此頁面",
		homeElsewhereText: "它會在那裡將 Pi 加入主畫面。",
		homeFailed: "Pi 沒有回應",
		tryAgain: "再試一次",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
