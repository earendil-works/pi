// Japanese catalog for pi.public-address.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/public-address";

export const catalog = {
	namespace: "pi.public-address",
	locale: "ja",
	messages: {
		kindTitle: "公開アドレス",
		tickRead: "読み取り",
		tickEdit: "編集",
		help: "このPiがlocalhost以外で応答するホスト名です。リバースプロキシやトンネルがこのPiに転送するホスト名などを指定します。",
		hosts: "ホスト名",
		none: "まだありません。",
		add: "追加",
		current: "このページ",
		change: (host: string) => `${host}を変更`,
		remove: (host: string) => `${host}を削除`,
		removeTitle: (host: string) => `${host}を削除しますか？`,
		removeText: "削除後、このPiはこのホスト名へのリクエストを拒否します。",
		removeHere:
			"このページはこのホスト名を使っているため、削除すると動作しなくなります。作業を続けるには、localhostか別のホスト名でこのPiを開いてください。",
		removeAct: "削除",
		editTitle: "ホスト名を変更",
		editText: "変更後、このPiは古いホスト名へのリクエストを拒否します。",
		editHere:
			"このページはこのホスト名を使っているため、変更すると動作しなくなります。作業を続けるには、新しいホスト名でこのPiを開いてください。",
		hostName: "ホスト名",
		save: "保存",
		cancel: "キャンセル",
		others: (hosts: string) => `他のプラグインが許可しているホスト名：${hosts}。`,
		onlyLocal: "他のホスト名へのリクエストは拒否されます。localhostは常に使えます。",
		notHost:
			"英字、数字、ドット、ハイフンでホスト名を入力してください。ポートはコロンの後に指定できます（example.com:8443）。",
		already: "このホスト名はすでに一覧にあります。",
		tooMany: "ホスト名は最大32個まで追加できます。先に1つ削除してください。",
		signInElsewhere: "他のデバイス",
		offerHost:
			"他のデバイスからこのPiにアクセスするには、リバースプロキシやトンネルがこのPiに転送するホスト名を追加してください。",
		offerOpen: "ホスト名を追加",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
