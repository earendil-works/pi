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
		help: "除了 localhost 之外，此 Pi 會回應的主機名稱，例如反向 Proxy 或通道轉送到它的主機名稱。",
		hosts: "主機名稱",
		none: "尚未設定。",
		add: "新增",
		current: "此頁面",
		change: (host: string) => `變更 ${host}`,
		remove: (host: string) => `移除 ${host}`,
		removeTitle: (host: string) => `要移除 ${host} 嗎？`,
		removeText: "之後此 Pi 會拒絕傳送到此主機名稱的請求。",
		removeHere:
			"此頁面正在使用此主機名稱，移除後就會停止運作。若要繼續工作，請透過 localhost 或其他主機名稱開啟此 Pi。",
		removeAct: "移除",
		editTitle: "變更主機名稱",
		editText: "之後此 Pi 會拒絕對舊名稱的請求。",
		editHere: "此頁面正在使用此主機名稱，變更後就會停止運作。若要繼續工作，請透過新名稱開啟此 Pi。",
		hostName: "主機名稱",
		save: "儲存",
		cancel: "取消",
		others: (hosts: string) => `其他外掛程式允許：${hosts}。`,
		onlyLocal: "對其他主機名稱的請求會被拒絕；localhost 一律可用。",
		notHost: "請輸入由字母、數字、點和連字號組成的主機名稱，冒號後可接連接埠（example.com:8443）。",
		already: "此主機名稱已在清單中。",
		tooMany: "最多可新增 32 個主機名稱。請先移除一個。",
		signInElsewhere: "其他裝置",
		offerHost: "若要從其他裝置連線到此 Pi，請新增反向 Proxy 或通道轉送到此 Pi 的主機名稱。",
		offerOpen: "新增主機名稱",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
