// Japanese catalog for pi.secrets.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/secrets";

export const catalog = {
	namespace: "pi.secrets",
	locale: "ja",
	messages: {
		itemMissing: "保存されたシークレットはもう利用できません。",
		itemUnreadable: "保存されたシークレットはもう読み取れません。",
		keyMissing: "保存されたシークレットはもうロック解除できません。",
		accessDenied: "この保存されたシークレットへのアクセス権がありません。",
		vaultFailed: "保存されたシークレットにアクセスできませんでした。もう一度お試しください。",
		recoveryKeyWrong: "そのキーでは、このバックアップのログイン情報を開けません。",
		noRecoveryKey:
			"このPiのログイン情報は独自のキーを持つ保管庫に保存されているため、表示できる回復キーはありません。",
		recoveryKey: "回復キー",
		recoveryKeyShow: "表示",
		recoveryKeyWhy:
			"ログイン情報はこのキーで暗号化されており、このキーはバックアップには含まれません。安全な場所に保管してください。このPiを復元してログイン情報を取り戻すには、このキーが必要です。",
		recoveryKeyCopy: "コピー",
		recoveryKeyCopied: "コピーしました",
		vault: "保管庫",
		inventory: "保存されたシークレット",
		thing: "アイテム",
		kind: "種類",
		account: "アカウント",
		settings: "設定",
		openThingSettings: (name: string) => `${name}の設定を開く`,
		noSecrets: "保存されたシークレットはまだありません",
		noSecretsDetail: "プラグインがシークレットを保存すると、ここに表示されます。",
		inventoryLoading: "保存されたシークレットを読み込み中…",
		inventoryFailed: "保存されたシークレットを一覧表示できませんでした。",
		currentVault: "現在の保管庫",
		fileVault: "ファイル保管庫",
		macKeychainVault: "macOSキーチェーン",
		macKeychainPrompt: "macOSがアクセスを求めた場合は、Piが動作しているMacで応答してください。",
		macKeychainUnavailable: "このサーバーは、この保管庫のキーを保持するmacOSキーチェーンを読み取れません。",
		restoreNeedsFileVault:
			"バックアップを復元する前に、進行中の保管庫の変更を完了し、このPiをファイル保管庫に切り替えてください。",
		vaultUnavailable: "現在の保管庫は利用できません。",
		vaultLoading: "保管庫の設定を読み込み中…",
		vaultChanged: "別のウィンドウで保管庫が変更されました。現在の保管庫を確認して、もう一度お試しください。",
		vaultPluginHelp: "互換性のある保管庫プラグインを作成し、このPiを再読み込みすると、ここに表示されます。",
		vaultChangeNotice: (destination: string) =>
			`Piは${destination}に新しいキーを作成し、保存されたすべてのシークレットを再暗号化します。既存のバックアップ用に古いキーを保管しておいてください。`,
		keychainChangeNotice: (destination: string) =>
			`Piは${destination}に新しいキーを作成し、保存されたすべてのシークレットを再暗号化します。既存のバックアップ用に古いキーを、今後の復元用にキーチェーンの項目を保管しておいてください。`,
		migrateQuestion: "保管庫を移行しますか？",
		rotateQuestion: "キーをローテーションしますか？",
		migrate: "保管庫を移行",
		rotate: "キーをローテーション",
		resumeMigration: "移行を再開",
		cancelMigration: "移行をキャンセル",
		migrationPreparing: "保管庫の変更が完了していません。再開するか、キャンセルしてください。",
		migrationTransferring:
			"保管庫の変更は、新しい保管庫へ切り替えた後に中断されました。再開して、残りのシークレットを再暗号化してください。",
		migrationWorking: "キーの保存先を更新中…",
		migrationFailed: "保管庫の変更を完了できませんでした。現在の保管庫を確認して、もう一度お試しください。",
		migrationComplete: "移行が完了しました",
		keyRotated: "キーをローテーションしました",
		newVaultKey: (vault: string) => `新しい暗号化キーは${vault}に保持されています。`,
		saveNewKey: "新しい回復キーを保存",
		newKeyWarning:
			"このキーとバックアップがあれば、誰でも保存されたシークレットを復号できます。このウィンドウを閉じる前に、別の場所に保存してください。",
		revealNewKey: "キーを表示",
		oldBackupKey: "この変更より前に作成されたバックアップには、引き続き元の回復キーが必要です。",
		done: "完了",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
