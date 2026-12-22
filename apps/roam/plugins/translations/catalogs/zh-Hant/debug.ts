// Traditional Chinese catalog for pi.debug.

import { formatBytes, formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/debug";
import { afterHan } from "./spacing.ts";

// Module constants: `formatTime` and `formatNumber` cache their formatters per language and options object.
const MOMENT: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "medium" };
const CLOCK: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" };
const DOLLARS: Intl.NumberFormatOptions = {
	style: "currency",
	currency: "USD",
	currencyDisplay: "narrowSymbol",
	maximumFractionDigits: 4,
};
// Token counts as Taiwan's developers write them (200K, 1M): zh-Hant's own compact notation gives 20萬.
const COMPACT = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

/** A span of milliseconds the way the trace shows it: 840 毫秒, 2.4 秒, 3 分 12 秒. */
function duration(ms: number): string {
	if (ms < 1000) return `${formatNumber(Math.round(ms))} 毫秒`;
	if (ms < 60_000) return `${formatNumber(Math.round(ms / 100) / 10)} 秒`;
	const minutes = Math.floor(ms / 60_000);
	return `${formatNumber(minutes)} 分 ${formatNumber(Math.round((ms % 60_000) / 1000))} 秒`;
}

export const catalog = {
	namespace: "pi.debug",
	locale: "zh-Hant",
	messages: {
		title: "工作階段資訊",
		loading: "載入中…",
		refresh: "重新整理",
		noAccess:
			"您需要此工作階段的編輯者角色才能開啟「工作階段資訊」，因為它會顯示 Agent 的提示詞與工作階段的所有儲存區。",
		conversation: "對話",
		conversationName: (name: string, key: string) => `${name} · ${key}`,
		main: "主要",
		copy: "複製",
		copied: "已複製",
		none: "無",
		yes: "是",
		no: "否",
		tabOverview: "總覽",
		tabTrace: "追蹤",
		tabPrompt: "提示詞",
		tabContext: "Context",
		tabTasks: "任務",
		tabData: "資料",
		tabs: "工作階段資訊區段",
		count: (n: number) => formatNumber(n),
		compact: (n: number) => COMPACT.format(n),
		bytes: (n: number) => formatBytes(n),
		dollars: (n: number) => formatNumber(n, DOLLARS),
		duration,
		moment: (at: number) => formatTime(at, MOMENT),
		clock: (at: number) => formatTime(at, CLOCK),
		estimatedTokens: (n: number) => `約 ${COMPACT.format(n)} 個 Token`,
		chars: (n: number) => `${formatNumber(n)} 個字元`,
		entry: (n: number) => `條目 ${formatNumber(n)}`,

		// Overview
		session: "工作階段",
		sessionId: "工作階段 ID",
		mainConversation: "主要對話",
		model: "模型",
		modelProvider: "模型供應商",
		thinking: "思考",
		location: "工作位置",
		conversations: "對話",
		runState: "執行狀態",
		lastActivity: "上次活動",
		workerProcess: "Worker 處理程序",
		pid: "處理程序 ID",
		runtime: "執行環境",
		uptime: "已執行時間",
		memory: "記憶體（RSS）",
		heap: "JavaScript 堆積",
		heapOf: (used: number, total: number) => `${formatBytes(used)} / ${formatBytes(total)}`,
		storage: "儲存空間",
		folder: "資料夾",
		storageNote: "Worker 的私人資料夾：其儲存區存放 Durable 的對話、條目、文件與任務。",
		durable: "Durable",
		scheduling: "排程",
		workToRun: "待執行的工作",
		nextWake: "下次喚醒",
		liveTasks: "進行中的任務",
		submissions: "已排入佇列與已放入的輸入",
		usage: "用量",
		usageNote: "所有對話的模型呼叫，包含失敗與中止的呼叫。",
		input: "輸入",
		output: "輸出",
		cacheRead: "快取讀取",
		cacheWrite: "快取寫入",
		cost: "費用",
		runSettings: "執行設定",

		// Trace
		runs: "執行",
		modelCalls: "模型呼叫",
		toolCalls: "工具呼叫",
		errors: "錯誤",
		cacheHit: "快取命中",
		contextPerRequest: "每次請求的 Context",
		contextPerRequestNote: "每次模型呼叫的輸入 Token；較深的部分是從供應商的快取讀取的。",
		contextBar: (n: number, cached: number) =>
			`${COMPACT.format(n)} 個 Token，其中 ${COMPACT.format(cached)} 個來自快取`,
		earlierRun: "在已載入的條目之前開始",
		loadEarlier: "載入較早的條目",
		noEntries: "這裡還沒有任何內容。",
		promptChange: (set: readonly string[], removed: readonly string[], toolsAdded: number, toolsRemoved: number) => {
			const parts = [
				set.length > 0 ? `已設定${afterHan(set.join("、"))}` : undefined,
				removed.length > 0 ? `已移除${afterHan(removed.join("、"))}` : undefined,
				toolsAdded > 0 ? `已新增 ${formatNumber(toolsAdded)} 個工具` : undefined,
				toolsRemoved > 0 ? `已移除 ${formatNumber(toolsRemoved)} 個工具` : undefined,
			].filter((part) => part !== undefined);
			return parts.length === 0 ? "提示詞已變更" : `提示詞已變更：${parts.join("；")}`;
		},
		compacted: "Context 已壓縮",
		reset: "Context 已重設",
		otherEntry: (kind: string) => kind,
		modelCall: (model: string) => model,
		nestedNote: "指令碼發出的呼叫：依序排列其耗時。",
		started: "開始時間",
		took: "耗時",
		stopReason: "停止原因",
		respondedAs: "回應模型",
		api: "API",
		reasoning: "推理",
		text: "文字",
		thinkingChars: "思考",
		calls: "呼叫",
		call: "呼叫",
		outcome: "結果",
		ok: "成功",
		failed: "失敗",
		unfinished: "未完成",
		arguments: "引數",
		role: "角色",
		called: "呼叫時間",
		noResultYet: "等待中",
		noResultYetNote: "尚無結果：仍在執行中，或執行在回應前已停止",
		images: "圖片",
		error: "錯誤",
		showEntry: "顯示條目",
		hideEntry: "隱藏條目",
		task: "任務",

		// Prompt
		promptInEffect: "目前生效的系統提示詞",
		promptNote: "從 Context 中的 pi.system 條目重播：完全依照傳送給模型的內容與順序。",
		sectionCount: (n: number) => `${formatNumber(n)} 個區段`,
		copyPrompt: "複製提示詞",
		toolsInEffect: "目前生效的工具",
		toolCount: (n: number) => `${formatNumber(n)} 個工具`,
		renderedNothing: "目前沒有內容可顯示的區段",
		agent: "Agent",
		workingFolder: "工作資料夾",
		turnLimit: "回合上限",
		instructions: "指示",
		compaction: "壓縮",
		extensions: "擴充功能",
		offered: "提供給模型",
		callable: "可從指令碼呼叫",
		hooks: "掛鉤",
		systemEntries: "系統條目",

		// Context
		nextRequest: "下一次請求的 Context",
		contextNote: "大小依字元數估算（約 4 個字元為 1 個 Token）；上一次請求的 Token 數由供應商提供。",
		startsAt: "起點",
		start: "對話的開頭",
		lastRequest: "上一次請求",
		messages: "訊息",
		roleSystem: "系統",
		roleUser: "使用者",
		roleAssistant: "助理",
		roleToolResult: "工具結果",
		tool: "工具",
		size: "大小",

		// Tasks
		tasksNote: "Durable 進行中的任務，隨變化即時更新：每次執行的生成、其工具呼叫、壓縮與子 Agent。",
		noTasks: "沒有進行中的任務：目前沒有任何東西在執行或等待。",
		state: "狀態",
		background: "背景",
		aborting: "中止中",
		scheduler: "排程器",
		blocked: (reason: string) => `受阻：${reason}`,
		waitingOn: (tasks: readonly string[]) => `正在等待${afterHan(tasks.join("、"))}`,
		sleepingUntil: (at: number) => `休眠至 ${formatTime(at, CLOCK)}`,

		// Data
		documents: "文件",
		record: "對話資料",
		agentThing: "Agent 項目（伺服器的資料列）",
		entries: "條目",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
