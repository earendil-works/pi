// Every built-in plugin catalog is covered; report all missing keys together rather than stopping at the first.

import assert from "node:assert/strict";
import { globSync } from "node:fs";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Catalog,
	BACKGROUND_CONTEXT as context,
	createHost,
	createLanguage,
	defineFacet,
	type Messages,
	type P4Principal,
	Server,
	type Translation,
	Translations,
	translationsFacet,
} from "@earendil-works/p4/v1";
import { messages as backup } from "../../backup/messages.ts";
import { messages as chrome } from "../../chrome/messages.ts";
import { messages as coding } from "../../coding/messages.ts";
import { messages as control } from "../../control/messages.ts";
import { messages as environments } from "../../environments/messages.ts";
import { messages as files } from "../../files/messages.ts";
import { messages as harness } from "../../harness/messages.ts";
import { messages as home } from "../../home/messages.ts";
import { messages as layout } from "../../layout/messages.ts";
import { messages as loginImport } from "../../login-import/messages.ts";
import { messages as mcp } from "../../mcp/messages.ts";
import { messages as mentions } from "../../mentions/messages.ts";
import { messages as notes } from "../../notes/messages.ts";
import { messages as preferences } from "../../preferences/messages.ts";
import { messages as prompt } from "../../prompt/messages.ts";
import { messages as providers } from "../../providers/messages.ts";
import { messages as radius } from "../../radius/messages.ts";
import { messages as secrets } from "../../secrets/messages.ts";
import { messages as sessions } from "../../sessions/messages.ts";
import { messages as signIn } from "../../sign-in/messages.ts";
import { messages as ssh } from "../../ssh/messages.ts";
import { messages as subagents } from "../../subagents/messages.ts";
import { messages as terminals } from "../../terminals/messages.ts";
import { messages as things } from "../../things/messages.ts";
import { page as thingsPage } from "../../things/page-messages.ts";
import { messages as tools } from "../../tools/messages.ts";
import { messages as transcript } from "../../transcript/messages.ts";
import { catalogs } from "../catalogs.ts";
import german from "../web.ts";

const sources: Record<string, Messages<string, Catalog>> = {
	"backup/messages.ts": backup,
	"chrome/messages.ts": chrome,
	"coding/messages.ts": coding,
	"control/messages.ts": control,
	"environments/messages.ts": environments,
	"files/messages.ts": files,
	"harness/messages.ts": harness,
	"home/messages.ts": home,
	"layout/messages.ts": layout,
	"login-import/messages.ts": loginImport,
	"mcp/messages.ts": mcp,
	"mentions/messages.ts": mentions,
	"notes/messages.ts": notes,
	"preferences/messages.ts": preferences,
	"prompt/messages.ts": prompt,
	"providers/messages.ts": providers,
	"radius/messages.ts": radius,
	"secrets/messages.ts": secrets,
	"sessions/messages.ts": sessions,
	"sign-in/messages.ts": signIn,
	"ssh/messages.ts": ssh,
	"subagents/messages.ts": subagents,
	"terminals/messages.ts": terminals,
	"things/messages.ts": things,
	"tools/messages.ts": tools,
	"transcript/messages.ts": transcript,
	"things/page-messages.ts": thingsPage,
};

it("lists every untranslated German key of the built-in plugins", () => {
	const files = globSync("*/*messages.ts", { cwd: fileURLToPath(new URL("../..", import.meta.url)) });
	assert.deepEqual(Object.keys(sources).sort(), files.sort(), "include new catalog declarations in the check");
	const byNamespace = new Map<string, Translation>(catalogs.map((catalog) => [catalog.namespace, catalog]));
	assert.equal(byNamespace.size, catalogs.length, "one German catalog per namespace");
	const missing: string[] = [];
	let total = 0;
	for (const source of Object.values(sources)) {
		const translated = byNamespace.get(source.namespace)?.messages ?? {};
		const english = source.translations[0]!.messages;
		for (const [key, value] of Object.entries(english)) {
			total++;
			const text = translated[key];
			if (!Object.hasOwn(translated, key) || typeof text !== typeof value || text === "")
				missing.push(`${source.namespace}.${key}`);
		}
		byNamespace.delete(source.namespace);
	}
	assert.deepEqual([...byNamespace.keys()], [], "German catalogs must name existing namespaces");
	assert.equal(missing.length, 0, `Untranslated German keys:\n${missing.join("\n")}`);
	console.log(`German: ${total} keys across ${Object.keys(sources).length} namespaces, 0 untranslated`);
});

it("contributes German catalog functions, including plurals and dates, through Translations", async () => {
	const host = createHost<P4Principal>({
		address: Server(),
		principal: { kind: "server" },
		onError: (error) => assert.fail(JSON.stringify(error)),
	});
	try {
		const loaded = await host.load(
			[
				{ name: "chord.translations", facet: translationsFacet() },
				{ name: "translations-de", facet: german },
				{
					name: "english",
					facet: defineFacet((_host, self) =>
						self.contribute(
							Translations,
							Object.values(sources).flatMap((source) => source.translations),
						),
					),
				},
			],
			context,
		);
		assert.deepEqual(loaded.failed, []);
		const index = (await host.registry(Translations, context)).value;
		assert.deepEqual(index.locales, ["de", "en"]);
		const language = createLanguage("de", index, (report) => assert.fail(JSON.stringify(report)));
		assert.equal(chrome.in(language)("language"), "Sprache");
		assert.equal(thingsPage.in(language)("days", 1), "1 Tag");
		assert.equal(thingsPage.in(language)("days", 3), "3 Tage");
		const at = new Date(2026, 10, 3, 14, 5).getTime();
		assert.equal(notes.in(language)("written", "Ada", at), "Ada · 03.11.2026, 14:05");
	} finally {
		await host.close(context);
	}
});
