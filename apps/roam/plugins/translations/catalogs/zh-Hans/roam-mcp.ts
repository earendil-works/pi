// Simplified Chinese catalog for pi.roam-mcp.

import { formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/roam-mcp";
import { afterHan, beforeHan, spaced } from "./spacing.ts";

const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

export const catalog = {
	namespace: "pi.roam-mcp",
	locale: "zh-Hans",
	messages: {
		connectedApps: "已连接的应用",
		intro: (days: number) =>
			`让 MCP 客户端以你的身份连接到工作区。客户端只能在你的权限范围内操作。Token 连续 ${formatNumber(days)} 天未使用就会过期。`,
		yourApps: "你的应用",
		noApps: "你还没有连接任何应用。",
		connectApp: "连接应用…",
		thisPi: "此 Pi",
		allowGuests: "允许访客连接应用",
		guestPolicy: "关闭后，只有所有者可以连接应用。访客已连接的应用将无法访问工作区，直到重新开启此设置。",
		paused: "所有者已禁止访客连接应用。你的应用暂时无法访问工作区，但你仍可撤销其访问权限。",
		appLimit: (limit: number) =>
			`请先撤销一个应用的访问权限，再连接其他应用。最多可连接 ${formatNumber(limit)} 个应用。`,
		connectTitle: "连接应用",
		appName: "应用名称",
		workspace: "工作区",
		chooseWorkspace: "选择工作区…",
		searchWorkspaces: "搜索工作区",
		noWorkspaces: "没有可用的工作区。",
		noMatches: "没有匹配项。",
		role: "角色上限",
		viewer: "查看者",
		participant: "参与者",
		editor: "编辑者",
		admin: "管理员",
		readOnly: "只读",
		readOnlyHint: "即使角色有修改权限，应用也不能进行修改。",
		descendants: "包含所有下级工作区",
		limit: "请只授予此应用所需的最低访问权限。Token 只会显示一次。",
		connect: "连接",
		setup: (name: string) => `设置${afterHan(name)}`,
		direct: "请通过 localhost 或可信的 HTTPS 连接直接访问此 Pi。不支持中继连接。",
		instructions:
			"在 MCP 客户端中选择 Streamable HTTP，并使用此服务器网址。请在 Authorization 请求头的值中依次填入 Bearer、一个空格和 Token。",
		serverUrl: "服务器网址",
		copyUrl: "复制服务器网址",
		token: "应用 Token",
		copyToken: "复制 Token",
		copied: "已复制",
		copyFailed: "无法复制。请选择文本并手动复制。",
		once: "关闭前，请将 Token 保存到应用的机密存储中。之后将无法再次查看。切勿将 Token 放入网址或聊天消息中。",
		done: "完成",
		below: (place: string) => `${beforeHan(place)}及下级`,
		roleLimit: (role: string) => `最高为${afterHan(role)}`,
		readLimit: (role: string) => `最高为${afterHan(role)} · 只读`,
		neverUsed: "从未使用",
		lastUsed: (at: number) => `上次使用：${formatTime(at, WHEN)}`,
		revokeApp: (name: string) => `撤销${spaced(name)}的访问权限`,
		revokeTitle: (name: string) => `撤销“${name}”的访问权限？`,
		revokeHint: "此 Token 将失效。过去的活动仍会显示在此处。",
		revoke: "撤销",
		revoked: (name: string) => `已撤销${spaced(name)}的访问权限`,
		activity: "最近活动",
		noActivity: "暂无应用活动。",
		started: (at: number) => `已开始 · ${formatTime(at, WHEN)}`,
		completed: (at: number) => `已完成 · ${formatTime(at, WHEN)}`,
		failed: (at: number) => `失败 · ${formatTime(at, WHEN)}`,
		loadMore: "加载更多",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
