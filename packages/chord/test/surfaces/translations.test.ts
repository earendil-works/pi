// Tests of the `Translations` registry (decision "Messages and languages in the app kit" (2)): one catalog per
// namespace and locale, the first by plugin name winning and the other reported, `override: true` winning over a
// catalog without it; locales canonical, invalid ones reported and left out; every locale offered listed; served on a
// host by the kit's facet.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import {
	createHost,
	defineFacet,
	defineMessages,
	type RegistryConflict,
	type Translation,
	Translations,
	translationsFacet,
} from "../../src/index.ts";
import { composeTranslations } from "../../src/surfaces/translations.ts";

const fr = (word: string, override?: true): Translation => ({
	namespace: "notes",
	locale: "fr",
	messages: { newNote: word },
	...(override === undefined ? {} : { override }),
});

/** The index of `contributions` (by plugin, in plugin-name order) and its reported conflicts. */
function compose(contributions: Record<string, readonly Translation[]>) {
	const conflicts: RegistryConflict[] = [];
	const table = Object.entries(contributions).map(([plugin, value]) => ({ plugin, version: 1, value }));
	const index = composeTranslations(table, { report: (conflict) => conflicts.push(conflict) });
	const word = (namespace: string, locale: string) =>
		index.catalogs.get(namespace)?.get(locale)?.value.messages.newNote;
	return { index, conflicts, word };
}

describe("composing translations", () => {
	it("keeps the first by plugin name for a namespace and locale, reporting the other", () => {
		const { word, conflicts } = compose({ "@a/fr": [fr("Nouvelle note")], "@b/fr": [fr("Note neuve")] });
		expect(word("notes", "fr")).toBe("Nouvelle note");
		expect(conflicts).toEqual([{ message: "notes in fr is contributed twice", plugins: ["@a/fr", "@b/fr"] }]);
	});

	it("lets `override: true` win over a catalog without it, unreported", () => {
		const { word, conflicts } = compose({ "@a/notes": [fr("Note")], "@b/better": [fr("Nouvelle note", true)] });
		expect(word("notes", "fr")).toBe("Nouvelle note");
		expect(conflicts).toEqual([]);
	});

	it("reports two overrides, the first by plugin name winning", () => {
		const { word, conflicts } = compose({ "@a/x": [fr("A", true)], "@b/y": [fr("B", true)] });
		expect(word("notes", "fr")).toBe("A");
		expect(conflicts.map(({ plugins }) => plugins)).toEqual([["@a/x", "@b/y"]]);
	});

	it("keys catalogs by canonical locale, leaves invalid ones out reported, lists the locales offered", () => {
		const { index, word, conflicts } = compose({
			"@a/notes": defineMessages("notes", { en: { newNote: "New note" }, "pt-br": { newNote: "Nova nota" } })
				.translations,
			"@b/bad": [{ namespace: "notes", locale: "not a tag", messages: {} }],
		});
		expect(word("notes", "pt-BR")).toBe("Nova nota");
		expect(index.locales).toEqual(["en", "pt-BR"]);
		expect(conflicts).toEqual([{ message: '"not a tag" is no locale (notes)', plugins: ["@b/bad"] }]);
	});
});

describe("each namespace's own catalogs (ERNDL-1320)", () => {
	const notes = defineMessages("notes", { en: { newNote: "New note" }, fr: { newNote: "Nouvelle note" } });

	it("are the contribution whose first catalog `defineMessages` marks, whatever plugin sorts first", () => {
		const { index, conflicts } = compose({ "@a/pack": [fr("Note")], "@b/notes": notes.translations });
		expect(notes.translations.map(({ locale, first }) => [locale, first])).toEqual([
			["en", true],
			["fr", undefined],
		]);
		const own = index.own.get("notes");
		expect(own?.plugin).toBe("@b/notes");
		expect(own?.first).toBe(notes.translations[0]!.messages);
		expect([...(own?.locales ?? [])]).toEqual([
			["en", notes.translations[0]!.messages],
			["fr", notes.translations[1]!.messages],
		]);
		expect(index.catalogs.get("notes")?.get("fr")?.plugin).toBe("@a/pack");
		expect(conflicts.map(({ message }) => message)).toEqual(["notes in fr is contributed twice"]);
	});

	it("stay the plugin's under an override of their locale", () => {
		const better: Translation = { namespace: "notes", locale: "en", messages: { newNote: "A note" }, override: true };
		const { index } = compose({ "@a/better": [better], "@b/notes": notes.translations });
		expect(index.catalogs.get("notes")?.get("en")?.value).toBe(better);
		expect(index.own.get("notes")?.locales.get("en")).toBe(notes.translations[0]!.messages);
	});

	it("keep only the namespace's catalogs of the contribution, by canonical locale", () => {
		const regional = defineMessages("notes", { "pt-br": { newNote: "Nova nota" } });
		const { index } = compose({
			"@a/app": [...regional.translations, ...defineMessages("app", { en: { a: "A" } }).translations],
		});
		expect([...(index.own.get("notes")?.locales.keys() ?? [])]).toEqual(["pt-BR"]);
		expect([...(index.own.get("app")?.locales.keys() ?? [])]).toEqual(["en"]);
	});

	it("are the first by plugin name when two mark a first catalog, the other reported", () => {
		const again = defineMessages("notes", { de: { newNote: "Neue Notiz" } });
		const { index, conflicts } = compose({ "@a/notes": notes.translations, "@b/copy": again.translations });
		expect(index.own.get("notes")?.plugin).toBe("@a/notes");
		expect(conflicts).toEqual([
			{ message: "notes's first catalog is contributed twice", plugins: ["@a/notes", "@b/copy"] },
		]);
	});

	it("are absent for a namespace only translations cover", () => {
		expect(compose({ "@a/pack": [fr("Note")] }).index.own.has("notes")).toBe(false);
	});
});

describe("the kit's facet", () => {
	it("serves the registry on a host, composing its plugins' contributions", async () => {
		const host = createHost({ onError: () => {} });
		await host.load(
			[
				{ name: "chord.translations", facet: translationsFacet() },
				{
					name: "@test/fr",
					facet: defineFacet((_host, self) => self.contribute(Translations, [fr("Nouvelle note")])),
				},
			],
			context,
		);
		const value = await host.registry(Translations, context);
		expect(value.value.locales).toEqual(["fr"]);
		await host.close(context);
	});
});
