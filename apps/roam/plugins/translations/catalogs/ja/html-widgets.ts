// Japanese catalog for pi.html-widgets.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/html-widgets";

export const catalog = {
	namespace: "pi.html-widgets",
	locale: "ja",
	messages: {
		kindTitle: "ウィジェット",
		view: "ウィジェット",
		tickRead: "読み取り",
		tickWrite: "書き込み",
		tickSource: "ソースの読み取り",
		frameTitle: "ウィジェット",
		version: (version: number) => `バージョン${version}`,
		newest: "最新",
		goToNewest: "最新に移動",
		errors: (count: number) => `${formatNumber(count)}件のエラー`,
		makeHtml: "HTML",
		makeMissing: "ウィジェットのHTMLを貼り付けてください。",
		noVersion: "このバージョンのウィジェットは存在しません。",
		noSignIn: "このウィジェットを開くにはサインインしてください。",
		editNotFound: "置換するテキストがウィジェット内にありません。",
		editNotUnique: "置換するテキストがウィジェット内に複数あります。",
		editEmpty: "この変更を適用するとウィジェットが空になります。",
		tooLarge: "ウィジェットが2 MiBを超えてしまいます。HTMLを短くしてから、もう一度お試しください。",
		stateRefused: "ウィジェットが無効な状態の変更を試みたため、何も保存されませんでした。",
		stateTooLarge: "ウィジェットの状態が1 MiBを超えるため、何も保存されませんでした。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
