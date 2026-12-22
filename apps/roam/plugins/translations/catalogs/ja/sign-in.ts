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
		linkUsed: "このリンクは使用済みか、有効期限が切れています。サインインするには新しいリンクを入手してください。",
		stillSignedIn: (name: string) => `すでに${name}としてサインインしています。`,
		nextTime: (address: string) =>
			`次回からは${address}でPiを開いてください。このブラウザーはサインインしたままです。`,
		continueToPi: "Piに進む",
		yourName: "名前",
		yourNameHint: "ここにいる他のユーザーにはこの名前が表示されます。",
		join: "参加",
		refusedInvalid:
			"このリンクは使用済みか、有効な招待リンクではありません。送ってくれた人に新しいリンクを依頼してください。",
		refusedExpired: "このリンクは有効期限が切れています。送ってくれた人に新しいリンクを依頼してください。",
		refusedGone: "このリンクの参加先の場所はもうありません。",
		refusedInviter:
			"このリンクを作成したユーザーは、ここに招待する権限がなくなりました。他の人に新しいリンクを依頼してください。",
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
			"1回限りのリンクで、このデバイス上の別のブラウザーを1つ、自分としてサインインさせます。このPiには他のデバイスからアクセスできるホスト名がないため、他のデバイスではこのリンクを開けません。",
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
			"このページはリレー経由でPiに接続していますが、サインインリンクにはこのPi自身のアドレスが必要です。「グローバル → 公開アドレス」でホスト名を追加するか、Piが動作しているコンピューターでリンクを作成してください。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
