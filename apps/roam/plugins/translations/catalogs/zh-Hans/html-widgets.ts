// Simplified Chinese catalog for pi.html-widgets.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/html-widgets";

export const catalog = {
	namespace: "pi.html-widgets",
	locale: "zh-Hans",
	messages: {
		kindTitle: "小组件",
		view: "小组件",
		tickRead: "读取",
		tickWrite: "写入",
		tickSource: "读取源码",
		frameTitle: "小组件",
		version: (version: number) => `版本 ${version}`,
		newest: "最新",
		goToNewest: "转到最新版本",
		errors: (count: number) => `${formatNumber(count)} 个错误`,
		makeHtml: "HTML",
		makeMissing: "请粘贴小组件的 HTML。",
		noVersion: "该版本的小组件不存在。",
		noSignIn: "请登录后打开此小组件。",
		editNotFound: "要替换的文本不在小组件中。",
		editNotUnique: "要替换的文本在小组件中出现了不止一次。",
		editEmpty: "这些更改会使小组件内容为空。",
		tooLarge: "小组件将超过 2 MiB。请缩短其 HTML 后重试。",
		stateRefused: "小组件尝试对其状态进行无效更改，因此未保存任何内容。",
		stateTooLarge: "小组件的状态将超过 1 MiB，因此未保存任何内容。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
