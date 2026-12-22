// Traditional Chinese catalog for pi.backup.

import { formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/backup";
import { spaced } from "./spacing.ts";

/** How a time shows (a state's start, a backup's last one): one options object, so one formatter per language. */
const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** How the time of day shows, 今天 and 昨天. */
const CLOCK: Intl.DateTimeFormatOptions = { timeStyle: "short" };

export const catalog = {
	namespace: "pi.backup",
	locale: "zh-Hant",
	messages: {
		kindTitle: "備份",
		tickManage: "管理",
		enabled: "備份此 Pi",
		enabledSoon: "即將推出：目前還無法開啟備份。",
		where: "備份位置",
		saveRecoveryKey: "請將復原金鑰存放在安全的地方；還原您的登入資訊時需要用到它。",
		newPlace: "改用其他資料夾或機器會開始一份新的備份，每個工作階段都會重新完整上傳。",
		chooseTarget: "選擇",
		otherTarget: (type: string) => `類型為 ${type} 的目標`,
		clear: "清除",
		notYet: "尚未備份",
		sessions: "工作階段",
		sessionsSynced: "已備份",
		sessionsRetrying: "重試中",
		sessionsPaused: "已暫停",
		sessionsStopped: "已停止",
		stateCount: (count: number) => formatNumber(count),
		sessionSynced: "已備份",
		sessionStoppedWhy: (error: string) => `已停止：${error}`,
		piSynced: "已備份",
		piStoppedWhy: (error: string) => `已停止：${error}`,
		uploading: "上傳中",
		retryingWhy: (error: string) => `重試中：${error}`,
		pausedOff: "已暫停：備份已關閉",
		pausedNoTarget: "已暫停，選擇備份目標後繼續",
		since: (at: number) => `自 ${formatTime(at, WHEN)} 起`,
		more: "更多工作階段",
		aSession: "某個工作階段",
		noSession: "此工作階段已不存在。",
		targetSuperseded: "已儲存較新的備份位置選擇。",
		policyWaitsForTarget: "備份目標有效之前，備份會保持關閉。",
		policyNameOrganization: "請為 Radius 目標加上組織。在檔案中，必須註明要備份到誰的帳號。",
		policyTargetFailed: "無法開啟備份目標。",
		policyMachineByKey: '請以 kind:key 的形式指定資料夾所在的機器：{ "thing": "<kind>:<key>" }。',
		folder: "資料夾",
		radius: "您的 Radius 帳號",
		useRadius: "備份到您的 Radius 帳號",
		radiusSetup: "請在「全域 → Radius 連線」登入，才能備份到這裡。",
		radiusOwner: "擁有者必須在「全域 → Radius 連線」登入，才能備份到這裡。",
		restoreWhy: "從備份還原 Pi",
		restoreFolder: "資料夾",
		restoreOnMachine: "請選擇此 Pi 其中一台機器上的備份資料夾。如果其所在的機器不在清單中，請先新增該機器。",
		restoreOnlyThisDevice: "目前只連線了這部裝置。如果備份在另一台電腦上，請先透過「新增機器」新增它。",
		restoreMachineReady: "就緒",
		restoreMachineUnavailable: "無法使用",
		restoreAddMachine: "新增機器",
		restoreWhose: "要還原哪個 Pi？",
		restoreNone: "所選的資料夾或帳號中沒有任何 Pi 的備份。",
		restoreDetails: (at: number | null, days: number, sessions: number) =>
			`${
				at === null
					? "上次備份時間不明"
					: days <= 0
						? `上次備份：今天 ${formatTime(at, CLOCK)}`
						: days === 1
							? `上次備份：昨天 ${formatTime(at, CLOCK)}`
							: `上次備份：${formatTime(at, WHEN)}`
			} · ${formatNumber(sessions)} 個工作階段`,
		restoreUnnamed: "某個 Pi",
		restoreKey: "復原金鑰",
		restoreKeyNote: "選填。輸入舊 Pi 的復原金鑰可保留其登入資訊。若未輸入，您需要重新登入每項服務。",
		restoreKeyShow: "顯示",
		restoreKeyHide: "隱藏",
		restoreKeyWrong:
			"此復原金鑰無法開啟這份備份中的登入資訊。請檢查金鑰，或留空以在不含登入資訊的情況下還原。未做任何變更。",
		restoreBack: "返回",
		restoreDone: "正在還原您的 Pi… 完成後此頁面會重新載入。",
		radiusSignedOut: "此 Pi 未登入 Radius。請在「全域 → Radius 連線」登入。",
		radiusOtherOrganization: "此 Pi 登入的 Radius 組織與其備份所在的組織不同。請在「全域 → Radius 連線」登入該組織。",
		noTargetType: (type: string) => `此 Pi 沒有類型為 ${type} 的備份目標。`,
		badTargetSettings: (reason: string) => `這些設定不符合備份目標：${reason}`,
		machineUnavailable: "無法連線到此資料夾所在的機器。請確認它是否在線上。",
		folderMissing: (path: string) => `找不到資料夾 ${path}。請確認其所在的磁碟機或網路共用資料夾是否已連線。`,
		notAFolder: (path: string) => `${path} 不是資料夾。`,
		noAccess: (path: string) => `Pi 沒有寫入 ${path} 的權限。請選擇其他資料夾。`,
		notAbsolute: (path: string) =>
			`${path} 不是完整路徑。請輸入以 / 開頭的路徑（Windows 上則以磁碟機開頭，例如 C:\\）。`,
		insidePiData: "請選擇存放 Pi 本身資料的資料夾以外的資料夾。",
		noTarget: "請先選擇備份位置。",
		notNewPi: "此 Pi 已有工作階段。備份只能還原到新的 Pi。",
		noBackupThere: (device: string) => `此處沒有${spaced(device)}的備份。`,
		restoring: "已有還原正在進行中。",
		uploadFailed: "上傳失敗。",
		stoppedDiverged: "另一個 Pi 搶先變更了此工作階段，因此其備份與此工作階段不再一致。",
		stoppedBehind: "備份中有此工作階段已不再包含的變更。",
		stoppedRefused: "備份目標拒絕了一次上傳。",
		invalidTarget: "在您變更備份目標之前，它都無法使用。",
		catchUpFailed: "此工作階段已有 7 天無法備份。開啟它即可再試一次。",
		restoreCancelled: "已取消還原。未做任何變更。",
		restoreFailed: "還原失敗。未做任何變更。請再試一次。",
		restoreStaged: "還原已完成。Pi 正在重新啟動…",
		restoreReloaded: "備份外掛程式已重新載入，因此還原已中止。未做任何變更。請再試一次。",
		restoreStuck: "還原中途失敗，且無法復原。Pi 在重新啟動前不接受任何變更，重新啟動後可能會以還原後的 Pi 啟動。",
		restorePulling: (done: number, total: number) =>
			total === 0
				? "正在還原您的 Pi…"
				: `正在還原您的 Pi… 已完成 ${formatNumber(done)} / ${formatNumber(total)} 個工作階段`,
		restoreElsewhere: "還原期間在其他地方所做的變更不會保留。",
		restoreCancel: "取消",
		notSupervised:
			"Pi 在前景執行（pi-roam server），因此還原後沒有任何程式會重新啟動它。請使用 pi-roam start 啟動它，然後再還原。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
