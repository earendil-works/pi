// German: a catalog per namespace of the built-in plugins and the base, and the built-in plugins' titles and
// descriptions.

import type { LanguageTexts } from "../languages.ts";
import { catalog as agentToAgent } from "./de/agent-to-agent.ts";
import { catalog as auth } from "./de/auth.ts";
import { catalog as backup } from "./de/backup.ts";
import { catalog as canvas } from "./de/canvas.ts";
import { catalog as chrome } from "./de/chrome.ts";
import { catalog as coding } from "./de/coding.ts";
import { catalog as commands } from "./de/commands.ts";
import { catalog as context } from "./de/context.ts";
import { catalog as control } from "./de/control.ts";
import { catalog as debug } from "./de/debug.ts";
import { catalog as docs } from "./de/docs.ts";
import { catalog as environments } from "./de/environments.ts";
import { catalog as files } from "./de/files.ts";
import { catalog as git } from "./de/git.ts";
import { catalog as harness } from "./de/harness.ts";
import { catalog as home } from "./de/home.ts";
import { catalog as htmlWidgets } from "./de/html-widgets.ts";
import { catalog as layout } from "./de/layout.ts";
import { catalog as documents } from "./de/markdown-documents.ts";
import { catalog as mcp } from "./de/mcp.ts";
import { catalog as mentions } from "./de/mentions.ts";
import { catalog as modelTools } from "./de/model-tools.ts";
import { catalog as onboarding } from "./de/onboarding.ts";
import { pluginTexts } from "./de/plugins.ts";
import { catalog as ports } from "./de/ports.ts";
import { catalog as preferences } from "./de/preferences.ts";
import { catalog as prompt } from "./de/prompt.ts";
import { catalog as providers } from "./de/providers.ts";
import { catalog as publicAddress } from "./de/public-address.ts";
import { catalog as radius } from "./de/radius.ts";
import { catalog as roamMcp } from "./de/roam-mcp.ts";
import { catalog as search } from "./de/search.ts";
import { catalog as secrets } from "./de/secrets.ts";
import { catalog as sessions } from "./de/sessions.ts";
import { catalog as signIn } from "./de/sign-in.ts";
import { catalog as ssh } from "./de/ssh.ts";
import { catalog as subagents } from "./de/subagents.ts";
import { catalog as terminals } from "./de/terminals.ts";
import { catalog as things } from "./de/things.ts";
import { catalog as thingsPage } from "./de/things-page.ts";
import { catalog as tools } from "./de/tools.ts";
import { catalog as transcript } from "./de/transcript.ts";
import { catalog as vcs } from "./de/vcs.ts";

/** German's texts. */
export const german: LanguageTexts = {
	locale: "de",
	name: "German",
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
