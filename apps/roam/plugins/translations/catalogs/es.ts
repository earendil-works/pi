// Spanish: a catalog per namespace of the built-in plugins and the base, and the built-in plugins' titles and
// descriptions.

import type { LanguageTexts } from "../languages.ts";
import { catalog as agentToAgent } from "./es/agent-to-agent.ts";
import { catalog as auth } from "./es/auth.ts";
import { catalog as backup } from "./es/backup.ts";
import { catalog as canvas } from "./es/canvas.ts";
import { catalog as chrome } from "./es/chrome.ts";
import { catalog as coding } from "./es/coding.ts";
import { catalog as commands } from "./es/commands.ts";
import { catalog as context } from "./es/context.ts";
import { catalog as control } from "./es/control.ts";
import { catalog as debug } from "./es/debug.ts";
import { catalog as docs } from "./es/docs.ts";
import { catalog as environments } from "./es/environments.ts";
import { catalog as files } from "./es/files.ts";
import { catalog as git } from "./es/git.ts";
import { catalog as harness } from "./es/harness.ts";
import { catalog as home } from "./es/home.ts";
import { catalog as htmlWidgets } from "./es/html-widgets.ts";
import { catalog as layout } from "./es/layout.ts";
import { catalog as documents } from "./es/markdown-documents.ts";
import { catalog as mcp } from "./es/mcp.ts";
import { catalog as mentions } from "./es/mentions.ts";
import { catalog as modelTools } from "./es/model-tools.ts";
import { catalog as onboarding } from "./es/onboarding.ts";
import { pluginTexts } from "./es/plugins.ts";
import { catalog as ports } from "./es/ports.ts";
import { catalog as preferences } from "./es/preferences.ts";
import { catalog as prompt } from "./es/prompt.ts";
import { catalog as providers } from "./es/providers.ts";
import { catalog as publicAddress } from "./es/public-address.ts";
import { catalog as radius } from "./es/radius.ts";
import { catalog as roamMcp } from "./es/roam-mcp.ts";
import { catalog as search } from "./es/search.ts";
import { catalog as secrets } from "./es/secrets.ts";
import { catalog as sessions } from "./es/sessions.ts";
import { catalog as signIn } from "./es/sign-in.ts";
import { catalog as ssh } from "./es/ssh.ts";
import { catalog as subagents } from "./es/subagents.ts";
import { catalog as terminals } from "./es/terminals.ts";
import { catalog as things } from "./es/things.ts";
import { catalog as thingsPage } from "./es/things-page.ts";
import { catalog as tools } from "./es/tools.ts";
import { catalog as transcript } from "./es/transcript.ts";
import { catalog as vcs } from "./es/vcs.ts";

/** The Spanish texts. */
export const spanish: LanguageTexts = {
	locale: "es",
	name: "Spanish",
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
