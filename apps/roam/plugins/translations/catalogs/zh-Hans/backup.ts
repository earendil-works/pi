// Simplified Chinese catalog for pi.backup.

import { formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/backup";
import { spaced } from "./spacing.ts";

/** How a time shows (a state's start, a backup's last one): one options object, so one formatter per language. */
const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** How the time of day shows, 今天 and 昨天. */
const CLOCK: Intl.DateTimeFormatOptions = { timeStyle: "short" };

export const catalog = {
	namespace: "pi.backup",
	locale: "zh-Hans",
	messages: {
		kindTitle: "备份",
		tickManage: "管理",
		enabled: "备份此 Pi",
		enabledSoon: "即将推出：暂时还不能开启备份。",
		where: "备份目标",
		saveRecoveryKey: "请将恢复密钥保存在安全的地方；恢复登录凭据时需要用到它。",
		newPlace: "改用其他文件夹或机器即开始一份新备份：每个会话都会完整上传到那里。",
		chooseTarget: "选择",
		otherTarget: (type: string) => `类型为 ${type} 的目标`,
		clear: "清除",
		notYet: "尚未备份",
		sessions: "会话",
		sessionsSynced: "已备份",
		sessionsRetrying: "正在重试",
		sessionsPaused: "已暂停",
		sessionsStopped: "已停止",
		stateCount: (count: number) => formatNumber(count),
		sessionSynced: "已备份",
		sessionStoppedWhy: (error: string) => `已停止：${error}`,
		piSynced: "已备份",
		piStoppedWhy: (error: string) => `已停止：${error}`,
		uploading: "正在上传",
		retryingWhy: (error: string) => `正在重试：${error}`,
		pausedOff: "已暂停：备份已关闭",
		pausedNoTarget: "已暂停：未选择备份目标",
		since: (at: number) => `自 ${formatTime(at, WHEN)} 起`,
		more: "更多会话",
		aSession: "某个会话",
		noSession: "此会话已不存在。",
		targetSuperseded: "已保存了更新的备份目标选择。",
		policyWaitsForTarget: "正在等待有效的目标。",
		policyNameOrganization: "请指定组织：文件中的 Radius 目标必须说明是谁的账号。",
		policyTargetFailed: "无法打开该目标。",
		policyMachineByKey: '请通过键指定文件夹所在的机器：{ "thing": "<kind>:<key>" }。',
		folder: "文件夹",
		radius: "你的 Radius 账号",
		useRadius: "备份到你的 Radius 账号",
		radiusSetup: "请在“全局 → Radius 连接”中登录，才能备份到此处。",
		radiusOwner: "所有者需要在“全局 → Radius 连接”中登录，才能备份到此处。",
		restoreWhy: "从备份恢复 Pi",
		restoreFolder: "文件夹",
		restoreOnMachine: "备份文件夹位于此 Pi 的某台机器上。如果它在你跳过的机器上，请先添加该机器。",
		restoreOnlyThisDevice: "目前只连接了本设备。如果备份在另一台电脑上，请先通过“添加机器”添加它。",
		restoreMachineReady: "就绪",
		restoreMachineUnavailable: "不可用",
		restoreAddMachine: "添加机器",
		restoreWhose: "恢复谁的备份？",
		restoreNone: "那里没有 Pi 的备份。",
		restoreDetails: (at: number | null, days: number, sessions: number) =>
			`${
				at === null
					? "上次备份时间未知"
					: days <= 0
						? `上次备份：今天 ${formatTime(at, CLOCK)}`
						: days === 1
							? `上次备份：昨天 ${formatTime(at, CLOCK)}`
							: `上次备份：${formatTime(at, WHEN)}`
			} · ${formatNumber(sessions)} 个会话`,
		restoreUnnamed: "未命名的 Pi",
		restoreKey: "恢复密钥",
		restoreKeyNote: "可选：使用旧 Pi 的恢复密钥可保留其登录凭据。否则，需要逐一重新登录。",
		restoreKeyShow: "显示",
		restoreKeyHide: "隐藏",
		restoreKeyWrong: "此密钥无法打开此备份中的登录凭据。未做任何更改：此 Pi 仍是新的。",
		restoreBack: "返回",
		restoreDone: "正在恢复你的 Pi…准备就绪后此页面会重新加载。",
		radiusSignedOut: "此 Pi 当前未登录 Radius。",
		radiusOtherOrganization: "此 Pi 登录的 Radius 组织与其备份所在的组织不同。",
		noTargetType: (type: string) => `此处没有类型为 ${type} 的备份目标。`,
		badTargetSettings: (reason: string) => `这些设置不适用于该备份目标：${reason}`,
		machineUnavailable: "目前无法连接到此文件夹所在的机器。",
		folderMissing: (path: string) => `文件夹 ${path} 当前不存在（驱动器或网络共享未连接？）。`,
		notAFolder: (path: string) => `${path} 不是文件夹。`,
		noAccess: (path: string) => `Pi 无权写入 ${path}。`,
		notAbsolute: (path: string) => `${path} 不是完整路径：请从机器文件系统的根目录开始。`,
		insidePiData: "备份不能放在 Pi 自身的数据文件夹中。",
		noTarget: "请先选择备份目标。",
		notNewPi: "此 Pi 不是新的：恢复会替换其中已有的内容。",
		noBackupThere: (device: string) => `此处没有${spaced(device)}的备份。`,
		restoring: "恢复已在进行中。",
		uploadFailed: "上传失败。",
		stoppedDiverged: "另一个 Pi 先继续了此会话：备份中的历史不属于此会话。",
		stoppedBehind: "此会话丢失了其备份中已有的更改。",
		stoppedRefused: "备份目标拒绝了一次上传。",
		invalidTarget: "在你更改之前，此备份目标无法使用。",
		catchUpFailed: "此会话已有 7 天无法备份。打开它时会重试。",
		restoreCancelled: "恢复已取消。未做任何更改：此 Pi 仍是新的。",
		restoreFailed: "恢复失败。未做任何更改：此 Pi 仍是新的。",
		restoreStaged: "恢复已完成：Pi 将重启并进入恢复后的状态。",
		restoreReloaded: "恢复已停止：备份插件已重新加载。未做任何更改：此 Pi 仍是新的。",
		restoreStuck:
			"恢复在标记已恢复的 Pi 后失败，且无法移除该标记。Pi 目前不接受任何更改，下次启动时可能会成为恢复后的 Pi。",
		restorePulling: (done: number, total: number) =>
			total === 0
				? "正在恢复你的 Pi…"
				: `正在恢复你的 Pi…已完成 ${formatNumber(done)}/${formatNumber(total)} 个会话`,
		restoreElsewhere: "恢复期间在其他地方所做的更改不会保留。",
		restoreCancel: "取消",
		notSupervised:
			"恢复后没有任何程序会重新启动此 Pi：它在前台运行（pi-roam server）。请用 pi-roam start 启动它，然后再恢复。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
