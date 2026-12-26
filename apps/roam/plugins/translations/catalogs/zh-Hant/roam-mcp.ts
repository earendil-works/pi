// Traditional Chinese catalog for pi.roam-mcp.

import { formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/roam-mcp";
import { afterHan, beforeHan, spaced } from "./spacing.ts";

const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

export const catalog = {
	namespace: "pi.roam-mcp",
	locale: "zh-Hant",
	messages: {
		connectedApps: "已連結的應用程式",
		intro: (days: number) =>
			`讓 MCP 用戶端以您的身分連線到工作區。用戶端只能在您的權限範圍內操作。Token 若連續 ${formatNumber(days)} 天未使用就會到期。`,
		yourApps: "您的應用程式",
		noApps: "您尚未連結任何應用程式。",
		connectApp: "連結應用程式…",
		thisPi: "此 Pi",
		allowGuests: "允許訪客連結應用程式",
		guestPolicy: "關閉後，只有擁有者能連結應用程式。訪客已連結的應用程式將無法存取工作區，直到您重新開啟此設定。",
		paused: "擁有者已關閉訪客連結應用程式的功能。您的應用程式暫時無法存取工作區，但您仍可撤銷其存取權。",
		appLimit: (limit: number) =>
			`請先撤銷一個應用程式的存取權，再連結其他應用程式。最多可連結 ${formatNumber(limit)} 個應用程式。`,
		connectTitle: "連結應用程式",
		appName: "應用程式名稱",
		workspace: "工作區",
		chooseWorkspace: "選擇工作區…",
		searchWorkspaces: "搜尋工作區",
		noWorkspaces: "沒有可用的工作區。",
		noMatches: "沒有符合的結果。",
		role: "角色上限",
		viewer: "檢視者",
		participant: "參與者",
		editor: "編輯者",
		admin: "管理員",
		readOnly: "唯讀",
		readOnlyHint: "即使角色有修改權限，應用程式也無法進行變更。",
		descendants: "包含所有下層工作區",
		limit: "請只授予此應用程式所需的最低存取權。Token 只會顯示一次。",
		connect: "連結",
		setup: (name: string) => `設定${afterHan(name)}`,
		direct: "請使用 localhost 或受信任的 HTTPS 直接連線到此 Pi。不支援中繼連線。",
		instructions:
			"請在 MCP 用戶端中選擇 Streamable HTTP，並使用此伺服器網址。Authorization 標頭的值依序為 Bearer、一個半形空格和 Token。",
		serverUrl: "伺服器網址",
		copyUrl: "複製伺服器網址",
		token: "應用程式 Token",
		copyToken: "複製 Token",
		copied: "已複製",
		copyFailed: "無法複製。請選取文字並手動複製。",
		once: "關閉前，請將 Token 儲存到應用程式的機密存放區。之後就無法再次查看。請勿將 Token 放在網址或聊天訊息中。",
		done: "完成",
		below: (place: string) => `${beforeHan(place)}及下層`,
		roleLimit: (role: string) => `最高為${afterHan(role)}`,
		readLimit: (role: string) => `最高為${afterHan(role)} · 唯讀`,
		neverUsed: "從未使用",
		lastUsed: (at: number) => `上次使用：${formatTime(at, WHEN)}`,
		revokeApp: (name: string) => `撤銷${spaced(name)}的存取權`,
		revokeTitle: (name: string) => `要撤銷「${name}」的存取權嗎？`,
		revokeHint: "此 Token 將失效。過去的活動仍會顯示在此處。",
		revoke: "撤銷",
		revoked: (name: string) => `已撤銷${spaced(name)}的存取權`,
		activity: "近期活動",
		noActivity: "目前尚無應用程式活動。",
		started: (at: number) => `已啟動 · ${formatTime(at, WHEN)}`,
		completed: (at: number) => `已完成 · ${formatTime(at, WHEN)}`,
		failed: (at: number) => `失敗 · ${formatTime(at, WHEN)}`,
		loadMore: "載入更多",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
