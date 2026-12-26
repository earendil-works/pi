// Simplified Chinese catalog for pi.html-widgets.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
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
		makeHtml: "HTML",
		makeMissing: "请粘贴小组件的 HTML。",
		noVersion: "该版本的小组件不存在。",
		noSignIn: "打开小组件需要登录。",
		editNotFound: "要替换的文本不在小组件中。",
		editNotUnique: "要替换的文本在小组件中出现了不止一次。",
		editEmpty: "这些更改会使小组件内容为空。",
		tooLarge: "小组件将超过 2 MiB。",
		stateRefused: "小组件对其状态的更改无效。",
		stateTooLarge: "小组件的状态将超过 1 MiB。",
		toolsTitle: "小组件工具",
		toolsNote: "Agent 为用户创建小组件：图表、表单、小工具。",
		toolsHidden: "此处已停用：此处及下级的 Agent 不会获得小组件工具。",
		toolRead: "读取小组件的构成",
		toolWrite: "重写小组件",
		toolWriteLine: "用新版本替换整个小组件。",
		toolEdit: "编辑小组件",
		toolEditLine: "更改了部分内容的新版本。",
		toolState: "读取已保存的数据",
		toolStateLine: "用户在小组件中输入的内容或执行的操作。",
		toolChangeState: "更改已保存的数据",
		toolErrors: "查看小组件中出现的问题",
		toolFrames: "查看谁打开了小组件",
		toolRun: "在打开的小组件中运行代码",
		toolRunLine: "在打开该小组件的人的屏幕上运行。",
		toolMake: "创建小组件",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
