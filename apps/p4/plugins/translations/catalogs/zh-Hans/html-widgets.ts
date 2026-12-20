// Simplified Chinese catalog for pi.html-widgets.

import type { MessagesOf, Translation } from "@earendil-works/p4/v1";
import type { messages } from "@earendil-works/p4/v1/html-widgets";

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
		errors: (count: number) => `${count} 个错误`,
		makeHtml: "HTML",
		makeMissing: "粘贴小组件的 HTML。",
		noVersion: "此处没有该版本的小组件。",
		noSignIn: "打开小组件需要登录。",
		editNotFound: "要替换的文本不在小组件中。",
		editNotUnique: "要替换的文本在小组件中出现了不止一次。",
		editEmpty: "这些更改会使小组件变为空。",
		tooLarge: "小组件将超过 2 MiB。",
		stateRefused: "小组件对其状态的更改无效。",
		stateTooLarge: "小组件的状态将超过 1 MiB。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
