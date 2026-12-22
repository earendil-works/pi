// Simplified Chinese catalog for pi.public-address.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/public-address";

export const catalog = {
	namespace: "pi.public-address",
	locale: "zh-Hans",
	messages: {
		kindTitle: "公开网址",
		tickRead: "读取",
		tickEdit: "编辑",
		help: "除 localhost 外，此 Pi 还会响应的主机名，例如反向代理或隧道转发到它的主机名。",
		hosts: "主机名",
		none: "暂无。",
		add: "添加",
		current: "此页面",
		change: (host: string) => `更改 ${host}`,
		remove: (host: string) => `移除 ${host}`,
		removeTitle: (host: string) => `移除 ${host}？`,
		removeText: "此后，此 Pi 会拒绝发往此主机名的请求。",
		removeHere: "此页面正在使用此主机名，移除后将停止工作。如需继续，请通过 localhost 或其他主机名打开此 Pi。",
		removeAct: "移除",
		editTitle: "更改主机名",
		editText: "此后，此 Pi 会拒绝发往旧名称的请求。",
		editHere: "此页面正在使用此主机名，更改后将停止工作。如需继续，请通过新名称打开此 Pi。",
		hostName: "主机名",
		save: "保存",
		cancel: "取消",
		others: (hosts: string) => `其他插件允许：${hosts}。`,
		onlyLocal: "发往其他主机名的请求都会被拒绝；localhost 始终可用。",
		notHost: "请输入由字母、数字、点和短横线组成的主机名，冒号后可跟端口（example.com:8443）。",
		already: "此主机名已在列表中。",
		tooMany: "最多可添加 32 个主机名。请先移除一个。",
		signInElsewhere: "其他设备",
		offerHost: "若要从其他设备访问此 Pi，请添加反向代理或隧道转发到此 Pi 的主机名。",
		offerOpen: "添加主机名",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
