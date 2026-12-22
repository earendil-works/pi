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
		linkUsed: "此連結已用完或已過期。請取得新的連結再登入。",
		stillSignedIn: (name: string) => `您已經以${spaced(name)}的身分登入。`,
		nextTime: (address: string) => `下次請在 ${address} 開啟 Pi：這個瀏覽器會保持登入。`,
		continueToPi: "前往 Pi",
		yourName: "您的名稱",
		yourNameHint: "此處的其他人會看到這個名稱。",
		join: "加入",
		refusedInvalid: "此連結已用完，或不是有效的邀請連結。請向傳送連結的人索取新的連結。",
		refusedExpired: "此連結已過期。請向傳送連結的人索取新的連結。",
		refusedGone: "此連結指向的位置已不存在。",
		refusedInviter: "建立此連結的人已無法邀請他人加入這裡。請向其他人索取新的連結。",
		refusedGroupGone: "此連結要將您加入的群組已不存在。請向傳送連結的人索取新的連結。",
		linkFailed: "發生錯誤。請重新載入頁面再試一次。",
		ownerNotSignedOut: "無法在此登出擁有者。",
		noAccess: (owner: string) => `您沒有此 Pi 的存取權。請向${spaced(owner)}要求共用此 Pi。`,
		relayedSignInFailed: "無法讓您登入此 Pi。請重新載入再試一次。",
		signInAnotherDevice: "登入另一部裝置",
		signInAnotherBrowser: "登入這部裝置上的另一個瀏覽器",
		deviceLinkHint: "一次性連結可讓另一個瀏覽器或裝置以您的身分登入。請在該處開啟連結，或掃描它的 QR 碼。",
		deviceLinkHere:
			"一次性連結可讓這部裝置上的另一個瀏覽器以您的身分登入。其他裝置無法開啟它，因為此 Pi 沒有其他裝置能連線的主機名稱。",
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
			"此頁面透過中繼連線到 Pi，但登入連結需要此 Pi 自己的網址。請在「全域 → 公開網址」中新增主機名稱，或在執行 Pi 的電腦上建立連結。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
