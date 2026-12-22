// Japanese catalog for pi.backup.

import { formatNumber, formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/backup";

/** How a time shows (a state's start, a backup's last one): one options object, so one formatter per language. */
const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** How the time of day shows, 今日 and 昨日. */
const CLOCK: Intl.DateTimeFormatOptions = { timeStyle: "short" };

export const catalog = {
	namespace: "pi.backup",
	locale: "ja",
	messages: {
		kindTitle: "バックアップ",
		tickManage: "管理",
		enabled: "このPiをバックアップ",
		enabledSoon: "近日対応：バックアップはまだオンにできません。",
		where: "バックアップ先",
		saveRecoveryKey: "回復キーを安全な場所に保管してください。ログイン情報を復元するときに必要です。",
		newPlace:
			"別のフォルダーやマシンを選ぶと新しいバックアップが始まり、すべてのセッションが丸ごとアップロードされます。",
		chooseTarget: "選択",
		otherTarget: (type: string) => `${type}タイプのバックアップ先`,
		clear: "クリア",
		notYet: "まだバックアップされていません",
		sessions: "セッション",
		sessionsSynced: "バックアップ済み",
		sessionsRetrying: "再試行中",
		sessionsPaused: "一時停止中",
		sessionsStopped: "停止",
		stateCount: (count: number) => formatNumber(count),
		sessionSynced: "バックアップ済み",
		sessionStoppedWhy: (error: string) => `停止：${error}`,
		piSynced: "バックアップ済み",
		piStoppedWhy: (error: string) => `停止：${error}`,
		uploading: "アップロード中",
		retryingWhy: (error: string) => `再試行中：${error}`,
		pausedOff: "一時停止中：バックアップがオフです",
		pausedNoTarget: "バックアップ先を選ぶまで一時停止中",
		since: (at: number) => `${formatTime(at, WHEN)}から`,
		more: "セッションをさらに表示",
		aSession: "セッション",
		noSession: "このセッションはもう存在しません。",
		targetSuperseded: "より新しいバックアップ先の選択が保存されました。",
		policyWaitsForTarget: "バックアップ先が有効になるまで、バックアップはオフのままです。",
		policyNameOrganization:
			"Radiusのバックアップ先に組織を追加してください。ファイルでは、どのアカウントにバックアップするかを指定する必要があります。",
		policyTargetFailed: "バックアップ先を開けませんでした。",
		policyMachineByKey: 'フォルダーのマシンをキーで指定してください：{ "thing": "<kind>:<key>" }。',
		folder: "フォルダー",
		radius: "自分のRadiusアカウント",
		useRadius: "自分のRadiusアカウントにバックアップ",
		radiusSetup: "ここにバックアップするには、「グローバル → Radius接続」でサインインしてください。",
		radiusOwner: "ここにバックアップするには、オーナーが「グローバル → Radius接続」でサインインする必要があります。",
		restoreWhy: "バックアップからPiを復元",
		restoreFolder: "フォルダー",
		restoreOnMachine:
			"このPiのいずれかのマシンにあるバックアップフォルダーを選択してください。そのマシンが一覧にない場合は、先に追加してください。",
		restoreOnlyThisDevice:
			"接続されているのはこのデバイスだけです。バックアップが別のコンピューターにある場合は、先に「マシンを追加」で追加してください。",
		restoreMachineReady: "準備完了",
		restoreMachineUnavailable: "利用不可",
		restoreAddMachine: "マシンを追加",
		restoreWhose: "どのPiを復元しますか？",
		restoreNone: "選択したフォルダーまたはアカウントにはPiのバックアップがありません。",
		restoreDetails: (at: number | null, days: number, sessions: number) =>
			`${
				at === null
					? "最終バックアップ日時は不明"
					: days <= 0
						? `最終バックアップ：今日 ${formatTime(at, CLOCK)}`
						: days === 1
							? `最終バックアップ：昨日 ${formatTime(at, CLOCK)}`
							: `最終バックアップ：${formatTime(at, WHEN)}`
			} · セッション${formatNumber(sessions)}件`,
		restoreUnnamed: "Pi",
		restoreKey: "回復キー",
		restoreKeyNote:
			"任意。元のPiの回復キーを入力すると、ログイン情報が引き継がれます。入力しない場合は、各サービスにもう一度サインインします。",
		restoreKeyShow: "表示",
		restoreKeyHide: "非表示",
		restoreKeyWrong:
			"この回復キーではこのバックアップのログイン情報を開けません。キーを確認するか、空欄のままにしてログイン情報なしで復元してください。何も変更されていません。",
		restoreBack: "戻る",
		restoreDone: "Piを復元しています… 準備ができるとこのページが再読み込みされます。",
		radiusSignedOut: "このPiはRadiusにサインインしていません。「グローバル → Radius接続」でサインインしてください。",
		radiusOtherOrganization:
			"このPiは、バックアップがあるRadius組織とは別の組織にサインインしています。「グローバル → Radius接続」でその組織にサインインしてください。",
		noTargetType: (type: string) => `このPiには${type}タイプのバックアップ先がありません。`,
		badTargetSettings: (reason: string) => `この設定はバックアップ先に合いません：${reason}`,
		machineUnavailable: "このフォルダーがあるマシンに接続できません。マシンがオンラインか確認してください。",
		folderMissing: (path: string) =>
			`フォルダー${path}が見つかりません。ドライブやネットワーク共有が接続されているか確認してください。`,
		notAFolder: (path: string) => `${path}はフォルダーではありません。`,
		noAccess: (path: string) => `Piには${path}への書き込み権限がありません。別のフォルダーを選択してください。`,
		notAbsolute: (path: string) =>
			`${path}は完全なパスではありません。/で始まるパス（WindowsではC:\\などのドライブから）を入力してください。`,
		insidePiData: "Pi自身のデータフォルダーの外にあるフォルダーを選択してください。",
		noTarget: "先にバックアップ先を選択してください。",
		notNewPi: "このPiにはすでにセッションがあります。バックアップは新しいPiにのみ復元できます。",
		noBackupThere: (device: string) => `ここには${device}のバックアップがありません。`,
		restoring: "すでに復元が進行中です。",
		uploadFailed: "アップロードに失敗しました。",
		stoppedDiverged: "別のPiがこのセッションを先に変更したため、バックアップがこのセッションと一致しなくなりました。",
		stoppedBehind: "バックアップには、このセッションにはもうない変更が含まれています。",
		stoppedRefused: "バックアップ先がアップロードを拒否しました。",
		invalidTarget: "このバックアップ先は、変更するまで使えません。",
		catchUpFailed: "このセッションは7日間バックアップできませんでした。再試行するにはセッションを開いてください。",
		restoreCancelled: "復元はキャンセルされました。何も変更されていません。",
		restoreFailed: "復元に失敗しました。何も変更されていません。もう一度お試しください。",
		restoreStaged: "復元が完了しました。Piを再起動しています…",
		restoreReloaded:
			"バックアッププラグインが再読み込みされたため、復元が停止しました。何も変更されていません。もう一度お試しください。",
		restoreStuck:
			"復元が途中で失敗し、元に戻せませんでした。Piは再起動するまで変更を受け付けず、再起動後は復元されたPiとして起動する可能性があります。",
		restorePulling: (done: number, total: number) =>
			total === 0
				? "Piを復元しています…"
				: `Piを復元しています… セッション${formatNumber(total)}件中${formatNumber(done)}件`,
		restoreElsewhere: "復元中にほかの場所で行われた変更は保持されません。",
		restoreCancel: "キャンセル",
		notSupervised:
			"Piはフォアグラウンド（pi-roam server）で動作しているため、復元後に再起動する仕組みがありません。pi-roam startで起動してから復元してください。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
