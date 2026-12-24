// Tests of the `Translations` registry (decision "Messages and languages in the app kit" (2)): one catalog per
// namespace and locale, the first by plugin name winning and the other reported, `override: true` winning over a
// catalog without it; locales canonical, invalid ones reported and left out; every locale offered listed; served on a
// host by `translationsFacet`.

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

describe("each namespace's declaration (ERNDL-1320)", () => {
	const notes = defineMessages("notes", { en: { newNote: "New note" }, fr: { newNote: "Nouvelle note" } });
	const declaration = notes.translations[0]!.declaration!;

	it("rides on the first entry `defineMessages` makes and is kept whatever plugin sorts first", () => {
		const { index, conflicts } = compose({ "@a/pack": [fr("Note")], "@b/notes": notes.translations });
		expect(notes.translations.map(({ locale, declaration }) => [locale, declaration !== undefined])).toEqual([
			["en", true],
			["fr", false],
		]);
		expect(declaration.own.get("fr")).toBe(notes.translations[1]!.messages);
		expect(index.own.get("notes")).toEqual({ value: declaration, plugin: "@b/notes" });
		expect(index.catalogs.get("notes")?.get("fr")?.plugin).toBe("@a/pack");
		expect(conflicts.map(({ message }) => message)).toEqual(["notes in fr is contributed twice"]);
	});

	it("is marked once when one catalog object serves two locales, claiming nothing twice", () => {
		const english = { newNote: "New note" };
		const shared = defineMessages("notes", { en: english, "en-GB": english, de: { newNote: "Neue Notiz" } });
		const { index, conflicts } = compose({ "@a/notes": shared.translations });
		expect(
			shared.translations.filter(({ declaration }) => declaration !== undefined).map(({ locale }) => locale),
		).toEqual(["en"]);
		expect(index.own.get("notes")?.value.own.get("en-GB")).toBe(english);
		expect(conflicts).toEqual([]);
	});

	it("stays the plugin's under an override of a locale, also one in its own contribution", () => {
		const better: Translation = { namespace: "notes", locale: "en", messages: { newNote: "A note" }, override: true };
		const { index } = compose({
			"@a/better": [better],
			"@b/notes": [...notes.translations, { ...better, locale: "fr" }],
		});
		expect(index.catalogs.get("notes")?.get("en")?.value).toBe(better);
		expect(index.own.get("notes")?.value).toBe(declaration);
		expect(declaration.own.get("fr")).toBe(notes.translations[1]!.messages);
	});

	it("is the first by plugin name when two plugins give one, the other reported", () => {
		const again = defineMessages("notes", { de: { newNote: "Neue Notiz" } });
		const { index, conflicts } = compose({ "@a/notes": notes.translations, "@b/copy": again.translations });
		expect(index.own.get("notes")?.plugin).toBe("@a/notes");
		expect(conflicts).toEqual([
			{ message: "notes's declaration is contributed twice", plugins: ["@a/notes", "@b/copy"] },
		]);
	});

	it("is absent for a namespace only translations cover", () => {
		expect(compose({ "@a/pack": [fr("Note")] }).index.own.has("notes")).toBe(false);
	});

	it("is kept in one pass over a contribution of many namespaces", () => {
		const rows = Array.from(
			{ length: 64 },
			(_, n) => defineMessages(`bundle.${n}`, { en: { hi: "hi" } }).translations[0]!,
		);
		let visits = 0;
		const counted = new Proxy(rows, {
			get: (target, key, receiver) => {
				if (typeof key === "string" && /^\d+$/.test(key)) visits++;
				return Reflect.get(target, key, receiver);
			},
		});
		const index = composeTranslations([{ plugin: "@a/bundle", version: 1, value: counted }], { report: () => {} });
		expect([index.own.size, visits]).toEqual([64, 64]);
	});
});

describe("translationsFacet", () => {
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
