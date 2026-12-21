// The English catalogs every language of this plugin translates: each built-in plugin's and the base's, with the file
// that declares it and the name of the file each language's catalog of it takes; and what a language's catalogs lack
// of them.

import {
	type Catalog,
	type Messages,
	type MessageValue,
	type Translation,
	thingsMessages as things,
} from "@earendil-works/pi-roam/v1";
import { messages as agentToAgent } from "@earendil-works/pi-roam/v1/agent-to-agent";
import { messages as auth } from "@earendil-works/pi-roam/v1/auth";
import { messages as backup } from "@earendil-works/pi-roam/v1/backup";
import { messages as canvas } from "@earendil-works/pi-roam/v1/canvas";
import { messages as coding } from "@earendil-works/pi-roam/v1/coding";
import { messages as commands } from "@earendil-works/pi-roam/v1/commands";
import { messages as contextTools } from "@earendil-works/pi-roam/v1/context";
import { messages as control } from "@earendil-works/pi-roam/v1/control";
import { messages as debug } from "@earendil-works/pi-roam/v1/debug";
import { messages as docs } from "@earendil-works/pi-roam/v1/docs";
import { messages as environments } from "@earendil-works/pi-roam/v1/environments";
import { messages as files } from "@earendil-works/pi-roam/v1/files";
import { messages as git } from "@earendil-works/pi-roam/v1/git";
import { messages as harness } from "@earendil-works/pi-roam/v1/harness";
import { messages as home } from "@earendil-works/pi-roam/v1/home";
import { messages as htmlWidgets } from "@earendil-works/pi-roam/v1/html-widgets";
import { messages as documents } from "@earendil-works/pi-roam/v1/markdown-documents";
import { messages as mcp } from "@earendil-works/pi-roam/v1/mcp";
import { messages as mentions } from "@earendil-works/pi-roam/v1/mentions";
import { messages as modelTools } from "@earendil-works/pi-roam/v1/model-tools";
import { messages as onboarding } from "@earendil-works/pi-roam/v1/onboarding";
import { messages as ports } from "@earendil-works/pi-roam/v1/ports";
import { messages as preferences } from "@earendil-works/pi-roam/v1/preferences";
import { messages as prompt } from "@earendil-works/pi-roam/v1/prompt";
import { messages as providers } from "@earendil-works/pi-roam/v1/providers";
import { messages as publicAddress } from "@earendil-works/pi-roam/v1/public-address";
import { messages as radius } from "@earendil-works/pi-roam/v1/radius";
import { messages as roamMcp } from "@earendil-works/pi-roam/v1/roam-mcp";
import { messages as search } from "@earendil-works/pi-roam/v1/search";
import { messages as secrets } from "@earendil-works/pi-roam/v1/secrets";
import { messages as sessions } from "@earendil-works/pi-roam/v1/sessions";
import { messages as signIn } from "@earendil-works/pi-roam/v1/sign-in";
import { messages as ssh } from "@earendil-works/pi-roam/v1/ssh";
import { messages as subagents } from "@earendil-works/pi-roam/v1/subagents";
import { messages as terminals } from "@earendil-works/pi-roam/v1/terminals";
import { messages as thingsPage } from "@earendil-works/pi-roam/v1/things";
import { messages as tools } from "@earendil-works/pi-roam/v1/tools";
import { messages as transcript } from "@earendil-works/pi-roam/v1/transcript";
import { messages as vcs } from "@earendil-works/pi-roam/v1/vcs";
import { messages as chrome } from "@earendil-works/pi-roam/v1/web/chrome";
import { messages as layout } from "@earendil-works/pi-roam/v1/web/layout";

/** An English catalog: the file declaring it (under `apps/roam`), its catalog file's name in a language's folder. */
export type Source = {
	readonly file: string;
	readonly catalog: string;
	readonly messages: Messages<string, Catalog>;
};

/** Every English catalog, by the name of its catalog files. */
export const sources: readonly Source[] = [
	{ file: "plugins/agent-to-agent/messages.ts", catalog: "agent-to-agent", messages: agentToAgent },
	{ file: "plugins/auth/messages.ts", catalog: "auth", messages: auth },
	{ file: "plugins/backup/messages.ts", catalog: "backup", messages: backup },
	{ file: "plugins/canvas/messages.ts", catalog: "canvas", messages: canvas },
	{ file: "plugins/chrome/messages.ts", catalog: "chrome", messages: chrome },
	{ file: "plugins/coding/messages.ts", catalog: "coding", messages: coding },
	{ file: "plugins/commands/messages.ts", catalog: "commands", messages: commands },
	{ file: "plugins/context/messages.ts", catalog: "context", messages: contextTools },
	{ file: "plugins/control/messages.ts", catalog: "control", messages: control },
	{ file: "plugins/debug/messages.ts", catalog: "debug", messages: debug },
	{ file: "plugins/docs/messages.ts", catalog: "docs", messages: docs },
	{ file: "plugins/environments/messages.ts", catalog: "environments", messages: environments },
	{ file: "plugins/files/messages.ts", catalog: "files", messages: files },
	{ file: "plugins/git/messages.ts", catalog: "git", messages: git },
	{ file: "plugins/harness/messages.ts", catalog: "harness", messages: harness },
	{ file: "plugins/home/messages.ts", catalog: "home", messages: home },
	{ file: "plugins/html-widgets/messages.ts", catalog: "html-widgets", messages: htmlWidgets },
	{ file: "plugins/layout/messages.ts", catalog: "layout", messages: layout },
	{ file: "plugins/markdown-documents/messages.ts", catalog: "markdown-documents", messages: documents },
	{ file: "plugins/mcp/messages.ts", catalog: "mcp", messages: mcp },
	{ file: "plugins/mentions/messages.ts", catalog: "mentions", messages: mentions },
	{ file: "plugins/model-tools/messages.ts", catalog: "model-tools", messages: modelTools },
	{ file: "plugins/onboarding/messages.ts", catalog: "onboarding", messages: onboarding },
	{ file: "plugins/ports/messages.ts", catalog: "ports", messages: ports },
	{ file: "plugins/preferences/messages.ts", catalog: "preferences", messages: preferences },
	{ file: "plugins/prompt/messages.ts", catalog: "prompt", messages: prompt },
	{ file: "plugins/providers/messages.ts", catalog: "providers", messages: providers },
	{ file: "plugins/public-address/messages.ts", catalog: "public-address", messages: publicAddress },
	{ file: "plugins/radius/messages.ts", catalog: "radius", messages: radius },
	{ file: "plugins/roam-mcp/messages.ts", catalog: "roam-mcp", messages: roamMcp },
	{ file: "plugins/search/messages.ts", catalog: "search", messages: search },
	{ file: "plugins/secrets/messages.ts", catalog: "secrets", messages: secrets },
	{ file: "plugins/sessions/messages.ts", catalog: "sessions", messages: sessions },
	{ file: "plugins/sign-in/messages.ts", catalog: "sign-in", messages: signIn },
	{ file: "plugins/ssh/messages.ts", catalog: "ssh", messages: ssh },
	{ file: "plugins/subagents/messages.ts", catalog: "subagents", messages: subagents },
	{ file: "plugins/terminals/messages.ts", catalog: "terminals", messages: terminals },
	{ file: "src/things/messages.ts", catalog: "things", messages: things },
	{ file: "plugins/things/page-messages.ts", catalog: "things-page", messages: thingsPage },
	{ file: "plugins/tools/messages.ts", catalog: "tools", messages: tools },
	{ file: "plugins/transcript/messages.ts", catalog: "transcript", messages: transcript },
	{ file: "plugins/vcs/messages.ts", catalog: "vcs", messages: vcs },
];

/** A key of an English catalog that a language's catalogs give no text of the same form (a text, or a function). */
export type Untranslated = {
	readonly source: Source;
	readonly key: string;
	readonly english: MessageValue;
};

/** The keys of every English catalog that `catalogs` (one language's) leave untranslated, in the sources' order. */
export function untranslated(catalogs: readonly Translation[]): Untranslated[] {
	const byNamespace = new Map(catalogs.map((catalog) => [catalog.namespace, catalog.messages]));
	const missing: Untranslated[] = [];
	for (const source of sources) {
		const translated = byNamespace.get(source.messages.namespace) ?? {};
		for (const [key, english] of Object.entries(source.messages.translations[0]!.messages)) {
			const text = translated[key];
			if (!Object.hasOwn(translated, key) || typeof text !== typeof english || text === "")
				missing.push({ source, key, english });
		}
	}
	return missing;
}
