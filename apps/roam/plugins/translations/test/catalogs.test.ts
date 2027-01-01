// Every language's catalogs cover every key of the built-in plugins' catalogs and the base's, reporting all missing
// keys together rather than stopping at the first, and name no other namespace; every language has a title and
// description of each built-in plugin (`PluginTexts`) and names no other plugin; the sources list every catalog of the
// built-in plugins. The catalogs' functions in each language (plurals, dates, amounts) render through `Translations`; the server gets the sign-in texts alone.

import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	createLanguage,
	defineFacet,
	type PiRoamPrincipal,
	Server,
	type Translation,
	Translations,
	translationsFacet,
} from "@earendil-works/pi-roam/v1";
import { messages as backup } from "@earendil-works/pi-roam/v1/backup";
import { messages as docs } from "@earendil-works/pi-roam/v1/docs";
import { messages as search } from "@earendil-works/pi-roam/v1/search";
import { messages as signIn } from "@earendil-works/pi-roam/v1/sign-in";
import { messages as thingsPage } from "@earendil-works/pi-roam/v1/things";
import { messages as transcript } from "@earendil-works/pi-roam/v1/transcript";
import { PluginTexts, type PluginTextsEntry } from "@earendil-works/pi-roam/v1/web";
import { messages as chrome } from "@earendil-works/pi-roam/v1/web/chrome";
import { languages } from "../languages.ts";
import serverTranslations from "../server.ts";
import { sources, untranslated } from "../sources.ts";
import translations from "../web.ts";

for (const language of languages)
	describe(language.name, () => {
		it("translates every key of the built-in plugins and the base, and names no other namespace", () => {
			const byNamespace = new Map<string, Translation>(
				language.catalogs.map((catalog) => [catalog.namespace, catalog]),
			);
			assert.equal(byNamespace.size, language.catalogs.length, `one ${language.name} catalog per namespace`);
			for (const catalog of language.catalogs) assert.equal(catalog.locale, language.locale, catalog.namespace);
			for (const source of sources) byNamespace.delete(source.messages.namespace);
			assert.deepEqual([...byNamespace.keys()], [], `${language.name} catalogs must name existing namespaces`);
			const missing = untranslated(language.catalogs).map(
				({ source, key }) => `${source.messages.namespace}.${key}`,
			);
			assert.equal(missing.length, 0, `Untranslated ${language.name} keys:\n${missing.join("\n")}`);
		});

		it("gives every built-in plugin a title and description, and names no other plugin", () => {
			assert.equal(language.pluginTexts.locale, language.locale);
			assert.deepEqual(Object.keys(language.pluginTexts.plugins).sort(), builtInNames());
			for (const [name, words] of Object.entries(language.pluginTexts.plugins))
				assert.ok(
					words.title !== undefined &&
						words.title !== "" &&
						words.description !== undefined &&
						words.description !== "",
					name,
				);
		});
	});

/** Apple's own words on an iPhone for View More, Add to Home Screen, Open as Web App and Add, as iOS 26.5 shows them. */
const APPLE: Readonly<Record<string, readonly [string, string, string, string]>> = {
	en: ["View More", "Add to Home Screen", "Open as Web App", "Add"],
	de: ["Mehr anzeigen", "Zum Home-Bildschirm", "Als Web-App öffnen", "Hinzufügen"],
	es: ["Ver más", "Añadir a pantalla de inicio", "Abrir como app web", "Añadir"],
	fr: ["En voir plus", "Sur l’écran d’accueil", "Ouvrir comme app web", "Ajouter"],
	ja: ["表示を増やす", "ホーム画面に追加", "Webアプリとして開く", "追加"],
	ko: ["더 보기", "홈 화면에 추가", "웹 앱으로 열기", "추가"],
	"zh-Hans": ["查看更多", "添加到主屏幕", "作为网页App打开", "添加"],
	"zh-Hant": ["檢視較多", "加入主畫面", "打開為網頁App", "加入"],
};

it("names in every language what an iPhone's Share sheet shows, View More in the step that is read before it opens", () => {
	const shown = [signIn.translations[0]!, ...languages.flatMap(({ catalogs }) => catalogs)].filter(
		({ namespace }) => namespace === signIn.namespace,
	);
	assert.deepEqual(shown.map(({ locale }) => locale).sort(), Object.keys(APPLE).sort());
	for (const { locale, messages } of shown) {
		const [more, home, web, add] = APPLE[locale]!;
		const share = String(messages.homeShare);
		assert.match(share, /•••.*iOS 27.*≡/, locale);
		assert.ok(share.indexOf(more) > share.indexOf("≡"), `${locale}: ${share}`);
		assert.ok(String(messages.homeAdd).includes(home), `${locale}: ${messages.homeAdd}`);
		assert.ok(String(messages.homeConfirm).includes(web), `${locale}: ${messages.homeConfirm}`);
		assert.ok(String(messages.homeConfirm).replace(web, "").includes(add), `${locale}: ${messages.homeConfirm}`);
	}
});

it("lists every catalog of the built-in plugins among the sources", () => {
	const files = globSync("*/*messages.ts", { cwd: fileURLToPath(new URL("../..", import.meta.url)) });
	assert.deepEqual(
		sources
			.filter((source) => source.file.startsWith("plugins/"))
			.map((source) => source.file.slice("plugins/".length))
			.sort(),
		files.sort(),
		"include new catalog declarations in sources.ts",
	);
});

it("contributes each language's sign-in texts on the server, and no others", async () => {
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		onError: (error) => assert.fail(JSON.stringify(error)),
	});
	try {
		const facets = [
			{ name: "chord.translations", facet: translationsFacet<PiRoamPrincipal>() },
			{ name: "translations", facet: serverTranslations },
		];
		assert.deepEqual((await host.load(facets, context)).failed, []);
		const index = (await host.registry(Translations, context)).value;
		assert.deepEqual([...index.catalogs.keys()], ["pi.sign-in"]);
		assert.deepEqual(index.locales, languages.map((language) => language.locale).sort());
	} finally {
		await host.close(context);
	}
});

it("contributes the catalogs' functions in each language, plurals and dates among them, through Translations", async () => {
	const host = createHost<PiRoamPrincipal>({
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
				{ name: "translations", facet: translations },
				{
					name: "english",
					facet: defineFacet((_host, self) =>
						self.contribute(
							Translations,
							sources.flatMap((source) => source.messages.translations),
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
		assert.deepEqual(index.locales, [...languages.map((language) => language.locale), "en"].sort());
		const language = createLanguage("de", index, (report) => assert.fail(JSON.stringify(report)));
		assert.equal(chrome.in(language)("language"), "Sprache");
		assert.equal(docs.in(language)("kindTitle"), "Dokumentationswerkzeuge");
		assert.equal(search.in(language)("searchMessagesFor", "Plan"), "Nachrichten nach „Plan“ durchsuchen");
		assert.equal(thingsPage.in(language)("days", 1), "1 Tag");
		assert.equal(thingsPage.in(language)("days", 3), "3 Tage");
		const at = new Date(2026, 10, 3, 14, 5).getTime();
		assert.equal(backup.in(language)("since", at), "Seit 03.11.2026, 14:05");
		const t = transcript.in(language);
		assert.equal(t("costLessThan", 0.01), "<0,01\u00a0$");
		assert.equal(t("costCents", 12.4), "12,40\u00a0$");
		assert.equal(t("costDollars", 100.4), "100\u00a0$");
		assert.equal(t("costCompact", 1_234), "1,2\u00a0Tsd.\u00a0$");
		assert.equal(t("costFigureName", 0.031), "Kosten dieser Sitzung: 0,031\u00a0$");
		const ja = createLanguage("ja", index, (report) => assert.fail(JSON.stringify(report)));
		assert.equal(texts.get("ja")?.get("pi.markdown-documents")?.title, "Markdownドキュメント");
		assert.equal(chrome.in(ja)("language"), "言語");
		assert.equal(thingsPage.in(ja)("days", 1), "1日");
		assert.equal(thingsPage.in(ja)("days", 3), "3日");
		assert.equal(backup.in(ja)("since", at), "2026/11/03 14:05から");
		assert.equal(transcript.in(ja)("costCents", 12.4), "$12.40");
		assert.equal(transcript.in(ja)("costFigureName", 0.031), "このセッションのコスト：$0.031");
		const hans = createLanguage("zh-Hans", index, (report) => assert.fail(JSON.stringify(report)));
		const hant = createLanguage("zh-Hant", index, (report) => assert.fail(JSON.stringify(report)));
		assert.equal(texts.get("zh-Hans")?.get("pi.markdown-documents")?.title, "Markdown 文档");
		assert.equal(texts.get("zh-Hant")?.get("pi.markdown-documents")?.title, "Markdown 文件");
		assert.equal(chrome.in(hans)("language"), "语言");
		assert.equal(chrome.in(hant)("language"), "語言");
		assert.equal(thingsPage.in(hans)("days", 3), "3 天");
		assert.equal(backup.in(hans)("since", at), "自 2026年11月3日 14:05 起");
		assert.equal(backup.in(hant)("since", at), "自 2026年11月3日 下午2:05 起");
		const fr = createLanguage("fr", index, (report) => assert.fail(JSON.stringify(report)));
		assert.equal(chrome.in(fr)("language"), "Langue");
		assert.equal(thingsPage.in(fr)("days", 0), "0 jour");
		assert.equal(thingsPage.in(fr)("days", 3), "3 jours");
		assert.equal(backup.in(fr)("since", at), "Depuis le 3 nov. 2026, 14:05");
		assert.equal(transcript.in(fr)("costCents", 12.4), "12,40\u00a0$US");
		const ko = createLanguage("ko", index, (report) => assert.fail(JSON.stringify(report)));
		assert.equal(chrome.in(ko)("language"), "언어");
		assert.equal(thingsPage.in(ko)("days", 3), "3일");
		assert.equal(backup.in(ko)("since", at), "2026. 11. 3. 오후 2:05부터");
		const es = createLanguage("es", index, (report) => assert.fail(JSON.stringify(report)));
		assert.equal(chrome.in(es)("language"), "Idioma");
		assert.equal(thingsPage.in(es)("days", 1), "1 día");
		assert.equal(thingsPage.in(es)("days", 3), "3 días");
		assert.equal(backup.in(es)("since", at), "Desde el 3 nov 2026, 14:05");
		assert.equal(transcript.in(es)("costCents", 12.4), "12,40\u00a0US$");
	} finally {
		await host.close(context);
	}
});

/** The names of the built-in plugins, from their manifests. */
function builtInNames(): string[] {
	return globSync("*/plugin.json", { cwd: fileURLToPath(new URL("../..", import.meta.url)) })
		.map(
			(file) =>
				(JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), "utf8")) as { name: string }).name,
		)
		.sort();
}
