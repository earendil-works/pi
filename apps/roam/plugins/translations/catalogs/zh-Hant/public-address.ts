// Traditional Chinese catalog for pi.public-address.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/public-address";

export const catalog = {
	namespace: "pi.public-address",
	locale: "zh-Hant",
	messages: {
		kindTitle: "公開網址",
		tickRead: "讀取",
		tickEdit: "編輯",
		help: "除了 localhost 之外，此 Pi 會回應的主機名稱：也就是反向 Proxy 或通道轉送到它的主機名稱。",
		hosts: "主機名稱",
		none: "尚未設定。",
		add: "新增",
		current: "此頁面",
		change: (host: string) => `變更 ${host}`,
		remove: (host: string) => `移除 ${host}`,
		removeTitle: (host: string) => `要移除 ${host} 嗎？`,
		removeText: "之後傳送到此主機名稱的請求都會被拒絕。",
		removeHere: "此頁面正在使用它：移除後此頁面會立即停止運作。若要繼續，請透過 localhost 或其他主機名稱開啟 Pi。",
		removeAct: "移除",
		editTitle: "變更主機名稱",
		editText: "之後對舊名稱的請求都會被拒絕。",
		editHere: "此頁面正在使用它：變更後此頁面會停止運作。若要繼續，請透過新名稱開啟 Pi。",
		hostName: "主機名稱",
		save: "儲存",
		cancel: "取消",
		others: (hosts: string) => `其他外掛程式允許：${hosts}。`,
		onlyLocal: "對其他主機名稱的請求會被拒絕；localhost 一律可用。",
		notHost: "不是有效的主機名稱：只能包含字母、數字、點和連字號，冒號後可接連接埠（example.com:8443）。",
		already: "已在清單中。",
		tooMany: "最多 32 個主機名稱。",
		signInElsewhere: "從另一部裝置登入",
		offerHost: "在這裡新增主機名稱後，其他裝置即可透過反向 Proxy 或通道轉送過來的主機名稱連線到此 Pi。",
		offerOpen: "新增主機名稱",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
