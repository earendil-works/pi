// The built-in plugins' titles and descriptions in Simplified Chinese, by plugin name (their `plugin.json`s' English otherwise).

import type { PluginTextsEntry } from "@earendil-works/pi-roam/v1/web";

/** Every built-in plugin's Simplified Chinese title and description. */
export const pluginTexts: PluginTextsEntry = {
	locale: "zh-Hans",
	plugins: {
		"pi.agent-to-agent": {
			title: "Agent 间通信",
			description:
				"让会话的主 Agent 向其 Agent 网络中其他会话的 Agent 发送消息、提问或将其停止，并回复给它发过消息的 Agent。",
		},
		"pi.auth": {
			title: "登录方式",
			description: "登录模型提供商、MCP 服务器和 Radius 等外部服务：登录表单，以及从浏览器返回 Pi。",
		},
		"pi.backup": {
			title: "备份",
			description: "将此 Pi 的会话和数据备份到其某台机器上的文件夹或 Radius，并可从备份恢复新的 Pi。",
		},
		"pi.canvas": {
			title: "画布",
			description: "用户和 Agent 一起实时绘制的共享白板，显示每个人的光标。",
		},
		"pi.chrome": {
			title: "页面框架",
			description: "应用切换器和应用磁贴、插件页面，以及每位用户自己的设置，例如外观和语言。",
		},
		"pi.coding": {
			title: "编程",
			description: "编程应用及其工作区类型：项目及其会话。",
		},
		"pi.commands": {
			title: "命令和快捷键",
			description: "命令、命令面板和键盘快捷键，以及用于编辑用户快捷键的编辑器。",
		},
		"pi.control": {
			title: "插件",
			description: "让所有者和 Agent 查看每个插件的状态，从 npm、Git 或文件夹添加插件，应用更改并重启 Pi。",
		},
		"pi.context": {
			title: "上下文工具",
			description: "Agent 处理自身上下文的工具：搜索和读取其对话中较早的消息，以及交接到新的上下文。",
		},
		"pi.debug": {
			title: "会话信息",
			description:
				"用于调试会话的视图：会话的对话、解析后的提示词和工具、每次运行的跟踪记录、其 Durable 任务和文档，以及会话的存储位置。",
		},
		"pi.docs": {
			title: "文档",
			description: "告诉每个 Agent Pi 和 Pi Roam 是什么，并让它阅读 Pi Roam 的文档和每个插件的文档。",
		},
		"pi.environments": {
			title: "机器",
			description: "会话工作所在的机器（包括本设备）：谁可以使用机器、机器连接，以及从机器发出的 HTTP 请求。",
		},
		"pi.files": {
			title: "文件",
			description: "从会话访问机器上的文件：浏览、预览、下载和上传，以及输入框的附件。",
		},
		"pi.harness": {
			title: "Agent 运行环境",
			description: "运行会话的 Agent 并为其提供工具：各类型添加的工具，以及处理条目和位置的工具。",
		},
		"pi.home": {
			title: "主页",
			description: "主页应用：在新 Pi 上播放 Pi Roam 简介并选择模型提供商；之后显示应用、全局的条目和模型。",
		},
		"pi.host-bridge": {
			title: "桌面应用桥接",
			description: "页面一侧与桌面应用和 Radius 外壳之间的通道。",
		},
		"pi.html-widgets": {
			title: "HTML 小组件",
			description: "Agent 编写的 HTML 小组件，保留所有版本，每个小组件都显示在独立的沙盒框架中。",
		},
		"pi.layout": {
			title: "窗格布局",
			description: "页面的窗格网格：拆分、标签和移动窗格。",
		},
		"pi.markdown-documents": {
			title: "Markdown 文档",
			description: "Agent 和用户实时协作编辑的 Markdown 文档，评论会发送给会话的 Agent。",
		},
		"pi.mcp": {
			title: "MCP 服务器",
			description: "Pi 连接的 Model Context Protocol 服务器、它们的登录和工具，以及 mcp.json 文件中的服务器。",
		},
		"pi.mentions": {
			title: "提及",
			description: "输入框中的提及：@ 用户、Agent 和其他提及类型，发送时为 Agent 展开。",
		},
		"pi.model-tools": {
			title: "模型工具",
			description: "Agent 的图像生成和分类器工具，使用其模型提供商提供的模型。",
		},
		"pi.onboarding": {
			title: "打造你的 Pi",
			description:
				"面向所有者的 Pi 导览：全局的条目、会话及其 Agent、Agent 创建的内容，以及手机上的 Pi。可从主页上的导览磁贴开始，或在编程的新会话中通过“带我看看”开始。",
		},
		"pi.ports": {
			title: "端口转发",
			description: "为在机器某个端口上监听的程序提供专属网址，可设为私有或公开。",
		},
		"pi.preferences": {
			title: "偏好设置",
			description: "每位用户自己的设置，例如主题和语言，会跟随用户到其登录的每个浏览器。插件可以添加更多设置。",
		},
		"pi.prompt": {
			title: "提示词",
			description: "进入 Agent 提示词的内容：指令、AGENTS.md 文件、技能和提示词模板。",
		},
		"pi.providers": {
			title: "模型提供商",
			description: "使用订阅或 API 密钥将 Pi 登录到提供商的模型，或将其连接到任意网址上的兼容端点。",
		},
		"pi.public-address": {
			title: "公开网址",
			description: "除 localhost 外，此 Pi 还会响应的主机名，例如反向代理或隧道转发到它的主机名。",
		},
		"pi.radius": {
			title: "Radius",
			description: "Pi 在 Radius 上的登录：它的模型、MCP 服务器、机器，以及通过 Radius 的远程访问。",
		},
		"pi.runner": {
			title: "会话运行器",
			description: "将每个会话的工作进程作为独立进程运行。",
		},
		"pi.search": {
			title: "会话搜索",
			description: "搜索会话的对话记录，使用保存在 Pi 数据旁的索引。",
		},
		"pi.secrets": {
			title: "机密",
			description: "加密的值、恢复密钥，以及在文件、macOS 钥匙串和插件保险库之间的迁移。",
		},
		"pi.sessions": { title: "会话", description: "会话工作区类型及其 Agent。" },
		"pi.shell-env": {
			title: "Shell 环境",
			description: "服务器所在机器上登录 Shell 的环境，随其启动文件的变化而更新。",
		},
		"pi.sign-in": {
			title: "登录",
			description: "通过 Token 登录、所有者链接和邀请页面。",
		},
		"pi.ssh": {
			title: "SSH 主机",
			description: "作为机器的 SSH 主机：它们的连接、密钥和所有者的 SSH 别名。",
		},
		"pi.subagents": {
			title: "子 Agent",
			description: "会话的 Agent 启动的子 Agent：它们在对话记录中的卡片，以及切换到某个子 Agent 的对话。",
		},
		"pi.git": {
			title: "Git",
			description: "为“更改”窗格读取 Git 仓库：分支自离开默认分支以来的提交、未提交的更改，以及它们的差异。",
		},
		"pi.terminals": {
			title: "终端",
			description: "会话的终端，由机器的守护进程保持运行，以及 Agent 的终端工具。",
		},
		"pi.things": {
			title: "工作区",
			description: "工作区和条目的设置与共享，添加、邀请、管理和移动对话框，以及用户和群组。",
		},
		"pi.tools": {
			title: "编程工具",
			description: "编程工具 read、write、edit 和 bash，以及它们在对话记录中的卡片。",
		},
		"pi.transcript": {
			title: "对话记录",
			description: "对话记录视图和输入框，以及其按钮、补全和附件。",
		},
		"pi.vcs": {
			title: "版本控制",
			description:
				"以评审形式呈现会话的更改：从基础分支到工作副本的提交栈、差异，以及用户与 Agent 之间的评审意见。Git 等后端由其他插件提供。",
		},
		"pi.translations": {
			title: "翻译",
			description: "内置插件文本的非英语翻译。",
		},
	},
};
