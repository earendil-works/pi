// Simplified Chinese catalog for pi.debug.

import { formatBytes, formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/debug";

// Module constants: `formatTime` and `formatNumber` cache their formatters per language and options object.
const MOMENT: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "medium" };
const CLOCK: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" };
// Token counts as Chinese developers write them ("200K", "1M"), not Chinese compact notation's "20万": English's
// compact form, whatever the page's language.
const TOKENS = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
// Dollars with the plain "$" ("$0.0312"), not Chinese's "US$".
const DOLLARS: Intl.NumberFormatOptions = {
	style: "currency",
	currency: "USD",
	currencyDisplay: "narrowSymbol",
	maximumFractionDigits: 4,
};

/** A span of milliseconds the way the trace shows it: 840 毫秒, 2.4 秒, 3 分 12 秒. */
function duration(ms: number): string {
	if (ms < 1000) return `${formatNumber(Math.round(ms))} 毫秒`;
	if (ms < 60_000) return `${formatNumber(Math.round(ms / 100) / 10)} 秒`;
	const minutes = Math.floor(ms / 60_000);
	return `${formatNumber(minutes)} 分 ${formatNumber(Math.round((ms % 60_000) / 1000))} 秒`;
}

export const catalog = {
	namespace: "pi.debug",
	locale: "zh-Hans",
	messages: {
		title: "会话信息",
		loading: "加载中…",
		refresh: "刷新",
		noAccess: "会话信息需要此会话的编辑者角色：它会显示 Agent 的提示词和会话的所有存储。",
		conversation: "对话",
		conversationName: (name: string, key: string) => `${name} · ${key}`,
		main: "主对话",
		copy: "复制",
		copied: "已复制",
		none: "无",
		yes: "是",
		no: "否",
		tabOverview: "概览",
		tabTrace: "跟踪",
		tabPrompt: "提示词",
		tabContext: "上下文",
		tabTasks: "任务",
		tabData: "数据",
		tabs: "会话信息分区",
		count: (n: number) => formatNumber(n),
		compact: (n: number) => TOKENS.format(n),
		bytes: (n: number) => formatBytes(n),
		dollars: (n: number) => formatNumber(n, DOLLARS),
		duration,
		moment: (at: number) => formatTime(at, MOMENT),
		clock: (at: number) => formatTime(at, CLOCK),
		estimatedTokens: (n: number) => `约 ${TOKENS.format(n)} Token`,
		chars: (n: number) => `${formatNumber(n)} 个字符`,
		entry: (n: number) => `第 ${formatNumber(n)} 条记录`,

		// Overview
		session: "会话",
		sessionId: "会话 ID",
		mainConversation: "主对话",
		model: "模型",
		modelProvider: "模型提供商",
		thinking: "思考",
		location: "工作位置",
		conversations: "对话",
		runState: "运行状态",
		lastActivity: "最近活动",
		workerProcess: "工作进程",
		pid: "进程 ID",
		runtime: "运行时",
		uptime: "已运行",
		memory: "内存（RSS）",
		heap: "JavaScript 堆",
		heapOf: (used: number, total: number) => `${formatBytes(used)} / ${formatBytes(total)}`,
		storage: "存储",
		folder: "文件夹",
		storageNote: "工作进程的私有文件夹：其存储保存 Durable 的对话、记录、文档和任务。",
		durable: "Durable",
		scheduling: "调度",
		workToRun: "待运行的工作",
		nextWake: "下次唤醒",
		liveTasks: "活动任务",
		submissions: "排队中和已放入的输入",
		usage: "用量",
		usageNote: "所有对话的模型调用，包括失败和中止的调用。",
		input: "输入",
		output: "输出",
		cacheRead: "缓存读取",
		cacheWrite: "缓存写入",
		cost: "费用",
		runSettings: "运行设置",

		// Trace
		runs: "运行",
		modelCalls: "模型调用",
		toolCalls: "工具调用",
		errors: "错误",
		cacheHit: "缓存命中",
		contextPerRequest: "每次请求的上下文",
		contextPerRequestNote: "每次模型调用的输入 Token；颜色较深的部分读取自提供商的缓存。",
		contextBar: (n: number, cached: number) => `${TOKENS.format(n)} Token，其中 ${TOKENS.format(cached)} 来自缓存`,
		earlierRun: "开始于已加载的记录之前",
		loadEarlier: "加载更早的记录",
		noEntries: "此处还没有内容。",
		promptChange: (set: readonly string[], removed: readonly string[], toolsAdded: number, toolsRemoved: number) => {
			const parts = [
				set.length > 0 ? `设置了 ${set.join("、")}` : undefined,
				removed.length > 0 ? `移除了 ${removed.join("、")}` : undefined,
				toolsAdded > 0 ? `添加了 ${formatNumber(toolsAdded)} 个工具` : undefined,
				toolsRemoved > 0 ? `移除了 ${formatNumber(toolsRemoved)} 个工具` : undefined,
			].filter((part) => part !== undefined);
			return parts.length === 0 ? "提示词已更改" : `提示词已更改：${parts.join("；")}`;
		},
		compacted: "上下文已压缩",
		reset: "上下文已重置",
		otherEntry: (kind: string) => kind,
		modelCall: (model: string) => model,
		nestedNote: "脚本发起的调用：其耗时依次排开显示。",
		started: "开始时间",
		took: "耗时",
		stopReason: "停止原因",
		respondedAs: "实际响应模型",
		api: "API",
		reasoning: "推理",
		text: "文本",
		thinkingChars: "思考",
		calls: "调用",
		call: "调用",
		outcome: "结果",
		ok: "成功",
		failed: "失败",
		unfinished: "未完成",
		arguments: "参数",
		role: "角色",
		called: "调用时间",
		noResultYet: "等待中",
		noResultYetNote: "尚无结果：仍在运行，或运行在其答复前已停止",
		images: "图片",
		error: "错误",
		showEntry: "显示记录",
		hideEntry: "隐藏记录",
		task: "任务",

		// Prompt
		promptInEffect: "当前生效的系统提示词",
		promptNote: "根据上下文中的 pi.system 记录重放：与发送给模型的内容完全一致，顺序也相同。",
		sectionCount: (n: number) => `${formatNumber(n)} 个部分`,
		copyPrompt: "复制提示词",
		toolsInEffect: "当前生效的工具",
		toolCount: (n: number) => `${formatNumber(n)} 个工具`,
		renderedNothing: "Agent 渲染但当前没有显示内容的部分",
		agent: "Agent",
		workingFolder: "工作文件夹",
		turnLimit: "轮次上限",
		instructions: "指令",
		compaction: "压缩",
		extensions: "扩展",
		offered: "提供给模型",
		callable: "可从脚本调用",
		hooks: "钩子",
		systemEntries: "系统记录",

		// Context
		nextRequest: "下一次请求的上下文",
		contextNote: "大小按字符数估算（约每 4 个字符计 1 个 Token）；上一次请求的 Token 数来自提供商。",
		startsAt: "起始于",
		start: "对话开头",
		lastRequest: "上一次请求",
		messages: "消息",
		roleSystem: "系统",
		roleUser: "用户",
		roleAssistant: "助手",
		roleToolResult: "工具结果",
		tool: "工具",
		size: "大小",

		// Tasks
		tasksNote: "Durable 的活动任务，实时变化：每次运行的生成、工具调用、压缩和子 Agent。",
		noTasks: "没有活动任务：没有正在运行或等待的内容。",
		state: "状态",
		background: "后台",
		aborting: "正在中止",
		scheduler: "调度器",
		blocked: (reason: string) => `已阻塞：${reason}`,
		waitingOn: (tasks: readonly string[]) => `正在等待 ${tasks.join("、")}`,
		sleepingUntil: (at: number) => `休眠至 ${formatTime(at, CLOCK)}`,

		// Data
		documents: "文档",
		record: "对话数据记录",
		agentThing: "Agent 条目（服务器上的行）",
		entries: "记录",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
