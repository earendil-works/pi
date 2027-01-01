// Simplified Chinese catalog for pi.things.

import type { MessagesOf, thingsMessages as messages, Translation } from "@earendil-works/pi-roam/v1";
import { afterHan } from "./spacing.ts";

export const catalog = {
	namespace: "pi.things",
	locale: "zh-Hans",
	messages: {
		notGiven: "你在此处没有访问权限。",
		notAvailable: "不可用",
		noView: "此处还没有可显示它的视图。",
		selectionUnknown: "此列表不可用。",
		targetNamesTooMany: "一次请求的名称过多。",
		catchingUp: "此内容刚刚更新。请稍后重试。",
		restoreInProgress: "正在恢复：完成前 Pi 不接受任何更改。",
		restoreUnderway: "恢复已在进行中。",
		restartToContinue: "Pi 在运行期间已更新。请重启 Pi 以使用此会话。",
		unknownError: "出现错误。",
		versionNeeded: (title: string, version: string, owner: boolean) =>
			`此处需要 ${title} 的其他版本${version === "" ? "" : `（已安装 ${version}）`}。请${owner ? "" : "所有者"}更新 ${title} 或显示此内容的插件。`,
		versionNeededWithin: (title: string, owner: boolean) =>
			`${title} 需要其所用插件的其他版本。${owner ? "请更新你的插件。" : "请所有者更新插件。"}`,
		pluginMissing: (title: string, owner: boolean) =>
			`此处需要 ${title}，但它未安装。${owner ? "请安装后使用。" : "请所有者安装它。"}`,
		pluginOff: (title: string, owner: boolean) =>
			`此处需要 ${title}，但它已关闭。${owner ? "请开启后使用。" : "请所有者开启它。"}`,
		notReachable: "从此处无法访问。",
		tickPresent: "可进入",
		tickRequest: "请求",
		tickMake: "创建",
		tickMove: "移动",
		tickHide: "停用",
		tickRename: "重命名",
		tickShare: "共享",
		tickSetHome: "为所有人设置主页",
		tickChange: "管理群组",
		requestPlaceUnavailable: "该工作区不可用。",
		requestAskerUnavailable: "发出请求的用户已不可用。",
		requestSessionUnavailable: "发出请求的会话已不可用。",
		requestTypeUnavailable: "该请求类型不可用。",
		requestLifetime: "请求的有效期不能这么长。",
		requestRecipients: "一个或多个接收者无权答复此请求。",
		requestNobody: "没有人可以答复此请求。",
		requestQuorum: "此请求所需的答复数多于接收者人数。",
		requestSettled: "此请求已处理。",
		requestExpired: "此请求已过期。",
		requestNotReadable: "此请求已不可用。",
		requestInputInvalid: "请求的输入无效。",
		requestAnswerInvalid: "答复无效。",
		requestChooseAnswer: "请选择一个给出的答复。",
		notOffered: "无法在此添加此用户：请先在你们共享的位置为其授予角色，或邀请其加入。",
		groupNotOffered: "此名册群组不能用于授予新的访问权限。请选择其他接收者。",
		markBelow: "此处已保存了更新的值。",
		groupNotManaged: "此群组的成员由其管理方更改，不能在此更改。",
		ownersOnly: "只有所有者可以执行此操作。",
		ownerNotRemoved: "不能在此移除所有者。",
		personPluginManaged: "此用户由插件管理。",
		personLocallyManaged: "此用户由 Pi 管理。",
		machineOwnerStays: "此 Pi 自身的所有者始终是所有者：所有者链接以其身份登录。",
		fromAboveOnly: "此处只能停用或启用继承的条目。",
		staysPrivate: "只要其 Agent 在此位置之外拥有角色，此位置就保持私有。",
		ownerRow: "所有者在全局中的角色随所有者身份而来：不能在此更改。",
		roleUnknown: "此处不提供此角色。",
		noRoleThere: "该用户在此处没有角色：请先为其授予一个角色。",
		linkNotShown:
			"现在无法显示通过此链接加入的用户（有人仍在用它登录，或其项目已不存在）：请在不移除用户的情况下撤销它。",
		leafHoldsNoWorkspaces: "此处不包含工作区。",
		appliesOnlyBelow: "此项仅适用于在其下级创建的工作区，而此位置下没有工作区。",
		mayNotMake: "你无权在此处创建此类条目。",
		makePeopleOnly: "只有用户可以创建此条目：请让一位用户来创建。",
		makeAgentsNoUse: "Agent 无法使用此类型，因此不会创建它。",
		needsViewer: "此操作需要此处的查看者角色。",
		needsParticipant: "此操作需要此处的参与者角色。",
		needsEditor: "此操作需要此处的编辑者角色。",
		needsAdmin: "此操作需要此处的管理员角色。",
		makePrivateNeedsAdmin: "Agent 只能在其担任管理员的位置将此设为私有。",
		elevationEnded: "请选择一个未来的结束时间。",
		oneHere: "此位置已有一个：请编辑它。",
		notWorkspaceBelow: "这不是此工作区的下级工作区。",
		stillMaking: "仍在设置中。请稍后重试。",
		restoreFromNearest: "请从其上级最近的未归档工作区恢复它。",
		mayNotMove: "要移动它，你需要在此处和其当前位置拥有移动权限，并担任其管理员。",
		mayNotMoveWorkspace: "要移动它，你需要在其当前位置和目标位置拥有移动权限，并担任其管理员。",
		notMovedHere: "此类工作区不能移动到此处。",
		moveIntoItself: "工作区不能移动到自身或其下级工作区中。",
		makeRefused: "无法创建：期间有内容发生了变化。请重试。",
		keptArchived: "此条目已归档。恢复后才能再次使用。",
		fixedStays: "此条目属于其工作区：无法移除或移动。",
		keptStaysPi: (file: string) => `在此 Pi 的 ${file} 中设置。如需更改或移除，请编辑该文件。`,
		keptStaysAdmin: (file: string) => `由此机器的系统管理员在 ${file} 中设置。`,
		keptStaysOrganization: (file: string) => `由你的组织在 ${file} 中设置。`,
		staleConfig: "其配置文件在此期间已更改：以较新的状态为准。",
		keptOtherwise: "已有另一个条目使用此 ID：它不会由此文件管理。",
		keptChanged: "此条目已不再由此文件管理。",
		requirementLost: "无法创建：它所需的某项内容你已无法使用。请重试。",
		aThing: "一个条目",
		workspaces: "工作区",
		root: "全局",
		anAgent: "一个 Agent",
		groupOutsideSubtree: "此群组属于另一个工作区：只能在该工作区及其下级使用。",
		notHere: "此条目不在此处。",
		close: "关闭",
		policyNoMake: (by: string) =>
			by === "organization" ? "你的组织策略不允许创建此条目。" : "设备策略不允许创建此条目。",
		policyNotListed: (by: string) =>
			by === "organization" ? "你的组织策略只允许其文件中列出的内容。" : "设备策略只允许其文件中列出的内容。",
		policyNotAllowed: (by: string) => (by === "organization" ? "你的组织策略不允许" : "设备策略不允许"),
		policyBeingChecked: "正在检查",
		policyInvalid: (by: string) =>
			by === "organization"
				? "无法应用你的组织针对此项的策略，因此它不可用。"
				: "无法应用针对此项的设备策略，因此它不可用。",
		policyGone: "此条目已不存在。",
		policyUnregistered: "其插件未加载时不可用。",
		policyLocked: (by: string) =>
			by === "pi" ? "在 pi.json 中设置" : by === "organization" ? "由你的组织策略设置" : "由设备策略设置",
		policyUnavailable: "策略尚未应用。请稍后重试。",
		policyNotAppliedHere: "此处未应用",
		policyBeingApplied: "正在应用",
		policyNotApplied: (by: string) =>
			by === "pi" ? "无法应用 pi.json" : by === "organization" ? "无法应用你的组织策略" : "无法应用设备策略",
		policyLayerUnreadable: (by: string) =>
			by === "organization"
				? "无法读取你的组织策略：其限制的内容不可用。"
				: "无法读取设备策略：其限制的内容不可用。",
		policyBadMatcher: "不是带主机名的网址：此类型不可用。",
		policyWorkspaceKind: "工作区类型不能被限制。",
		policyNotRestrictable: "此类型不能被限制。",
		policyValueNotSeeded: "值和锁定仅适用于 Pi 只保留一个条目的类型。",
		policyNoSuchField: "此类型没有这个字段。",
		policyFieldInvalid: "不是此字段的有效值。",
		policyNoLock: "此类型接受值，不接受锁定。",
		policyNotAThing: '不是条目名称：请写成 "<kind>:<key>" 或 "<kind>"。',
		policyFieldOverridden: (by: string) =>
			by === "admin"
				? "已改由设备策略设置。"
				: by === "organization"
					? "已改由你的组织策略设置。"
					: "已改为在 pi.json 中设置。",
		policyPushUnanswered: "推送未完成。",
		policyPushFailed: "推送失败。将自动重试。",
		policyLockWaiting: (seed: string) => `正在等待${afterHan(seed)}`,
		policyLockFieldFailed: (field: string) => `无法应用 ${field}`,
		policyLockNotHeld: "存储中没有被锁定的值。",
		policyLockFailed: "无法应用。",
		policyNeedsRuns: (field: string) =>
			`此类型只能被禁止创建：没有可${field === "deny" ? "拒绝" : "允许"}的内容，因此它不可用。`,
		policyKept: (by: string) =>
			by === "pi" ? "由 pi.json 管理。" : by === "organization" ? "由你的组织策略管理。" : "由设备策略管理。",
		policyKeptInside: (by: string) =>
			by === "pi"
				? "其中有内容由 pi.json 管理：请先将其移出。"
				: by === "organization"
					? "其中有内容由你的组织策略管理：请先将其移出。"
					: "其中有内容由设备策略管理：请先将其移出。",
		renameFailed: (why: string) => `操作失败：${why}`,
		textTooLong: "文本将超出允许的长度。",
		textUnconfirmed: "此页面长时间断开期间所做的编辑无法确认，未予保留。",
		textSplitsCharacter: "替换会拆分一个字符。",
		textMoved: "文本在此期间已被重新组织：请重试。",
		textAgent: "Agent",
		textNotFound: "要替换的文本不在文本中。",
		textNotUnique: "要替换的文本在文本中出现了不止一次。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
