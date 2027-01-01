// Japanese catalog for pi.things.

import type { MessagesOf, thingsMessages as messages, Translation } from "@earendil-works/pi-roam/v1";

export const catalog = {
	namespace: "pi.things",
	locale: "ja",
	messages: {
		notGiven: "ここではこれにアクセスする権限がありません。",
		notAvailable: "利用できません",
		noView: "これを表示するビューはまだありません。",
		selectionUnknown: "このリストは利用できません。",
		targetNamesTooMany: "一度に要求された名前が多すぎます。",
		catchingUp: "これは更新されたばかりです。しばらくしてからもう一度お試しください。",
		restoreInProgress: "復元中です。完了するまでPiは変更を受け付けません。",
		restoreUnderway: "すでに復元が進行中です。",
		restartToContinue: "Piの実行中に更新が行われました。このセッションを使うには、Piを再起動してください。",
		unknownError: "問題が発生しました。",
		versionNeeded: (title: string, version: string, owner: boolean) =>
			`ここには${title}の別のバージョンが必要です${version === "" ? "" : `（インストール済み：${version}）`}。${title}、またはこれを表示しているプラグインを${owner ? "更新してください" : "更新するよう、オーナーに依頼してください"}。`,
		versionNeededWithin: (title: string, owner: boolean) =>
			`${title}が使うプラグインの別のバージョンが必要です。${owner ? "プラグインを更新してください。" : "プラグインを更新するよう、オーナーに依頼してください。"}`,
		pluginMissing: (title: string, owner: boolean) =>
			`ここには${title}が必要ですが、インストールされていません。${owner ? "使うにはインストールしてください。" : "インストールするよう、オーナーに依頼してください。"}`,
		pluginOff: (title: string, owner: boolean) =>
			`ここには${title}が必要ですが、オフになっています。${owner ? "使うにはオンにしてください。" : "オンにするよう、オーナーに依頼してください。"}`,
		notReachable: "ここからはアクセスできません。",
		tickPresent: "参加",
		tickRequest: "リクエスト",
		tickMake: "作成",
		tickMove: "移動",
		tickHide: "無効化",
		tickRename: "名前の変更",
		tickShare: "共有",
		tickSetHome: "全員のホームを設定",
		tickChange: "グループを管理",
		requestPlaceUnavailable: "ワークスペースは利用できません。",
		requestAskerUnavailable: "リクエストしたユーザーは利用できなくなりました。",
		requestSessionUnavailable: "リクエストしたセッションは利用できなくなりました。",
		requestTypeUnavailable: "このリクエストの種類は利用できません。",
		requestLifetime: "リクエストをそれほど長く開いたままにすることはできません。",
		requestRecipients: "このリクエストに回答する権限のない宛先が含まれています。",
		requestNobody: "このリクエストには誰も回答できません。",
		requestQuorum: "このリクエストには宛先の数より多くの回答が必要です。",
		requestSettled: "このリクエストはすでに解決済みです。",
		requestExpired: "このリクエストは期限切れです。",
		requestNotReadable: "このリクエストは利用できなくなりました。",
		requestInputInvalid: "リクエストの入力が無効です。",
		requestAnswerInvalid: "回答が無効です。",
		requestChooseAnswer: "選択肢から1つ選んでください。",
		notOffered: "このユーザーはここに追加できません。先に共有している場所でロールを付与するか、招待してください。",
		groupNotOffered: "この同期されたグループには新しいアクセス権を付与できません。別の付与先を選んでください。",
		markBelow: "ここにはすでにより新しい値が保存されています。",
		groupNotManaged: "このグループのメンバーはここではなく、グループの管理元で変更されます。",
		ownersOnly: "この操作はオーナーのみ行えます。",
		ownerNotRemoved: "オーナーはここでは削除できません。",
		personPluginManaged: "このユーザーはプラグインによって管理されています。",
		personLocallyManaged: "このユーザーはPiで管理されています。",
		machineOwnerStays:
			"このPi自体のオーナーはオーナーのままです。オーナーリンクはこのユーザーとしてサインインします。",
		fromAboveOnly: "ここで無効化または有効化できるのは、継承されたアイテムのみです。",
		staysPrivate: "ここのエージェントがこの場所の外でロールを持っている間は、非公開のままです。",
		ownerRow: "グローバルでのオーナーのロールはオーナーであることに伴うものです。ここでは変更できません。",
		roleUnknown: "このロールはここでは選択できません。",
		noRoleThere: "ここでのロールがありません。先にロールを付与してください。",
		linkNotShown:
			"このリンクで加わったユーザーは今は表示できません（まだサインイン中の人がいるか、対象のアイテムがありません）。ユーザーを削除せずに取り消してください。",
		leafHoldsNoWorkspaces: "ここにはワークスペースを含められません。",
		appliesOnlyBelow:
			"これは下位に作成されるワークスペースにのみ適用されますが、この場所には下位のワークスペースがありません。",
		mayNotMake: "ここでこれを作成する権限がありません。",
		makePeopleOnly: "これを作成できるのはユーザーのみです。ユーザーに依頼してください。",
		makeAgentsNoUse: "エージェントはこの種類を使用できないため、作成もしません。",
		needsViewer: "ここで閲覧者のロールが必要です。",
		needsParticipant: "ここで参加者のロールが必要です。",
		needsEditor: "ここで編集者のロールが必要です。",
		needsAdmin: "ここで管理者のロールが必要です。",
		makePrivateNeedsAdmin: "エージェントがこれを非公開にできるのは、自身が管理者である場所のみです。",
		elevationEnded: "終了日時には未来の日時を選んでください。",
		oneHere: "この場所にはすでに1つあります。それを編集してください。",
		notWorkspaceBelow: "これはこのワークスペースの下位のワークスペースではありません。",
		stillMaking: "まだ準備中です。しばらくしてからもう一度お試しください。",
		restoreFromNearest: "アーカイブされていない最も近い上位のワークスペースから復元してください。",
		mayNotMove:
			"これを移動するには、ここと現在の場所の両方で移動の権限があり、さらにこれの管理者である必要があります。",
		mayNotMoveWorkspace:
			"これを移動するには、現在の場所と移動先の両方で移動の権限があり、さらにこれの管理者である必要があります。",
		notMovedHere: "この種類のワークスペースはここに移動できません。",
		moveIntoItself: "ワークスペースをそれ自体やその下位のワークスペースに移動することはできません。",
		makeRefused: "作成できませんでした。途中で別の変更がありました。もう一度お試しください。",
		keptArchived: "これはアーカイブされています。再び使用するには復元してください。",
		fixedStays: "これはワークスペースに属しているため、外したり移動したりはできません。",
		keptStaysPi: (file: string) =>
			`このPiの${file}で設定されています。変更または削除するには、このファイルを編集してください。`,
		keptStaysAdmin: (file: string) => `このマシンの管理者が${file}で設定しています。`,
		keptStaysOrganization: (file: string) => `組織が${file}で設定しています。`,
		staleConfig: "途中で設定ファイルが変更されました。新しい状態が適用されます。",
		keptOtherwise: "このIDはすでに別のアイテムが使用しているため、このファイルでは管理されません。",
		keptChanged: "これはもうこのファイルで管理されていません。",
		requirementLost: "作成できませんでした。必要なものが利用できなくなりました。もう一度お試しください。",
		aThing: "アイテム",
		workspaces: "ワークスペース",
		root: "グローバル",
		anAgent: "エージェント",
		groupOutsideSubtree:
			"このグループは別のワークスペースに属しているため、そのワークスペースとその下位でのみ使用できます。",
		notHere: "これはここにはありません。",
		close: "閉じる",
		policyNoMake: (by: string) =>
			by === "organization"
				? "組織のポリシーにより、これは作成できません。"
				: "デバイスポリシーにより、これは作成できません。",
		policyNotListed: (by: string) =>
			by === "organization"
				? "組織のポリシーでは、そのファイルに記載されたものだけが許可されます。"
				: "デバイスポリシーでは、そのファイルに記載されたものだけが許可されます。",
		policyNotAllowed: (by: string) =>
			by === "organization" ? "組織のポリシーで許可されていません" : "デバイスポリシーで許可されていません",
		policyBeingChecked: "確認中",
		policyInvalid: (by: string) =>
			by === "organization"
				? "これに対する組織のポリシーを適用できないため、利用できません。"
				: "これに対するデバイスポリシーを適用できないため、利用できません。",
		policyGone: "これはもう存在しません。",
		policyUnregistered: "プラグインが読み込まれていないため、利用できません。",
		policyLocked: (by: string) =>
			by === "pi" ? "pi.jsonで設定" : by === "organization" ? "組織のポリシーで設定" : "デバイスポリシーで設定",
		policyUnavailable: "ポリシーはまだ適用されていません。しばらくしてからもう一度お試しください。",
		policyNotAppliedHere: "ここでは未適用",
		policyBeingApplied: "適用中",
		policyNotApplied: (by: string) =>
			by === "pi"
				? "pi.jsonを適用できません"
				: by === "organization"
					? "組織のポリシーを適用できません"
					: "デバイスポリシーを適用できません",
		policyLayerUnreadable: (by: string) =>
			by === "organization"
				? "組織のポリシーを読み取れないため、その制限対象は利用できません。"
				: "デバイスポリシーを読み取れないため、その制限対象は利用できません。",
		policyBadMatcher: "ホストを含むWebアドレスではないため、この種類は利用できません。",
		policyWorkspaceKind: "ワークスペースの種類は制限できません。",
		policyNotRestrictable: "この種類は制限できません。",
		policyValueNotSeeded: "値とロックを使用できるのは、Piがアイテムを1つだけ保持する種類のみです。",
		policyNoSuchField: "この種類にはそのフィールドはありません。",
		policyFieldInvalid: "このフィールドの値として無効です。",
		policyNoLock: "この種類は値を受け付けますが、ロックは受け付けません。",
		policyNotAThing: "アイテムの名前ではありません。「<kind>:<key>」または「<kind>」と記述してください。",
		policyFieldOverridden: (by: string): string =>
			by === "admin"
				? "代わりにデバイスポリシーで設定されています。"
				: by === "organization"
					? "代わりに組織のポリシーで設定されています。"
					: "代わりにpi.jsonで設定されています。",
		policyPushUnanswered: "反映が完了しませんでした。",
		policyPushFailed: "反映に失敗しました。再試行されます。",
		policyLockWaiting: (seed: string): string => `${seed}を待機中`,
		policyLockFieldFailed: (field: string): string => `${field}を適用できません`,
		policyLockNotHeld: "ストアにロックされた値が保持されていません。",
		policyLockFailed: "適用できませんでした。",
		policyNeedsRuns: (field: string): string =>
			`この種類は作成を禁止することしかできません。${field === "deny" ? "拒否" : "許可"}する対象がないため、利用できません。`,
		policyKept: (by: string) =>
			by === "pi"
				? "pi.jsonで管理されています。"
				: by === "organization"
					? "組織のポリシーで管理されています。"
					: "デバイスポリシーで管理されています。",
		policyKeptInside: (by: string) =>
			by === "pi"
				? "中にpi.jsonで管理されているものがあります。先にそれを外へ移動してください。"
				: by === "organization"
					? "中に組織のポリシーで管理されているものがあります。先にそれを外へ移動してください。"
					: "中にデバイスポリシーで管理されているものがあります。先にそれを外へ移動してください。",
		renameFailed: (why: string) => `名前を変更できませんでした：${why}`,
		textTooLong: "テキストが長さの上限を超えます。",
		textUnconfirmed: "このページが長時間接続されていなかった間の編集は確認できなかったため、保存されませんでした。",
		textSplitsCharacter: "置換によって文字が分割されてしまいます。",
		textMoved: "途中でテキストが再構成されました。もう一度お試しください。",
		textAgent: "エージェント",
		textNotFound: "置換対象のテキストが本文中に見つかりません。",
		textNotUnique: "置換対象のテキストが本文中に複数あります。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
