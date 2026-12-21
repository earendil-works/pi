// Japanese catalog for pi.radius.

import { formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/radius";

const MOMENT: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

export const catalog = {
	namespace: "pi.radius",
	locale: "ja",
	messages: {
		plugin: "Radius",
		connectionTitle: "接続",
		radiusMachine: "Radiusマシン",
		tickManage: "管理",
		tickEdit: "編集",
		signedOutHint:
			"Radiusのモデル、ツール、マシン、リモートアクセスを使うには、このPiをRadiusにサインインしてください。利用料金はRadiusから組織に請求されます。",
		signIn: "Radiusにサインイン",
		signingIn: "Radiusにサインインしています…",
		signedInAs: "サインイン中のアカウント",
		lastSignedInAs: "前回サインインしたアカウント",
		sessionEnded: "Radiusのサインインが終了しました。もう一度サインインしてください。",
		otherAccount: "Radiusのアカウントが変わりました。もう一度サインインしてください。",
		apiKey: "ブラウザーまたはコードでサインインしてください。ここではAPIキーは使えません。",
		signInEnded: "このサインインはすでに使用済みか、期限が切れています。もう一度サインインしてください。",
		otherGateway: "このPiのRadiusが変わりました。もう一度サインインしてください。",
		signOut: "Radiusからサインアウト",
		signOutTitle: "このPiをRadiusからサインアウトしますか？",
		signOutHint:
			"もう一度サインインするまで、Radiusのモデル、ツール、マシン、リモートアクセスは使えなくなります。独自にサインインしているモデルプロバイダーは引き続き使えます。",
		signOutConfirm: "サインアウト",
		turnOnRemote: "リモートアクセスをオンにする",
		remoteDeviceOpen: "もう一方のデバイスでRadius上のこのPiを開き、そこでRadiusにサインインしてください。",
		remoteAddressLabel: "Radius上のこのPi",
		remoteAddressQr: "Radius上のこのPiのQRコード",
		profileLabel: "Radius",
		profileLinked: "連携済み",
		profileAccount: "アカウント設定",
		openSettings: "「グローバル → Radius接続」を開く",
		cancel: "キャンセル",
		userIn: (user: string, organization: string) => `${user}（${organization}）`,
		details: "詳細",
		copied: "コピーしました",
		copy: "コピー",
		copyCommand: "コマンドをコピー",
		ownerOnly: "このPiをRadiusにサインインできるのは、このPiのオーナーだけです。",
		ownerOnlyMachines:
			"Radiusにマシンを追加したり、Piに表示するマシンを変更したりできるのは、このPiのオーナーだけです。",
		notSignedIn:
			"このPiはRadiusにサインインしていません。オーナーが「グローバル → Radius接続」でサインインしてください。",
		accountFailed:
			"RadiusアカウントがこのPiを受け入れませんでした。「グローバル → Radius接続」でもう一度Radiusにサインインしてください。",
		unreachable: "このマシンからRadiusに接続できません。ネットワークを確認してください。",
		radiusFailed: "Radiusは今この操作を実行できませんでした。Radiusの応答は詳細を参照してください。",
		machines: "Radius上の自分のマシン",
		syncSwitch: "自分のRadiusマシンをPiに表示",
		syncHint:
			"各マシンは自動でPiに表示され、Radiusから外れると消えます。Piで削除したマシンは、ここで再び追加するまで表示されません。",
		modelsAndTools: "モデルとツール",
		modelsSwitch: "RadiusのモデルをPiに追加",
		modelsHint: "このPiのRadiusサインインを使うモデルプロバイダーを追加します。",
		ownerOnlyModels: "Radiusのモデルをオンまたはオフにできるのは、このPiのオーナーだけです。",
		modelsTitle: "モデル",
		modelsSignedIn: "「グローバル → Radius接続」でサインイン済み",
		modelsSignedOut: "「グローバル → Radius接続」でサインインが必要",
		modelsSignIn:
			"RadiusのモデルはこのPiのサインインを使います。「グローバル → Radius接続」でサインインしてください。",
		modelsOff: "このPiではRadiusのモデルがオフになっています。",
		accountPolicyApplying:
			"このPiのRadiusアカウントのデバイスポリシーを適用しています。しばらくしてからもう一度お試しください。",
		modelsUnlisted: "現在、Radiusのモデルを一覧表示できません。",
		toolsSwitch: "RadiusのツールをPiに追加",
		toolsHint:
			"radiusという名前のMCPサーバーを追加し、エージェントがこのサインインでRadiusのツールを使えるようにします。",
		integrationHint:
			"スイッチをオフにすると、対応するプロバイダーまたはサーバーが削除されます。プロバイダーやサーバーを削除した場合も、そのスイッチはオフになります。",
		ownerOnlyTools: "RadiusのツールをPiに含めるかどうかを変更できるのは、このPiのオーナーだけです。",
		mcpSource: "このPiのRadiusアカウント",
		mcpSignedOut:
			"このPiはRadiusにサインインしていません。オーナーが「グローバル → Radius接続」でサインインしてください。",
		noMachines: "Radiusにはまだマシンがありません。",
		listing: "Radiusにマシンを問い合わせています…",
		online: "オンライン",
		offline: "オフライン",
		unknown: "不明",
		lastSeen: (at: string) => `最終確認：${formatTime(at, MOMENT)}`,
		inPi: "Piに追加済み",
		deletedByHand: "Piで削除済み",
		notInPi: "Piに未追加",
		addBack: "再び追加",
		addToPi: "Piに追加",
		addMachine: "マシンを追加",
		addHint:
			"追加したいマシンで、次のいずれかのコマンドを実行してください。マシンをRadiusに接続するRadiusエージェント（pi-env）がインストールされます。その後、マシンはここの一覧に表示され、スイッチがオンの間は自動でPiにも表示されます。",
		asking: "Radiusにコードを要求しています…",
		expires: (at: string) => `このコードは${formatTime(at, MOMENT)}まで、1回だけ使えます。`,
		shell: "macOSとLinux",
		powershell: "Windows（PowerShell、試験的）",
		newCode: "新しいコード",
		machine: "マシン",
		machineId: "Radius ID",
		copyMachineId: "Radius IDをコピー",
		removeNamed: (name: string) => `「${name}」をRadiusから削除しますか？`,
		atRadius: "Radius上の状態",
		gone: "Radiusの一覧にはもうありません",
		ready: "準備完了",
		unavailable: "利用不可",
		remove: "Radiusから削除",
		removeTitle: "このマシンをRadiusから削除しますか？",
		removeHint:
			"Radiusはこのマシンの登録を消し、そのエージェントを切断します。再び追加するまで、どのPiからも接続できません。マシンの同期がオンの場合は、Piからも削除されます。",
		removeConfirm: "削除",
		removed: "Radiusから削除しました。",
		notListed: "このマシンは現在、Radius上の自分のマシンではありません。",
		isThisDevice: "このマシンはこのデバイスです。Piでは「このデバイス」として表示されます。",
		thisDevice: "このデバイス",
		deviceSwitch: "このデバイスをRadiusに追加",
		deviceHint:
			"このデバイスにRadiusエージェント（pi-env）をインストールして、Radius上の自分のマシンとして登録し、ほかのPiから接続できるようにします。オフにするとRadiusから削除されます。",
		deviceSignedOut:
			"このデバイスをRadiusに追加するには、「グローバル → Radius接続」でこのPiをRadiusにサインインしてください。",
		deviceStopped: "停止中",
		deviceByHand: "手動でインストール済み",
		deviceManagedBy: (manager: string) => `${manager}が管理`,
		deviceManagedByCommand: "pi-roamコマンドが管理",
		deviceManage: (app: string) => `${app}でエージェントを実行`,
		deviceLoginItemOff: (app: string) =>
			`${app}のバックグラウンド項目がオフのため、このデバイスに接続できません。システム設定 › 一般 › ログイン項目と機能拡張でオンにしてください。`,
		deviceLoginItemsOpen: "ログイン項目と機能拡張を開く",
		deviceManageHint:
			"エージェントは、このPiを起動したアプリとして実行されます。システムはアプリの名前でアクセスを求め、アプリに許可した内容はエージェントにも適用されます。Radiusへの接続はそのままです。",
		deviceVersion: (version: string) => `pi-env ${version}`,
		deviceOther: (gateway: string) =>
			`このデバイスのRadiusエージェントは、別のRadiusアカウントまたは別のRadius（${gateway}）に接続されています。このPiのアカウントを使うには置き換えてください。`,
		deviceOtherNamed: (name: string, gateway: string) =>
			`このデバイスのRadiusエージェントは、「${name}」として別のRadiusアカウントまたは別のRadius（${gateway}）に接続されています。このPiのアカウントを使うには置き換えてください。`,
		deviceReplace: "このPiのアカウントで置き換える",
		deviceReplaceTitle: "このデバイスのRadiusエージェントを置き換えますか？",
		deviceReplaceHint:
			"Piは別のアカウントに接続されたエージェントを削除し（可能な場合はRadiusからも削除し）、このPiのアカウントでこのデバイスを追加します。ほかのPiがこのデバイスで使っているセッションは停止します。",
		deviceReplaceConfirm: "置き換え",
		deviceRemoveTitle: "このデバイスをRadiusから削除しますか？",
		deviceRemoveHint:
			"このデバイスのRadiusエージェントは手動でインストールされています。PiはこのデバイスをRadiusから削除し、エージェントをアンインストールします。ほかのPiがこのデバイスで使っているセッションは停止します。",
		deviceRemoveConfirm: "削除",
		deviceRevoked:
			"このデバイスはRadius側で削除されました。手動でインストールされたエージェントはそのまま残っています。デバイスを再び追加するにはこのスイッチをオンにしてください。または、エージェントをアンインストールしてください。",
		deviceRevokedBy: (manager: string) =>
			`このデバイスはRadius側で削除されました。エージェントは${manager}が管理しており、次回の実行時に削除されます。デバイスを再び追加するにはこのスイッチをオンにしてください。`,
		deviceRevokedByCommand:
			"このデバイスはRadius側で削除されました。エージェントはpi-roamコマンドが管理しており、そのPiの次回の実行時に削除されます。デバイスを再び追加するにはこのスイッチをオンにしてください。",
		deviceUninstall: "このデバイスからエージェントをアンインストール",
		deviceFailed: "このデバイスのRadiusエージェント（pi-env）を使えませんでした。原因は詳細を参照してください。",
		deviceChanged:
			"表示している間に、このデバイスのRadiusエージェントが変更されました。状態をもう一度確認してから、再度お試しください。",
		ownerOnlyDevice: "このデバイスをRadiusに追加したり、Radiusから削除したりできるのは、このPiのオーナーだけです。",
		signedInAgain: "操作の途中で、このPiがRadiusにサインインし直しました。もう一度お試しください。",
		notAgent: "このマシンに接続できるのは、このマシンで作業しているセッションのエージェントだけです。",
		staleTarget: "このマシンへの接続はもう有効ではありません。マシンをもう一度要求してください。",
		machineOffline:
			"マシンがRadiusに接続されていません。電源が切れているかスリープ中か、pi-envエージェントが動いていません。マシンを起動してから、もう一度お試しください。",
		machineRemoved: "マシンはRadiusから削除されました。もう一度登録するか、Piで削除してください。",
		connectFailed: "Radius経由でマシンに接続できませんでした。原因は詳細を参照してください。",
		remote: "リモートアクセス",
		remoteSwitch: "リモートアクセス",
		remoteHint: "Radius経由で、どのブラウザーからでもこのPiを開けます。共有相手のユーザーも接続できます。",
		statusLabel: "状態",
		remoteOff: "オフ",
		remoteConnecting: "接続中…",
		remoteOnline: "オンライン",
		remoteOffline: "オフライン、再試行中",
		remoteOpen: "Radiusで開く",
		ownerOnlyRemote: "リモートアクセスをオンまたはオフにできるのは、このPiのオーナーだけです。",
		remoteName: "名前",
		remoteNameHint: "RadiusでのこのPiの名前です。空欄にすると、このデバイスの名前が使われます。",
		remoteNameSave: "保存",
		remoteNameLimit: (limit: number) => `名前は${formatNumber(limit)}文字以内にしてください。`,
		ownerOnlyName: "Radiusでの名前を変更できるのは、このPiのオーナーだけです。",
		remoteFailed: "RadiusがこのPiを拒否しました。Radiusの応答は詳細を参照してください。",
		remoteNotEnabled:
			"Radiusはこのアカウントのリモートアクセスをまだ有効にしていません。Radiusの管理者に問い合わせてください。このPiはその間も再試行を続けます。",
		remoteTaken:
			"このPiの別のコピーがRadiusでオンラインになっています。そのコピーがオフラインになると、このPiがオンラインになります。",
		remoteRateLimited: "このPiはRadiusへの接続を試みる回数が多すぎました。1分後に再試行します。",
		remoteLost: "このPiとRadiusの接続が切れました。再試行します。",
		remoteSignIn: "Radius",
		forwardsSignedOut:
			"このPiはRadiusにサインインしていないため、ポートを転送できません。オーナーが「グローバル → Radius接続」でサインインしてください。",
		forwardsRemoteOff:
			"リモートアクセスがオフのため、このデバイスのポートを転送できません。オーナーが「グローバル → Radius接続」でオンにしてください。",
		noForward: "このポート転送はもうありません。",
		tooManyForwards: (count: number) =>
			`このデバイスにはすでに${formatNumber(count)}件のポート転送があります。先にどれかを閉じてください。`,
		ownPort: (port: number) => `ポート${port}はこのPi自身のポートです。転送されることはありません。`,
		forwardsFailed: "マシンのポート転送に接続できませんでした。原因は詳細を参照してください。",
		machineNoForwards:
			"このマシンのRadiusエージェント（pi-env）は古いため、ポートを転送できません。マシン上で更新してください。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
