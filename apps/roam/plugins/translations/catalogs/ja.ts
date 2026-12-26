// Japanese: a catalog per namespace of the built-in plugins and the base, and the built-in plugins' titles and
// descriptions.

import type { LanguageTexts } from "../languages.ts";
import { catalog as agentToAgent } from "./ja/agent-to-agent.ts";
import { catalog as auth } from "./ja/auth.ts";
import { catalog as backup } from "./ja/backup.ts";
import { catalog as canvas } from "./ja/canvas.ts";
import { catalog as chrome } from "./ja/chrome.ts";
import { catalog as coding } from "./ja/coding.ts";
import { catalog as commands } from "./ja/commands.ts";
import { catalog as context } from "./ja/context.ts";
import { catalog as control } from "./ja/control.ts";
import { catalog as debug } from "./ja/debug.ts";
import { catalog as docs } from "./ja/docs.ts";
import { catalog as environments } from "./ja/environments.ts";
import { catalog as files } from "./ja/files.ts";
import { catalog as git } from "./ja/git.ts";
import { catalog as harness } from "./ja/harness.ts";
import { catalog as home } from "./ja/home.ts";
import { catalog as htmlWidgets } from "./ja/html-widgets.ts";
import { catalog as layout } from "./ja/layout.ts";
import { catalog as documents } from "./ja/markdown-documents.ts";
import { catalog as mcp } from "./ja/mcp.ts";
import { catalog as mentions } from "./ja/mentions.ts";
import { catalog as modelTools } from "./ja/model-tools.ts";
import { catalog as onboarding } from "./ja/onboarding.ts";
import { pluginTexts } from "./ja/plugins.ts";
import { catalog as ports } from "./ja/ports.ts";
import { catalog as preferences } from "./ja/preferences.ts";
import { catalog as prompt } from "./ja/prompt.ts";
import { catalog as providers } from "./ja/providers.ts";
import { catalog as publicAddress } from "./ja/public-address.ts";
import { catalog as radius } from "./ja/radius.ts";
import { catalog as roamMcp } from "./ja/roam-mcp.ts";
import { catalog as search } from "./ja/search.ts";
import { catalog as secrets } from "./ja/secrets.ts";
import { catalog as sessions } from "./ja/sessions.ts";
import { catalog as signIn } from "./ja/sign-in.ts";
import { catalog as ssh } from "./ja/ssh.ts";
import { catalog as subagents } from "./ja/subagents.ts";
import { catalog as terminals } from "./ja/terminals.ts";
import { catalog as things } from "./ja/things.ts";
import { catalog as thingsPage } from "./ja/things-page.ts";
import { catalog as tools } from "./ja/tools.ts";
import { catalog as transcript } from "./ja/transcript.ts";
import { catalog as vcs } from "./ja/vcs.ts";

/** The Japanese texts. */
export const japanese: LanguageTexts = {
	locale: "ja",
	name: "Japanese",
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
