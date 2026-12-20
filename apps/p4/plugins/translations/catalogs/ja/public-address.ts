// Japanese catalog for pi.public-address.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/public-address";

export const catalog = {
	namespace: "pi.public-address",
	locale: "ja",
	messages: {
		kindTitle: "公開アドレス",
		tickRead: "読み取り",
		tickEdit: "編集",
		help: "このPiがlocalhost以外に応答するホスト名：リバースプロキシやトンネルがこのPiに転送するホスト名です。",
		hosts: "ホスト名",
		none: "まだありません。",
		add: "追加",
		current: "このページ",
		change: (host: string) => `${host}を変更`,
		remove: (host: string) => `${host}を削除`,
		removeTitle: (host: string) => `${host}を削除しますか？`,
		removeText: "削除後、このホスト名へのリクエストは拒否されます。",
		removeHere:
			"このページはこのホスト名を使っています：削除するとすぐにページが動作しなくなります。続けるには、localhostか別のホスト名でPiを開いてください。",
		removeAct: "削除",
		editTitle: "ホスト名を変更",
		editText: "変更後、古いホスト名へのリクエストは拒否されます。",
		editHere:
			"このページはこのホスト名を使っています：変更するとページが動作しなくなります。続けるには、新しいホスト名でPiを開いてください。",
		hostName: "ホスト名",
		save: "保存",
		cancel: "キャンセル",
		others: (hosts: string) => `他のプラグインが許可しているホスト名：${hosts}。`,
		onlyLocal: "他のホスト名へのリクエストは拒否されます。localhostは常に使えます。",
		notHost:
			"ホスト名ではありません：英字、数字、ドット、ハイフンを使い、ポートはコロンの後に指定します（example.com:8443）。",
		already: "すでに一覧にあります。",
		tooMany: "ホスト名は最大32個までです。",
		signInElsewhere: "別のデバイスからサインイン",
		offerHost:
			"ここにホスト名を追加すると、他のデバイスは、リバースプロキシやトンネルがこのPiに転送するそのホスト名でこのPiにアクセスできます。",
		offerOpen: "ホスト名を追加",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
