// Japanese catalog for pi.html-widgets.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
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
		makeHtml: "HTML",
		makeMissing: "ウィジェットのHTMLを貼り付けてください。",
		noVersion: "このバージョンのウィジェットはありません。",
		noSignIn: "ウィジェットを開くにはサインインが必要です。",
		editNotFound: "置換するテキストがウィジェット内にありません。",
		editNotUnique: "置換するテキストがウィジェット内に複数あります。",
		editEmpty: "この変更を適用するとウィジェットが空になります。",
		tooLarge: "ウィジェットが2 MiBを超えてしまいます。",
		stateRefused: "ウィジェットによる状態の変更が無効です。",
		stateTooLarge: "ウィジェットの状態が1 MiBを超えてしまいます。",
		toolsTitle: "ウィジェットツール",
		toolsNote: "エージェントは、グラフ、フォーム、小さなツールなどのウィジェットを作成します。",
		toolsHidden: "ここでは無効：ここと下位のエージェントにはウィジェットツールが提供されません。",
		toolRead: "ウィジェットの作りの読み取り",
		toolWrite: "ウィジェットの書き直し",
		toolWriteLine: "ウィジェット全体を新しいバージョンに置き換えます。",
		toolEdit: "ウィジェットの編集",
		toolEditLine: "一部を変更した新しいバージョンです。",
		toolState: "保存データの読み取り",
		toolStateLine: "ウィジェットで入力や操作された内容です。",
		toolChangeState: "保存データの変更",
		toolErrors: "ウィジェットで起きた問題の確認",
		toolFrames: "ウィジェットを開いている人の確認",
		toolRun: "開いているウィジェットでのコードの実行",
		toolRunLine: "ウィジェットを開いている人の画面で実行されます。",
		toolMake: "ウィジェットの作成",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
