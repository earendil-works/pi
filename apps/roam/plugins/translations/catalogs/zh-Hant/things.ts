// Traditional Chinese catalog for pi.things.

import type { MessagesOf, thingsMessages as messages, Translation } from "@earendil-works/pi-roam/v1";
import { afterHan, spaced } from "./spacing.ts";

export const catalog = {
	namespace: "pi.things",
	locale: "zh-Hant",
	messages: {
		notGiven: "您在此處沒有此項目的存取權。",
		notAvailable: "無法使用",
		noView: "目前此處沒有可顯示此項目的檢視。",
		selectionUnknown: "無法使用此清單。",
		targetNamesTooMany: "一次要求的名稱太多。",
		catchingUp: "此項目剛剛更新過。請稍後再試。",
		restoreInProgress: "正在進行還原：完成前 Pi 不接受任何變更。",
		restoreUnderway: "已有還原正在進行中。",
		restartToContinue: "Pi 在執行期間已更新。請重新啟動 Pi 以使用此工作階段。",
		unknownError: "發生錯誤。",
		versionNeeded: (title: string, version: string, owner: boolean) =>
			`這裡需要 ${title} 的其他版本${version === "" ? "" : `（已安裝 ${version}）`}。請${owner ? "" : "擁有者"}更新 ${title}，或顯示此內容的外掛程式。`,
		versionNeededWithin: (title: string, owner: boolean) =>
			`${title} 需要其所用外掛程式的其他版本。${owner ? "請更新你的外掛程式。" : "請擁有者更新外掛程式。"}`,
		pluginMissing: (title: string, owner: boolean) =>
			`這裡需要 ${title}，但尚未安裝。${owner ? "請安裝後使用。" : "請擁有者安裝它。"}`,
		pluginOff: (title: string, owner: boolean) =>
			`這裡需要 ${title}，但已關閉。${owner ? "請開啟後使用。" : "請擁有者開啟它。"}`,
		notReachable: "無法從此處存取。",
		tickPresent: "進入此處",
		tickRequest: "請求",
		tickMake: "建立",
		tickMove: "移動",
		tickHide: "停用",
		tickRename: "重新命名",
		tickShare: "共用",
		tickSetHome: "為所有人設定首頁",
		tickChange: "管理群組",
		requestPlaceUnavailable: "無法使用此工作區。",
		requestSessionUnavailable: "找不到提出請求的工作階段。",
		requestAskerUnavailable: "找不到提出請求的使用者。",
		requestTypeUnavailable: "無法使用此請求類型。",
		requestLifetime: "請求無法保持開啟這麼久。",
		requestRecipients: "有一或多位接收者無權回覆此請求。",
		requestNobody: "沒有人可以回覆此請求。",
		requestQuorum: "此請求需要的回覆數多於接收者人數。",
		requestSettled: "此請求已處理完畢。",
		requestExpired: "此請求已過期。",
		requestNotReadable: "此請求已無法使用。",
		requestInputInvalid: "請求的輸入無效。",
		requestAnswerInvalid: "回覆無效。",
		requestChooseAnswer: "請從提供的回覆中選擇一個。",
		notOffered: "無法在此新增這位使用者：請先在您與對方共用的位置中給予對方角色，或邀請對方。",
		groupNotOffered: "此名冊群組無法取得新的存取權。請選擇其他接收者。",
		markBelow: "此處已儲存了較新的值。",
		groupNotManaged: "此群組的成員由其管理者變更，無法在此變更。",
		ownersOnly: "只有擁有者可以執行此操作。",
		ownerNotRemoved: "無法在此移除擁有者。",
		personPluginManaged: "這位使用者由外掛程式管理。",
		personLocallyManaged: "這位使用者由 Pi 管理。",
		machineOwnerStays: "此 Pi 本身的擁有者始終是擁有者：擁有者連結會以其身分登入。",
		fromAboveOnly: "只有繼承的項目可以在此停用或啟用。",
		staysPrivate: "只要其 Agent 在此處以外擁有角色，此處就會維持為私人。",
		ownerRow: "擁有者在全域的角色隨擁有者身分而來，無法在此變更。",
		roleUnknown: "此處不提供此角色。",
		noRoleThere: "對方在此處沒有角色：請先給予一個角色。",
		linkNotShown:
			"現在無法顯示透過此連結加入的使用者（有人仍在用它登入，或其項目已不存在）：請只撤銷連結，不移除使用者。",
		leafHoldsNoWorkspaces: "此處無法包含工作區。",
		appliesOnlyBelow: "此項目只適用於在其下層建立的工作區，而此位置沒有任何下層工作區。",
		mayNotMake: "您不能在此建立此項目。",
		makePeopleOnly: "只有使用者能建立此項目：請改由使用者建立。",
		makeAgentsNoUse: "Agent 無法使用此類型，因此不會建立它。",
		needsViewer: "此操作需要此處的檢視者角色。",
		needsParticipant: "此操作需要此處的參與者角色。",
		needsEditor: "此操作需要此處的編輯者角色。",
		needsAdmin: "此操作需要此處的管理員角色。",
		makePrivateNeedsAdmin: "Agent 只能在自己是管理員的位置將此設為私人。",
		elevationEnded: "請選擇未來的結束時間。",
		oneHere: "此位置已有一個：請編輯現有的。",
		notWorkspaceBelow: "這不是此工作區下層的工作區。",
		stillMaking: "此項目仍在設定中。請稍後再試。",
		restoreFromNearest: "請從上層最近一個未封存的工作區還原此項目。",
		mayNotMove: "若要移動此項目，您需要在此處及其目前所在位置都有「移動」權限，並且是它的管理員。",
		mayNotMoveWorkspace: "若要移動此項目，您需要在其目前所在位置及目的地都有「移動」權限，並且是它的管理員。",
		notMovedHere: "此類型的工作區無法移到這裡。",
		moveIntoItself: "工作區無法移入自身或其下層的工作區。",
		makeRefused: "無法建立此項目：在此期間有內容已變更。請再試一次。",
		keptArchived: "此項目已封存。請還原後再使用。",
		fixedStays: "此項目屬於其工作區，無法移除或移動。",
		keptStaysPi: (file: string) => `已在此 Pi 的${spaced(file)}中設定。請編輯該檔案以變更或移除。`,
		keptStaysAdmin: (file: string) => `由這台機器的系統管理員在${spaced(file)}中設定。`,
		keptStaysOrganization: (file: string) => `由您的組織在${spaced(file)}中設定。`,
		staleConfig: "其設定檔在此期間已變更：以較新的狀態為準。",
		keptOtherwise: "已有其他項目使用此 ID：不會由此檔案管理。",
		keptChanged: "此項目已不再由此檔案管理。",
		requirementLost: "無法建立此項目：其所需的某項內容您已無法使用。請再試一次。",
		aThing: "某個項目",
		workspaces: "工作區",
		root: "全域",
		anAgent: "某個 Agent",
		groupOutsideSubtree: "此群組屬於其他工作區：只能在該工作區及其下層使用。",
		notHere: "此項目不在這裡。",
		close: "關閉",
		policyNoMake: (by: string) =>
			by === "organization" ? "您組織的原則不允許建立此項目。" : "裝置原則不允許建立此項目。",
		policyNotListed: (by: string) =>
			by === "organization" ? "您組織的原則只允許其檔案中列出的項目。" : "裝置原則只允許其檔案中列出的項目。",
		policyNotAllowed: (by: string) => (by === "organization" ? "您組織的原則不允許" : "裝置原則不允許"),
		policyBeingChecked: "檢查中",
		policyInvalid: (by: string) =>
			by === "organization"
				? "無法套用您組織針對此項目的原則，因此無法使用。"
				: "無法套用針對此項目的裝置原則，因此無法使用。",
		policyGone: "此項目已不存在。",
		policyUnregistered: "其外掛程式未載入時無法使用。",
		policyLocked: (by: string) =>
			by === "pi" ? "已在 pi.json 中設定" : by === "organization" ? "由您組織的原則設定" : "由裝置原則設定",
		policyUnavailable: "原則尚未套用。請稍後再試。",
		policyNotAppliedHere: "未在此套用",
		policyBeingApplied: "套用中",
		policyNotApplied: (by: string) =>
			by === "pi" ? "無法套用 pi.json" : by === "organization" ? "無法套用您組織的原則" : "無法套用裝置原則",
		policyLayerUnreadable: (by: string) =>
			by === "organization"
				? "無法讀取您組織的原則：其限制的項目無法使用。"
				: "無法讀取裝置原則：其限制的項目無法使用。",
		policyBadMatcher: "不是含有主機的網址：無法使用此類型。",
		policyWorkspaceKind: "無法限制工作區類型。",
		policyNotRestrictable: "無法限制此類型。",
		policyValueNotSeeded: "值與鎖定只適用於 Pi 僅維護一個項目的類型。",
		policyNoSuchField: "此類型沒有此欄位。",
		policyFieldInvalid: "不是此欄位的有效值。",
		policyNoLock: "此類型接受值，不接受鎖定。",
		policyNotAThing: "不是項目的名稱：請寫成「<kind>:<key>」或「<kind>」。",
		policyFieldOverridden: (by: string): string =>
			by === "admin"
				? "已改由裝置原則設定。"
				: by === "organization"
					? "已改由您組織的原則設定。"
					: "已改在 pi.json 中設定。",
		policyPushUnanswered: "推送未完成。",
		policyPushFailed: "推送失敗。將會重試。",
		policyLockWaiting: (seed: string): string => `正在等待${afterHan(seed)}`,
		policyLockFieldFailed: (field: string): string => `無法套用 ${field}`,
		policyLockNotHeld: "儲存區未保有鎖定的值。",
		policyLockFailed: "無法套用。",
		policyNeedsRuns: (field: string): string =>
			`此類型只能禁止建立：沒有可${field === "deny" ? "拒絕" : "允許"}的內容，因此無法使用。`,
		policyKept: (by: string) =>
			by === "pi" ? "由 pi.json 管理。" : by === "organization" ? "由您組織的原則管理。" : "由裝置原則管理。",
		policyKeptInside: (by: string) =>
			by === "pi"
				? "其中有內容由 pi.json 管理：請先將其移出。"
				: by === "organization"
					? "其中有內容由您組織的原則管理：請先將其移出。"
					: "其中有內容由裝置原則管理：請先將其移出。",
		renameFailed: (why: string) => `操作失敗：${why}`,
		textTooLong: "文字會超過允許的長度。",
		textUnconfirmed: "此頁面長時間離線期間所做的編輯無法確認，因此未保留。",
		textSplitsCharacter: "取代會將一個字元拆開。",
		textMoved: "文字在此期間已重新編排：請再試一次。",
		textAgent: "Agent",
		textNotFound: "要取代的文字不在這段文字中。",
		textNotUnique: "要取代的文字在這段文字中出現不只一次。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
