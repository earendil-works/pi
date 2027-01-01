// Simplified Chinese catalog for pi.sign-in.

import { formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/sign-in";
import { spaced } from "./spacing.ts";

/** When a device link stops working: its hour and minute. */
const UNTIL: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };

export const catalog = {
	namespace: "pi.sign-in",
	locale: "zh-Hans",
	messages: {
		owner: "所有者链接",
		invite: "邀请链接",
		link: "登录链接",
		signingIn: "正在登录…",
		linkUsed: "此链接已用完或已过期。",
		stillSignedIn: (name: string) => `你已经以${spaced(name)}的身份登录。`,
		nextTime: (address: string) => `下次请在 ${address} 打开 Pi：此浏览器会保持登录状态。`,
		continueToPi: "继续前往 Pi",
		yourName: "你的名字",
		yourNameHint: "此处其他人看到的名字。",
		join: "加入",
		refusedInvalid: "此链接已用完，或不是有效的邀请链接。",
		refusedExpired: "此链接已过期。请向发送者索取新链接。",
		refusedGone: "此链接指向的位置已不存在。",
		refusedInviter: "创建此链接的人已无法再邀请他人加入此处。请向那里的其他人索取新链接。",
		refusedGroupGone: "此链接要将你加入的群组已不存在。请向发送者索取新链接。",
		linkFailed: "出了点问题。请重新加载页面后重试。",
		ownerNotSignedOut: "无法在此让所有者退出登录。",
		noAccess: (owner: string) => `你没有访问此 Pi 的权限。请让${spaced(owner)}与你共享。`,
		relayedSignInFailed: "无法让你登录此 Pi。请重新加载后重试。",
		signInAnotherDevice: "登录另一台设备",
		signInAnotherBrowser: "登录此设备上的另一个浏览器",
		deviceLinkHint: "一次性链接可让另一个浏览器或设备以你的身份登录。请在那里打开链接，或扫描其二维码。",
		deviceLinkHere: "一次性链接可让另一个浏览器以你的身份登录，但仅限本设备：此 Pi 没有其他设备可以访问的主机名。",
		newDeviceLink: "生成新链接",
		deviceLinkOpen: (until: number) =>
			`请在 ${formatTime(until, UNTIL)} 之前在另一台设备上打开此链接。链接只能使用一次；生成新链接后，此链接即失效。`,
		deviceLinkLabel: "登录链接",
		deviceLinkQr: "登录链接的二维码",
		deviceLinkOpenHere: (until: number) =>
			`请在 ${formatTime(until, UNTIL)} 之前在本设备的另一个浏览器中打开此链接。链接只能使用一次；生成新链接后，此链接即失效。`,
		deviceLinkExpired: "链接已过期。请生成新链接。",
		copy: "复制",
		linkNoAddress:
			"登录链接需要此 Pi 自己的网址，而此页面是通过中继访问的。请为此 Pi 设置公开网址，或在运行 Pi 的地方生成链接。",
		linkNotHere: "无法在此处生成登录链接。请在浏览器中打开 Pi 并在那里生成。",
		homeScreen: "主屏幕",
		homeTitle: "将 Pi 添加到主屏幕",
		homeText: "Pi 会有自己的图标，打开时没有浏览器界面。首次打开时，它会自动以你的身份登录。",
		homeShow: "查看步骤",
		homeShare: "轻点“共享”（在“•••”里，iOS 27 在地址栏的“≡”里），如有“查看更多”，再轻点它。",
		homeAdd: "轻点“添加到主屏幕”。可能需要向下滚动。",
		homeConfirm: "保持“作为网页App打开”开启，然后轻点“添加”。",
		homeOpenSoon: "然后在一天之内从新图标打开 Pi，它才能自动登录。",
		homeOpenOnceMore: "然后从新图标打开 Pi。你需要再登录一次。",
		homeOldIcon: "如果旧的 Pi 图标要求你登录，可以将其删除。",
		homeSignInFirst: "请先在此浏览器中登录 Pi",
		homeSignInFirstText:
			"在已登录 Pi 的地方打开“你的设置”中的“登录另一台设备”，然后在这里打开该链接。之后再将 Pi 添加到主屏幕。",
		homeSignInFirstOwner: "在运行 Pi 的电脑上，命令 pi-roam login 也会生成这样的链接。",
		homeElsewhere: "请在 iPhone 或 iPad 上打开此页面",
		homeElsewhereText: "它会在那里将 Pi 添加到主屏幕。",
		homeFailed: "Pi 没有响应",
		tryAgain: "重试",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
