// Simplified Chinese: a catalog per namespace of the built-in plugins and the base, and the built-in plugins'
// titles and descriptions.

import type { LanguageTexts } from "../languages.ts";
import { catalog as agentToAgent } from "./zh-Hans/agent-to-agent.ts";
import { catalog as auth } from "./zh-Hans/auth.ts";
import { catalog as backup } from "./zh-Hans/backup.ts";
import { catalog as canvas } from "./zh-Hans/canvas.ts";
import { catalog as chrome } from "./zh-Hans/chrome.ts";
import { catalog as coding } from "./zh-Hans/coding.ts";
import { catalog as commands } from "./zh-Hans/commands.ts";
import { catalog as context } from "./zh-Hans/context.ts";
import { catalog as control } from "./zh-Hans/control.ts";
import { catalog as debug } from "./zh-Hans/debug.ts";
import { catalog as docs } from "./zh-Hans/docs.ts";
import { catalog as environments } from "./zh-Hans/environments.ts";
import { catalog as files } from "./zh-Hans/files.ts";
import { catalog as git } from "./zh-Hans/git.ts";
import { catalog as harness } from "./zh-Hans/harness.ts";
import { catalog as home } from "./zh-Hans/home.ts";
import { catalog as htmlWidgets } from "./zh-Hans/html-widgets.ts";
import { catalog as layout } from "./zh-Hans/layout.ts";
import { catalog as documents } from "./zh-Hans/markdown-documents.ts";
import { catalog as mcp } from "./zh-Hans/mcp.ts";
import { catalog as mentions } from "./zh-Hans/mentions.ts";
import { catalog as modelTools } from "./zh-Hans/model-tools.ts";
import { catalog as onboarding } from "./zh-Hans/onboarding.ts";
import { pluginTexts } from "./zh-Hans/plugins.ts";
import { catalog as ports } from "./zh-Hans/ports.ts";
import { catalog as preferences } from "./zh-Hans/preferences.ts";
import { catalog as prompt } from "./zh-Hans/prompt.ts";
import { catalog as providers } from "./zh-Hans/providers.ts";
import { catalog as publicAddress } from "./zh-Hans/public-address.ts";
import { catalog as radius } from "./zh-Hans/radius.ts";
import { catalog as roamMcp } from "./zh-Hans/roam-mcp.ts";
import { catalog as search } from "./zh-Hans/search.ts";
import { catalog as secrets } from "./zh-Hans/secrets.ts";
import { catalog as sessions } from "./zh-Hans/sessions.ts";
import { catalog as signIn } from "./zh-Hans/sign-in.ts";
import { catalog as ssh } from "./zh-Hans/ssh.ts";
import { catalog as subagents } from "./zh-Hans/subagents.ts";
import { catalog as terminals } from "./zh-Hans/terminals.ts";
import { catalog as things } from "./zh-Hans/things.ts";
import { catalog as thingsPage } from "./zh-Hans/things-page.ts";
import { catalog as tools } from "./zh-Hans/tools.ts";
import { catalog as transcript } from "./zh-Hans/transcript.ts";
import { catalog as vcs } from "./zh-Hans/vcs.ts";

/** The Simplified Chinese texts. */
export const simplifiedChinese: LanguageTexts = {
	locale: "zh-Hans",
	name: "Simplified Chinese",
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
