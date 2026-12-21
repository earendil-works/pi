// Traditional Chinese: a catalog per namespace of the built-in plugins and the base, and the built-in plugins'
// titles and descriptions.

import type { LanguageTexts } from "../languages.ts";
import { catalog as agentToAgent } from "./zh-Hant/agent-to-agent.ts";
import { catalog as auth } from "./zh-Hant/auth.ts";
import { catalog as backup } from "./zh-Hant/backup.ts";
import { catalog as canvas } from "./zh-Hant/canvas.ts";
import { catalog as chrome } from "./zh-Hant/chrome.ts";
import { catalog as coding } from "./zh-Hant/coding.ts";
import { catalog as commands } from "./zh-Hant/commands.ts";
import { catalog as context } from "./zh-Hant/context.ts";
import { catalog as control } from "./zh-Hant/control.ts";
import { catalog as debug } from "./zh-Hant/debug.ts";
import { catalog as docs } from "./zh-Hant/docs.ts";
import { catalog as environments } from "./zh-Hant/environments.ts";
import { catalog as files } from "./zh-Hant/files.ts";
import { catalog as git } from "./zh-Hant/git.ts";
import { catalog as harness } from "./zh-Hant/harness.ts";
import { catalog as home } from "./zh-Hant/home.ts";
import { catalog as htmlWidgets } from "./zh-Hant/html-widgets.ts";
import { catalog as layout } from "./zh-Hant/layout.ts";
import { catalog as documents } from "./zh-Hant/markdown-documents.ts";
import { catalog as mcp } from "./zh-Hant/mcp.ts";
import { catalog as mentions } from "./zh-Hant/mentions.ts";
import { catalog as modelTools } from "./zh-Hant/model-tools.ts";
import { catalog as onboarding } from "./zh-Hant/onboarding.ts";
import { pluginTexts } from "./zh-Hant/plugins.ts";
import { catalog as ports } from "./zh-Hant/ports.ts";
import { catalog as preferences } from "./zh-Hant/preferences.ts";
import { catalog as prompt } from "./zh-Hant/prompt.ts";
import { catalog as providers } from "./zh-Hant/providers.ts";
import { catalog as publicAddress } from "./zh-Hant/public-address.ts";
import { catalog as radius } from "./zh-Hant/radius.ts";
import { catalog as roamMcp } from "./zh-Hant/roam-mcp.ts";
import { catalog as search } from "./zh-Hant/search.ts";
import { catalog as secrets } from "./zh-Hant/secrets.ts";
import { catalog as sessions } from "./zh-Hant/sessions.ts";
import { catalog as signIn } from "./zh-Hant/sign-in.ts";
import { catalog as ssh } from "./zh-Hant/ssh.ts";
import { catalog as subagents } from "./zh-Hant/subagents.ts";
import { catalog as terminals } from "./zh-Hant/terminals.ts";
import { catalog as things } from "./zh-Hant/things.ts";
import { catalog as thingsPage } from "./zh-Hant/things-page.ts";
import { catalog as tools } from "./zh-Hant/tools.ts";
import { catalog as transcript } from "./zh-Hant/transcript.ts";
import { catalog as vcs } from "./zh-Hant/vcs.ts";

/** The Traditional Chinese texts. */
export const traditionalChinese: LanguageTexts = {
	locale: "zh-Hant",
	name: "Traditional Chinese",
	catalogs: [
		agentToAgent,
		auth,
		backup,
		canvas,
		chrome,
		coding,
		commands,
		context,
		control,
		docs,
		debug,
		documents,
		environments,
		files,
		git,
		harness,
		home,
		layout,
		mcp,
		mentions,
		modelTools,
		onboarding,
		htmlWidgets,
		ports,
		preferences,
		prompt,
		publicAddress,
		providers,
		radius,
		roamMcp,
		search,
		secrets,
		sessions,
		signIn,
		ssh,
		subagents,
		terminals,
		things,
		thingsPage,
		tools,
		transcript,
		vcs,
	],
	pluginTexts,
};
