// Japanese catalog for pi.sign-in.

import { formatTime, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/sign-in";

/** When a device link stops working: its hour and minute. */
const UNTIL: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };

export const catalog = {
	namespace: "pi.sign-in",
	locale: "ja",
	messages: {
		owner: "オーナーリンク",
		invite: "招待リンク",
		link: "サインインリンク",
		signingIn: "サインイン中…",
		linkUsed: "このリンクは使用済みか、有効期限が切れています。",
		stillSignedIn: (name: string) => `すでに${name}としてサインインしています。`,
		nextTime: (address: string) =>
			`次回からは${address}でPiを開いてください。このブラウザーはサインインしたままです。`,
		continueToPi: "Piに進む",
		yourName: "名前",
		yourNameHint: "ここにいる他のユーザーに表示される名前です。",
		join: "参加",
		refusedInvalid: "このリンクは使用済みか、有効な招待リンクではありません。",
		refusedExpired: "このリンクは有効期限が切れています。送ってくれた人に新しいリンクを依頼してください。",
		refusedGone: "このリンクの参加先の場所はもうありません。",
		refusedInviter:
			"このリンクを作成したユーザーは、ここに招待する権限がなくなりました。そこにいる誰かに新しいリンクを依頼してください。",
		refusedGroupGone:
			"このリンクで追加されるはずのグループはもうありません。送ってくれた人に新しいリンクを依頼してください。",
		linkFailed: "問題が発生しました。ページを再読み込みして、もう一度お試しください。",
		ownerNotSignedOut: "オーナーはここではサインアウトできません。",
		noAccess: (owner: string) => `このPiへのアクセス権がありません。${owner}に共有を依頼してください。`,
		relayedSignInFailed: "このPiにサインインできませんでした。再読み込みして、もう一度お試しください。",
		signInAnotherDevice: "別のデバイスでサインイン",
		signInAnotherBrowser: "このデバイスの別のブラウザーでサインイン",
		deviceLinkHint:
			"1回限りのリンクで、別のブラウザーやデバイスを1つ、自分としてサインインさせます。そこでリンクを開くか、QRコードをスキャンしてください。",
		deviceLinkHere:
			"1回限りのリンクで、別のブラウザーを1つ、自分としてサインインさせます。このPiには他のデバイスからアクセスできるホスト名がないため、このデバイス上のブラウザーに限られます。",
		newDeviceLink: "新しいリンクを作成",
		deviceLinkOpen: (until: number) =>
			`${formatTime(until, UNTIL)}までに、もう一方のデバイスでこのリンクを開いてください。リンクは1回だけ使え、新しいリンクを作成すると置き換えられます。`,
		deviceLinkLabel: "サインインリンク",
		deviceLinkQr: "サインインリンクのQRコード",
		deviceLinkOpenHere: (until: number) =>
			`${formatTime(until, UNTIL)}までに、このデバイスの別のブラウザーでこのリンクを開いてください。リンクは1回だけ使え、新しいリンクを作成すると置き換えられます。`,
		deviceLinkExpired: "リンクの有効期限が切れました。新しいリンクを作成してください。",
		copy: "コピー",
		linkNoAddress:
			"サインインリンクにはこのPi自身のアドレスが必要ですが、このページはリレー経由で表示されています。Piに公開アドレスを設定するか、Piが動作している場所でリンクを作成してください。",
		linkNotHere: "ここではサインインリンクを作成できません。ブラウザーでPiを開き、そこで作成してください。",
		homeScreen: "ホーム画面",
		homeTitle: "Piをホーム画面に追加",
		homeText:
			"Piに専用のアイコンができ、ブラウザーの枠なしで開きます。初めて開いたときに、自動的に自分としてサインインします。",
		homeShow: "手順を見る",
		homeShare:
			"「共有」（「•••」の中、iOS 27ではアドレスバーの「≡」の中）をタップし、「表示を増やす」があればタップします。",
		homeAdd: "「ホーム画面に追加」をタップします。下にスクロールが必要な場合があります。",
		homeConfirm: "「Webアプリとして開く」をオンのままにして、「追加」をタップします。",
		homeOpenSoon: "その後、自動でサインインできるよう、1日以内に新しいアイコンからPiを開いてください。",
		homeOpenOnceMore: "その後、新しいアイコンからPiを開いてください。もう一度サインインが必要です。",
		homeOldIcon: "以前のPiのアイコンでサインインを求められる場合、そのアイコンは削除してかまいません。",
		homeSignInFirst: "先にこのブラウザーでPiにサインインしてください",
		homeSignInFirstText:
			"Piにサインインしている場所で「自分の設定」の「別のデバイスでサインイン」を開き、そのリンクをここで開いてください。その後、Piをホーム画面に追加します。",
		homeSignInFirstOwner: "Piが動作しているコンピューターでは、pi-roam loginコマンドでもこのリンクを作成できます。",
		homeElsewhere: "このページはiPhoneかiPadで開いてください",
		homeElsewhereText: "そこでPiをホーム画面に追加します。",
		homeFailed: "Piが応答しませんでした",
		tryAgain: "再試行",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
