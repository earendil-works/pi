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
			"別のフォルダーやマシンは新しいバックアップになります。すべてのセッションがそこへ丸ごとアップロードされます。",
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
		pausedNoTarget: "一時停止中：バックアップ先が選ばれていません",
		since: (at: number) => `${formatTime(at, WHEN)}から`,
		more: "セッションをさらに表示",
		aSession: "セッション",
		noSession: "このセッションはもう存在しません。",
		targetSuperseded: "より新しいバックアップ先の選択が保存されました。",
		policyWaitsForTarget: "有効なバックアップ先を待っています。",
		policyNameOrganization:
			"組織を指定してください。ファイルで指定するRadiusのバックアップ先には、どのアカウントのものかを記載する必要があります。",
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
			"バックアップフォルダーは、このPiのいずれかのマシン上にあります。スキップしたマシン上にある場合は、先にそのマシンを追加してください。",
		restoreOnlyThisDevice:
			"接続されているのはこのデバイスだけです。バックアップが別のコンピューターにある場合は、先に「マシンを追加」で追加してください。",
		restoreMachineReady: "準備完了",
		restoreMachineUnavailable: "利用不可",
		restoreAddMachine: "マシンを追加",
		restoreWhose: "どのPiのバックアップですか？",
		restoreNone: "そこにはPiのバックアップがありません。",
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
			"任意：元のPiの回復キーがあれば、ログイン情報が引き継がれます。ない場合は、それぞれにもう一度サインインする必要があります。",
		restoreKeyShow: "表示",
		restoreKeyHide: "非表示",
		restoreKeyWrong:
			"このキーではこのバックアップのログイン情報を開けません。何も変更されていません。このPiは新しいままです。",
		restoreBack: "戻る",
		restoreDone: "Piを復元しています… 準備ができるとこのページが再読み込みされます。",
		radiusSignedOut: "このPiは現在Radiusにサインインしていません。",
		radiusOtherOrganization: "このPiは、バックアップがあるRadius組織とは別の組織にサインインしています。",
		noTargetType: (type: string) => `ここには${type}タイプのバックアップ先がありません。`,
		badTargetSettings: (reason: string) => `この設定はバックアップ先に合いません：${reason}`,
		machineUnavailable: "このフォルダーのマシンに現在接続できません。",
		folderMissing: (path: string) =>
			`フォルダー${path}が現在見つかりません（ドライブや共有フォルダーが接続されていない可能性があります）。`,
		notAFolder: (path: string) => `${path}はフォルダーではありません。`,
		noAccess: (path: string) => `Piには${path}への書き込み権限がありません。`,
		notAbsolute: (path: string) =>
			`${path}は完全なパスではありません。マシンのファイルシステムの最上位から指定してください。`,
		insidePiData: "Pi自身のデータフォルダーの中にはバックアップできません。",
		noTarget: "先にバックアップ先を選択してください。",
		notNewPi: "このPiは新しくありません。復元すると中にあるものが置き換えられます。",
		noBackupThere: (device: string) => `ここには${device}のバックアップがありません。`,
		restoring: "すでに復元が進行中です。",
		uploadFailed: "アップロードに失敗しました。",
		stoppedDiverged:
			"別のPiがこのセッションを先に続行しました。バックアップの履歴はこのセッションのものではありません。",
		stoppedBehind: "このセッションは、バックアップにすでにある変更を失いました。",
		stoppedRefused: "バックアップ先がアップロードを拒否しました。",
		invalidTarget: "このバックアップ先は、変更するまで使えません。",
		catchUpFailed: "このセッションは7日間バックアップできませんでした。開くと再試行します。",
		restoreCancelled: "復元はキャンセルされました。何も変更されていません。このPiは新しいままです。",
		restoreFailed: "復元に失敗しました。何も変更されていません。このPiは新しいままです。",
		restoreStaged: "復元が完了しました。Piは復元された状態で再起動します。",
		restoreReloaded:
			"バックアッププラグインが再読み込みされたため、復元が停止しました。何も変更されていません。このPiは新しいままです。",
		restoreStuck:
			"復元したPiに印を付けた後で復元に失敗し、その印を削除できませんでした。Piは現在変更を受け付けず、次回の起動で復元されたPiになる可能性があります。",
		restorePulling: (done: number, total: number) =>
			total === 0
				? "Piを復元しています…"
				: `Piを復元しています… セッション${formatNumber(total)}件中${formatNumber(done)}件`,
		restoreElsewhere: "復元中にほかの場所で行われた変更は保持されません。",
		restoreCancel: "キャンセル",
		notSupervised:
			"このPiはフォアグラウンド（pi-roam server）で動作しているため、復元後に再起動する仕組みがありません。pi-roam startで起動してから復元してください。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
