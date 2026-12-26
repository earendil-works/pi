// French: a catalog per namespace of the built-in plugins and the base, and the built-in plugins' titles and
// descriptions.

import type { LanguageTexts } from "../languages.ts";
import { catalog as agentToAgent } from "./fr/agent-to-agent.ts";
import { catalog as auth } from "./fr/auth.ts";
import { catalog as backup } from "./fr/backup.ts";
import { catalog as canvas } from "./fr/canvas.ts";
import { catalog as chrome } from "./fr/chrome.ts";
import { catalog as coding } from "./fr/coding.ts";
import { catalog as commands } from "./fr/commands.ts";
import { catalog as context } from "./fr/context.ts";
import { catalog as control } from "./fr/control.ts";
import { catalog as debug } from "./fr/debug.ts";
import { catalog as docs } from "./fr/docs.ts";
import { catalog as environments } from "./fr/environments.ts";
import { catalog as files } from "./fr/files.ts";
import { catalog as git } from "./fr/git.ts";
import { catalog as harness } from "./fr/harness.ts";
import { catalog as home } from "./fr/home.ts";
import { catalog as htmlWidgets } from "./fr/html-widgets.ts";
import { catalog as layout } from "./fr/layout.ts";
import { catalog as documents } from "./fr/markdown-documents.ts";
import { catalog as mcp } from "./fr/mcp.ts";
import { catalog as mentions } from "./fr/mentions.ts";
import { catalog as modelTools } from "./fr/model-tools.ts";
import { catalog as onboarding } from "./fr/onboarding.ts";
import { pluginTexts } from "./fr/plugins.ts";
import { catalog as ports } from "./fr/ports.ts";
import { catalog as preferences } from "./fr/preferences.ts";
import { catalog as prompt } from "./fr/prompt.ts";
import { catalog as providers } from "./fr/providers.ts";
import { catalog as publicAddress } from "./fr/public-address.ts";
import { catalog as radius } from "./fr/radius.ts";
import { catalog as roamMcp } from "./fr/roam-mcp.ts";
import { catalog as search } from "./fr/search.ts";
import { catalog as secrets } from "./fr/secrets.ts";
import { catalog as sessions } from "./fr/sessions.ts";
import { catalog as signIn } from "./fr/sign-in.ts";
import { catalog as ssh } from "./fr/ssh.ts";
import { catalog as subagents } from "./fr/subagents.ts";
import { catalog as terminals } from "./fr/terminals.ts";
import { catalog as things } from "./fr/things.ts";
import { catalog as thingsPage } from "./fr/things-page.ts";
import { catalog as tools } from "./fr/tools.ts";
import { catalog as transcript } from "./fr/transcript.ts";
import { catalog as vcs } from "./fr/vcs.ts";

/** The French texts. */
export const french: LanguageTexts = {
	locale: "fr",
	name: "French",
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
