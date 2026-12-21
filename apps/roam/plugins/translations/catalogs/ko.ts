// Korean: a catalog per namespace of the built-in plugins and the base, and the built-in plugins' titles and
// descriptions.

import type { LanguageTexts } from "../languages.ts";
import { catalog as agentToAgent } from "./ko/agent-to-agent.ts";
import { catalog as auth } from "./ko/auth.ts";
import { catalog as backup } from "./ko/backup.ts";
import { catalog as canvas } from "./ko/canvas.ts";
import { catalog as chrome } from "./ko/chrome.ts";
import { catalog as coding } from "./ko/coding.ts";
import { catalog as commands } from "./ko/commands.ts";
import { catalog as context } from "./ko/context.ts";
import { catalog as control } from "./ko/control.ts";
import { catalog as debug } from "./ko/debug.ts";
import { catalog as docs } from "./ko/docs.ts";
import { catalog as environments } from "./ko/environments.ts";
import { catalog as files } from "./ko/files.ts";
import { catalog as git } from "./ko/git.ts";
import { catalog as harness } from "./ko/harness.ts";
import { catalog as home } from "./ko/home.ts";
import { catalog as htmlWidgets } from "./ko/html-widgets.ts";
import { catalog as layout } from "./ko/layout.ts";
import { catalog as documents } from "./ko/markdown-documents.ts";
import { catalog as mcp } from "./ko/mcp.ts";
import { catalog as mentions } from "./ko/mentions.ts";
import { catalog as modelTools } from "./ko/model-tools.ts";
import { catalog as onboarding } from "./ko/onboarding.ts";
import { pluginTexts } from "./ko/plugins.ts";
import { catalog as ports } from "./ko/ports.ts";
import { catalog as preferences } from "./ko/preferences.ts";
import { catalog as prompt } from "./ko/prompt.ts";
import { catalog as providers } from "./ko/providers.ts";
import { catalog as publicAddress } from "./ko/public-address.ts";
import { catalog as radius } from "./ko/radius.ts";
import { catalog as roamMcp } from "./ko/roam-mcp.ts";
import { catalog as search } from "./ko/search.ts";
import { catalog as secrets } from "./ko/secrets.ts";
import { catalog as sessions } from "./ko/sessions.ts";
import { catalog as signIn } from "./ko/sign-in.ts";
import { catalog as ssh } from "./ko/ssh.ts";
import { catalog as subagents } from "./ko/subagents.ts";
import { catalog as terminals } from "./ko/terminals.ts";
import { catalog as things } from "./ko/things.ts";
import { catalog as thingsPage } from "./ko/things-page.ts";
import { catalog as tools } from "./ko/tools.ts";
import { catalog as transcript } from "./ko/transcript.ts";
import { catalog as vcs } from "./ko/vcs.ts";

/** The Korean texts. */
export const korean: LanguageTexts = {
	locale: "ko",
	name: "Korean",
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
