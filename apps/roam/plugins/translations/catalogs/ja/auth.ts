// Japanese catalog for pi.auth.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/auth";

export const catalog = {
	namespace: "pi.auth",
	locale: "ja",
	messages: {
		method: "サインイン方法",
		openProvider: (provider: string) => `${provider}を開いてサインイン`,
		copy: "コピー",
		copied: "コピーしました",
		scanOther: "またはスマートフォンでこのコードをスキャンしてサインイン",
		scanLabel: (provider: string) => `${provider} にサインインするためのQRコード`,
		submit: "続行",
		show: "表示",
		hide: "非表示",
		working: "サインイン中…",
		done: "サインイン済み",
		tryAgain: "もう一度試す",
		otherWay: "別の方法でサインイン",
		cancel: "キャンセル",
		noSignIn: "このプロバイダーにはここからサインインできません。",
		signIn: "サインイン",
		doesntWork: "うまくいきませんか？",
		pasteEndedOn: "最後に表示されたページのアドレスを貼り付け",
		pasteReturn: (address: string) =>
			`サインイン後、ブラウザーに読み込めないページ（${address}）が表示されます。そのページのアドレスをコピーして、ここに貼り付けてください。`,
		chooseMethod: "どの方法でサインインしますか？",
		withBrowser: "ブラウザーでサインイン",
		pasteCode: "代わりにコードを貼り付け",
		codeElsewhere: "別のデバイスでコードを使用",
		enterpriseAddress: "GitHub Enterpriseのアドレス。github.comの場合は空のままにしてください。",
		pasteProviderCode: (provider: string) =>
			`そこでサインインしてから、${provider}に表示されたコードを貼り付けてください。`,
		pasteAddress: "ブラウザーが開けないページで止まった場合は、そのアドレスをコピーしてここに貼り付けてください。",
		finishing: "サインインを完了しています…",
		waitingForYou: "サインインを待っています…",
		enablingModels: "モデルを有効にしています…",
		enablingAccess: (provider: string) => `${provider}でAPIアクセスを有効にしています…`,
		failed: "サインインに失敗しました。",
		failedTo: (provider: string) => `${provider}へのサインインに失敗しました。`,
		olderCode: "そのコードは以前のサインインの試行のものです。もう一度試してから、新しいコードを貼り付けてください。",
		olderAddress:
			"そのアドレスは以前のサインインの試行のものです。もう一度試してから、ブラウザーが最後に表示したアドレスを貼り付けてください。",
		noCode: (provider: string) =>
			`貼り付けた内容にコードが含まれていませんでした。${provider}に表示されたコードを貼り付けてください。`,
		noCodeInAddress: (provider: string) =>
			`そのアドレスには${provider}からのコードが含まれていません。サインイン後にブラウザーが最後に表示したアドレスを、すべて貼り付けてください。`,
		wholeAddress: "ブラウザーが最後に表示したアドレスを、すべて貼り付けてください。",
		otherAddress:
			"そのアドレスは別のページのものです。サインイン後にブラウザーが最後に表示したアドレスを貼り付けてください。",
		portTaken: (provider: string) =>
			`${provider}への別のサインインの試行が、このPiでまだ待機中です。それを完了するかキャンセルしてから、もう一度お試しください。`,
		notEnterprise:
			"GitHub Enterpriseのアドレスではありません。company.ghe.comのようなアドレスでもう一度試すか、空のままにしてください。",
		codeRanOut: "サインインする前にコードの有効期限が切れました。もう一度試して、新しいコードを取得してください。",
		clockDrift: (provider: string) =>
			`${provider}がサインインを確認する前にコードの有効期限が切れました。このPiの時計を確認してから、もう一度サインインしてください。`,
		declined: (provider: string) => `${provider}へのサインインが拒否されました。もう一度サインインしてください。`,
		cancelled: "サインインはキャンセルされました。",
		slowAnswer: (provider: string) => `${provider}の応答に時間がかかりすぎました。もう一度サインインしてください。`,
		noCodeSignIn: (provider: string) =>
			`${provider}では、ここからコードでサインインすることはできません。代わりにブラウザーでサインインしてください。`,
		noApiKey: (provider: string) =>
			`${provider}からPiにAPIキーが渡されませんでした。そこでアカウントの設定を完了してから、もう一度お試しください。`,
		notAccepted: (provider: string) => `${provider}でサインインできませんでした。もう一度サインインしてください。`,
		notCompleted: (provider: string) =>
			`${provider}へのサインインが完了しませんでした。もう一度サインインしてください。`,
		refused: (provider: string) => `${provider}がサインインを拒否しました。`,
		notUnderstood: (provider: string) =>
			`${provider}からの応答をPiが理解できませんでした。しばらくしてから、もう一度お試しください。`,
		unreachable: (provider: string) =>
			`Piが${provider}に接続できませんでした。このPiの接続を確認してから、もう一度お試しください。`,
		expired: "サインインに時間がかかりすぎました。",
		stopped: "サインインが中断されました。もう一度サインインしてください。",
		noAttempt:
			"そのサインインの試行は、自分のものではないか、使用済みか、有効期限が切れています。もう一度サインインしてください。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
