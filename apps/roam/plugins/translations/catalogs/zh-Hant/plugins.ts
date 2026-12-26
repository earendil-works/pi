// The built-in plugins' titles and descriptions in Traditional Chinese, by plugin name (their `plugin.json`s' English otherwise).

import type { PluginTextsEntry } from "@earendil-works/pi-roam/v1/web";

/** Every built-in plugin's Traditional Chinese title and description. */
export const pluginTexts: PluginTextsEntry = {
	locale: "zh-Hant",
	plugins: {
		"pi.agent-to-agent": {
			title: "Agent 間通訊",
			description:
				"工作階段的主 Agent 可傳訊息給其 Agent 網路中其他工作階段的 Agent、向它們提問及停止它們，並回覆傳訊息給它的 Agent。",
		},
		"pi.auth": {
			title: "登入方式",
			description: "與外部服務的登入流程：登入嘗試及其表單，以及 Pi 自己的回呼網址所接收的瀏覽器導回。",
		},
		"pi.backup": {
			title: "備份",
			description: "備份目標、上傳與還原，以及還原時會沿用到還原後 Pi 上的內容。",
		},
		"pi.canvas": {
			title: "畫布",
			description: "使用者和 Agent 即時一起繪製的共用白板，並顯示每個人的游標。",
		},
		"pi.chrome": {
			title: "頁面框架",
			description: "頁面的框架：應用程式切換器與圖塊、外掛程式頁面、使用者的設定、外觀與語言。",
		},
		"pi.coding": {
			title: "程式設計",
			description: "程式設計應用程式及其工作區類型：專案及其工作階段。",
		},
		"pi.commands": {
			title: "指令與按鍵",
			description: "指令、指令面板與鍵盤快速鍵，以及可編輯個人按鍵的編輯器。",
		},
		"pi.control": {
			title: "外掛程式",
			description: "擁有者的外掛程式檢視：外掛程式的狀態、套用與重新啟動，供使用者和 Agent 使用。",
		},
		"pi.context": {
			title: "Context 工具",
			description: "Agent 處理自身 Context 的工具：搜尋及讀取對話中較早的訊息，並交接給全新的 Context。",
		},
		"pi.debug": {
			title: "工作階段資訊",
			description:
				"工作階段資訊：用於除錯的工作階段檢視，包含其對話、解析後的提示詞與工具、每次執行的追蹤、其 Durable 任務與文件，以及其儲存位置。",
		},
		"pi.docs": {
			title: "說明文件",
			description: "告訴每個 Agent Pi 和 Pi Roam 是什麼，並讓 Agent 閱讀 Pi Roam 及每個外掛程式的說明文件。",
		},
		"pi.environments": {
			title: "機器",
			description: "機器介面、這部裝置與機器規則、機器連線，以及從機器發出的 HTTP 請求。",
		},
		"pi.files": {
			title: "檔案",
			description: "從工作階段存取機器的檔案：瀏覽、預覽、下載與上傳，以及輸入框的附件。",
		},
		"pi.harness": {
			title: "Agent 框架",
			description: "Agent 在工作階段背景工作程序上的執行環境：各類型的工具與元件，以及 Agent 的項目工具。",
		},
		"pi.home": {
			title: "首頁",
			description:
				"首頁應用程式：Pi Roam 簡介、新 Pi 的首次執行（在全域的項目旁選擇模型供應商），以及再次造訪時的首頁（應用程式、全域的項目、模型）。",
		},
		"pi.host-bridge": {
			title: "桌面應用程式橋接",
			description: "頁面這一端與桌面應用程式及 Radius 外殼程式之間的通道。",
		},
		"pi.html-widgets": {
			title: "HTML 小工具",
			description: "Agent 撰寫的 HTML 小工具，保留每個版本，各自顯示在獨立的沙盒框架中。",
		},
		"pi.layout": {
			title: "窗格配置",
			description: "頁面的窗格格線：分割、分頁及移動窗格。",
		},
		"pi.markdown-documents": {
			title: "Markdown 文件",
			description: "Agent 和使用者撰寫的 Markdown 文件，保留每個版本，並可將意見傳送給工作階段的 Agent。",
		},
		"pi.mcp": {
			title: "MCP 伺服器",
			description: "Pi 連線的 Model Context Protocol 伺服器、其登入與工具，以及 mcp.json 檔案中的伺服器。",
		},
		"pi.mentions": {
			title: "提及",
			description: "輸入框中的提及：@ 使用者、Agent 及其他提及類型，傳送時會為 Agent 展開。",
		},
		"pi.model-tools": {
			title: "模型工具",
			description: "Agent 的圖片產生與分類器工具，使用其模型供應商提供的模型。",
		},
		"pi.onboarding": {
			title: "打造您的 Pi",
			description:
				"為擁有者導覽您實際的 Pi：全域的項目、工作階段及其 Agent、它能做出什麼，以及手機上的 Pi。可從「首頁」或「程式設計」中的新工作階段，透過「帶我看看」開啟。",
		},
		"pi.ports": {
			title: "連接埠轉送",
			description: "連接埠轉送：讓機器某個連接埠上的程式擁有專屬網址，可設為私人或公開。",
		},
		"pi.preferences": {
			title: "偏好設定",
			description: "具版本的個人設定值、其控制項，以及外掛程式在使用者設定中新增的區段。",
		},
		"pi.prompt": {
			title: "提示詞",
			description: "會進入 Agent 提示詞的內容：指示、AGENTS.md 檔案、技能和提示詞範本。",
		},
		"pi.providers": {
			title: "模型供應商",
			description: "模型供應商介面及其類型，以及登入資訊的來源。",
		},
		"pi.public-address": {
			title: "公開網址",
			description: "除了 localhost 之外，此 Pi 會回應的主機名稱，例如反向 Proxy 或通道轉送到它的主機名稱。",
		},
		"pi.radius": {
			title: "Radius",
			description: "Pi 的 Radius 登入：其模型、MCP 伺服器、機器，以及透過 Radius 的遠端存取。",
		},
		"pi.roam-mcp": {
			title: "Roam MCP",
			description: "允許使用者將 MCP 用戶端連接到選定的工作區，並可限制或隨時撤銷存取權限。",
		},
		"pi.runner": {
			title: "工作階段執行器",
			description: "將每個工作階段的背景工作程序作為獨立的處理程序執行。",
		},
		"pi.search": {
			title: "工作階段搜尋",
			description: "搜尋工作階段的對話紀錄，使用存放在 Pi 資料旁的索引。",
		},
		"pi.secrets": {
			title: "機密",
			description: "加密的值、復原金鑰，以及在檔案、macOS 鑰匙圈和外掛程式保險庫之間的遷移。",
		},
		"pi.sessions": {
			title: "工作階段",
			description: "工作階段工作區類型及其 Agent。",
		},
		"pi.shell-env": {
			title: "Shell 環境",
			description: "伺服器所在機器上登入 Shell 的環境，並隨其啟動檔案的變更而更新。",
		},
		"pi.sign-in": {
			title: "登入",
			description: "透過 Token 登入、擁有者連結和邀請頁面。",
		},
		"pi.ssh": {
			title: "SSH 主機",
			description: "作為機器的 SSH 主機：其連線、金鑰，以及擁有者的 ssh 別名。",
		},
		"pi.subagents": {
			title: "子 Agent",
			description: "工作階段的 Agent 啟動的子 Agent、它們在對話紀錄中的卡片，以及切換至子 Agent。",
		},
		"pi.git": {
			title: "Git",
			description: "用於版本控制審查的 Git 存放庫：分支自離開預設分支以來的提交、未提交的變更，以及它們的差異。",
		},
		"pi.terminals": {
			title: "終端機",
			description: "工作階段的終端機，由機器的常駐程式保持執行，並提供 Agent 使用的終端機工具。",
		},
		"pi.things": {
			title: "工作區",
			description: "項目層的頁面：設定、共用，新增、邀請、管理與移動的對話方塊，以及使用者與群組。",
		},
		"pi.tools": {
			title: "程式設計工具",
			description: "程式設計工具 read、write、edit 和 bash，以及它們在對話紀錄中的卡片。",
		},
		"pi.transcript": {
			title: "對話紀錄",
			description: "對話的紀錄與輸入框，包括其按鈕、自動完成和附件。",
		},
		"pi.vcs": {
			title: "版本控制",
			description:
				"以審查形式呈現工作階段的變更：從基礎分支到工作副本的堆疊、差異，以及使用者與 Agent 之間的意見。後端（Git）由其他外掛程式提供。",
		},
		"pi.translations": {
			title: "翻譯",
			description: "內建外掛程式文字的非英語翻譯。",
		},
	},
};
