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
		newPlace: "改用其他文件夹或机器会开始一份新备份，每个会话都会重新完整上传。",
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
		pausedNoTarget: "已暂停，选择备份目标后继续",
		since: (at: number) => `自 ${formatTime(at, WHEN)} 起`,
		more: "更多会话",
		aSession: "某个会话",
		noSession: "此会话已不存在。",
		targetSuperseded: "已保存了更新的备份目标选择。",
		policyWaitsForTarget: "备份目标有效之前，备份保持关闭。",
		policyNameOrganization: "请为 Radius 目标添加组织。在文件中，它必须说明要备份到谁的账号。",
		policyTargetFailed: "无法打开备份目标。",
		policyMachineByKey: '请通过键指定文件夹所在的机器：{ "thing": "<kind>:<key>" }。',
		folder: "文件夹",
		radius: "你的 Radius 账号",
		useRadius: "备份到你的 Radius 账号",
		radiusSetup: "请在“全局 → Radius 连接”中登录，才能备份到此处。",
		radiusOwner: "所有者需要在“全局 → Radius 连接”中登录，才能备份到此处。",
		restoreWhy: "从备份恢复 Pi",
		restoreFolder: "文件夹",
		restoreOnMachine: "请选择此 Pi 某台机器上的备份文件夹。如果其所在机器不在列表中，请先添加该机器。",
		restoreOnlyThisDevice: "目前只连接了本设备。如果备份在另一台电脑上，请先通过“添加机器”添加它。",
		restoreMachineReady: "就绪",
		restoreMachineUnavailable: "不可用",
		restoreAddMachine: "添加机器",
		restoreWhose: "要恢复哪个 Pi？",
		restoreNone: "所选的文件夹或账号中没有 Pi 的备份。",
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
		restoreKeyNote: "可选。输入旧 Pi 的恢复密钥可保留其登录凭据。否则，需要重新登录每项服务。",
		restoreKeyShow: "显示",
		restoreKeyHide: "隐藏",
		restoreKeyWrong: "此恢复密钥无法打开此备份中的登录凭据。请检查密钥；留空则恢复时不含登录凭据。未做任何更改。",
		restoreBack: "返回",
		restoreDone: "正在恢复你的 Pi…准备就绪后此页面会重新加载。",
		radiusSignedOut: "此 Pi 未登录 Radius。请在“全局 → Radius 连接”中登录。",
		radiusOtherOrganization: "此 Pi 登录的 Radius 组织与其备份所在的组织不同。请在“全局 → Radius 连接”中登录该组织。",
		noTargetType: (type: string) => `此 Pi 没有类型为 ${type} 的备份目标。`,
		badTargetSettings: (reason: string) => `这些设置不适用于该备份目标：${reason}`,
		machineUnavailable: "无法连接到此文件夹所在的机器。请检查它是否在线。",
		folderMissing: (path: string) => `找不到文件夹 ${path}。请检查其所在的驱动器或网络共享是否已连接。`,
		notAFolder: (path: string) => `${path} 不是文件夹。`,
		noAccess: (path: string) => `Pi 无权写入 ${path}。请选择其他文件夹。`,
		notAbsolute: (path: string) =>
			`${path} 不是完整路径。请输入以 / 开头的路径（在 Windows 上以驱动器开头，如 C:\\）。`,
		insidePiData: "请选择 Pi 自身数据文件夹之外的文件夹。",
		noTarget: "请先选择备份目标。",
		notNewPi: "此 Pi 已有会话。备份只能恢复到新的 Pi 中。",
		noBackupThere: (device: string) => `此处没有${spaced(device)}的备份。`,
		restoring: "恢复已在进行中。",
		uploadFailed: "上传失败。",
		stoppedDiverged: "另一个 Pi 先更改了此会话，因此其备份与此会话不再一致。",
		stoppedBehind: "备份中有此会话已不再包含的更改。",
		stoppedRefused: "备份目标拒绝了一次上传。",
		invalidTarget: "在你更改之前，此备份目标无法使用。",
		catchUpFailed: "此会话已有 7 天无法备份。打开它即可重试。",
		restoreCancelled: "恢复已取消。未做任何更改。",
		restoreFailed: "恢复失败。未做任何更改。请重试。",
		restoreStaged: "恢复已完成。Pi 正在重启…",
		restoreReloaded: "备份插件已重新加载，因此恢复已停止。未做任何更改。请重试。",
		restoreStuck: "恢复中途失败，且无法撤销。Pi 在重启前不接受任何更改，重启后可能会作为恢复后的 Pi 启动。",
		restorePulling: (done: number, total: number) =>
			total === 0
				? "正在恢复你的 Pi…"
				: `正在恢复你的 Pi…已完成 ${formatNumber(done)}/${formatNumber(total)} 个会话`,
		restoreElsewhere: "恢复期间在其他地方所做的更改不会保留。",
		restoreCancel: "取消",
		notSupervised:
			"Pi 在前台运行（pi-roam server），因此恢复后没有任何程序会重新启动它。请用 pi-roam start 启动它，然后再恢复。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
