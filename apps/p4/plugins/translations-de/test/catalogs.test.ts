// Every built-in plugin catalog and the base's are covered; report all missing keys together rather than stopping at
// the first. Every built-in plugin's manifest has a German title and description (`PluginTexts`), and no entry names
// a plugin no built-in is.

import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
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
	thingsMessages as things,
	translationsFacet,
} from "@earendil-works/p4/v1";
import { messages as agentToAgent } from "@earendil-works/p4/v1/agent-to-agent";
import { messages as auth } from "@earendil-works/p4/v1/auth";
import { messages as backup } from "@earendil-works/p4/v1/backup";
import { messages as canvas } from "@earendil-works/p4/v1/canvas";
import { messages as coding } from "@earendil-works/p4/v1/coding";
import { messages as commands } from "@earendil-works/p4/v1/commands";
import { messages as contextTools } from "@earendil-works/p4/v1/context";
import { messages as control } from "@earendil-works/p4/v1/control";
import { messages as debug } from "@earendil-works/p4/v1/debug";
import { messages as docs } from "@earendil-works/p4/v1/docs";
import { messages as environments } from "@earendil-works/p4/v1/environments";
import { messages as files } from "@earendil-works/p4/v1/files";
import { messages as git } from "@earendil-works/p4/v1/git";
import { messages as harness } from "@earendil-works/p4/v1/harness";
import { messages as home } from "@earendil-works/p4/v1/home";
import { messages as htmlWidgets } from "@earendil-works/p4/v1/html-widgets";
import { messages as documents } from "@earendil-works/p4/v1/markdown-documents";
import { messages as mcp } from "@earendil-works/p4/v1/mcp";
import { messages as mentions } from "@earendil-works/p4/v1/mentions";
import { messages as modelTools } from "@earendil-works/p4/v1/model-tools";
import { messages as onboarding } from "@earendil-works/p4/v1/onboarding";
import { messages as ports } from "@earendil-works/p4/v1/ports";
import { messages as preferences } from "@earendil-works/p4/v1/preferences";
import { messages as prompt } from "@earendil-works/p4/v1/prompt";
import { messages as providers } from "@earendil-works/p4/v1/providers";
import { messages as publicAddress } from "@earendil-works/p4/v1/public-address";
import { messages as radius } from "@earendil-works/p4/v1/radius";
import { messages as search } from "@earendil-works/p4/v1/search";
import { messages as secrets } from "@earendil-works/p4/v1/secrets";
import { messages as sessions } from "@earendil-works/p4/v1/sessions";
import { messages as signIn } from "@earendil-works/p4/v1/sign-in";
import { messages as ssh } from "@earendil-works/p4/v1/ssh";
import { messages as subagents } from "@earendil-works/p4/v1/subagents";
import { messages as terminals } from "@earendil-works/p4/v1/terminals";
import { messages as thingsPage } from "@earendil-works/p4/v1/things";
import { messages as tools } from "@earendil-works/p4/v1/tools";
import { messages as transcript } from "@earendil-works/p4/v1/transcript";
import { messages as vcs } from "@earendil-works/p4/v1/vcs";
import { PluginTexts, type PluginTextsEntry } from "@earendil-works/p4/v1/web";
import { messages as chrome } from "@earendil-works/p4/v1/web/chrome";
import { messages as layout } from "@earendil-works/p4/v1/web/layout";
import { pluginTexts } from "../catalogs/plugins.ts";
import { catalogs } from "../catalogs.ts";
import german from "../web.ts";

/** The built-in plugins' catalogs, by file under `plugins/`. */
const pluginSources: Record<string, Messages<string, Catalog>> = {
	"agent-to-agent/messages.ts": agentToAgent,
	"auth/messages.ts": auth,
	"backup/messages.ts": backup,
	"canvas/messages.ts": canvas,
	"chrome/messages.ts": chrome,
	"coding/messages.ts": coding,
	"commands/messages.ts": commands,
	"context/messages.ts": contextTools,
	"control/messages.ts": control,
	"debug/messages.ts": debug,
	"docs/messages.ts": docs,
	"markdown-documents/messages.ts": documents,
	"environments/messages.ts": environments,
	"files/messages.ts": files,
	"git/messages.ts": git,
	"harness/messages.ts": harness,
	"home/messages.ts": home,
	"layout/messages.ts": layout,
	"mcp/messages.ts": mcp,
	"mentions/messages.ts": mentions,
	"model-tools/messages.ts": modelTools,
	"onboarding/messages.ts": onboarding,
	"html-widgets/messages.ts": htmlWidgets,
	"ports/messages.ts": ports,
	"preferences/messages.ts": preferences,
	"prompt/messages.ts": prompt,
	"public-address/messages.ts": publicAddress,
	"providers/messages.ts": providers,
	"radius/messages.ts": radius,
	"search/messages.ts": search,
	"secrets/messages.ts": secrets,
	"sessions/messages.ts": sessions,
	"sign-in/messages.ts": signIn,
	"ssh/messages.ts": ssh,
	"subagents/messages.ts": subagents,
	"terminals/messages.ts": terminals,
	"tools/messages.ts": tools,
	"transcript/messages.ts": transcript,
	"vcs/messages.ts": vcs,
	"things/page-messages.ts": thingsPage,
};

/** Every catalog the German one covers: the plugins' and the base's own (the things layer's). */
const sources: Record<string, Messages<string, Catalog>> = { ...pluginSources, "src/things/messages.ts": things };

it("lists every untranslated German key of the built-in plugins", () => {
	const files = globSync("*/*messages.ts", { cwd: fileURLToPath(new URL("../..", import.meta.url)) });
	assert.deepEqual(Object.keys(pluginSources).sort(), files.sort(), "include new catalog declarations in the check");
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
				{
					// The page's things layer serves the plugins' texts; here the entries are taken as given.
					name: "plugin-texts",
					facet: defineFacet((host) =>
						host.serve(PluginTexts, {
							compose: (table) =>
								new Map(
									table.flatMap(({ value }) =>
										value.map((entry: PluginTextsEntry) => [
											entry.locale,
											new Map(Object.entries(entry.plugins)),
										]),
									),
								),
						}),
					),
				},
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
		const texts = (await host.registry(PluginTexts, context)).value;
		assert.equal(texts.get("de")?.get("pi.markdown-documents")?.title, "Markdown-Dokumente");
		const index = (await host.registry(Translations, context)).value;
		assert.deepEqual(index.locales, ["de", "en"]);
		const language = createLanguage("de", index, (report) => assert.fail(JSON.stringify(report)));
		assert.equal(chrome.in(language)("language"), "Sprache");
		assert.equal(docs.in(language)("kindTitle"), "Dokumentation");
		assert.equal(search.in(language)("searchMessagesFor", "Plan"), "Nachrichten nach „Plan“ durchsuchen");
		assert.equal(thingsPage.in(language)("days", 1), "1 Tag");
		assert.equal(thingsPage.in(language)("days", 3), "3 Tage");
		const at = new Date(2026, 10, 3, 14, 5).getTime();
		assert.equal(backup.in(language)("since", at), "Seit 03.11.2026, 14:05");
		const t = transcript.in(language);
		assert.equal(t("costLessThan", 0.01), "<0,01\u00a0$");
		assert.equal(t("costCents", 12.4), "12,40\u00a0$");
		assert.equal(t("costDollars", 100.4), "100\u00a0$");
		assert.equal(t("costCompact", 1_234), "1234\u00a0$");
		assert.equal(t("costFigureName", 0.031), "Kosten dieser Unterhaltung: 0,031\u00a0$");
	} finally {
		await host.close(context);
	}
});

it("gives every built-in plugin a German title and description, and names no other plugin", () => {
	const manifests = globSync("*/plugin.json", { cwd: fileURLToPath(new URL("../..", import.meta.url)) });
	const names = manifests
		.map(
			(file) =>
				(JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), "utf8")) as { name: string }).name,
		)
		.sort();
	assert.deepEqual(Object.keys(pluginTexts.plugins).sort(), names);
	for (const [name, words] of Object.entries(pluginTexts.plugins))
		assert.ok(
			words.title !== undefined && words.title !== "" && words.description !== undefined && words.description !== "",
			name,
		);
});
