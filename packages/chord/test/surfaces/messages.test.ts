// Tests of messages in code (decision "Messages and languages in the app kit" (1), (4)): `defineMessages` types every
// other catalog by the first (type errors for a missing, unknown or wrongly typed key) and checks its declaration; `t`
// renders down a language's chain (the host's catalog first, then the plugin's own, then the first catalog), reporting
// fallbacks; a contributed message that throws is reported and skipped; `t.message` builds typed data and `t.render`
// renders it, a foreign namespace or an unknown key showing the key; `renderMessage` renders a message of any namespace
// with the same lookup over the host's catalogs (ERNDL-1320); `t.reading` renders in the language it reads at each call.

import { describe, expect, it } from "vitest";
import {
	createLanguage,
	defineMessages,
	formatNumber,
	formatTime,
	type MessageData,
	type MessageSchema,
	type MessagesOf,
	type MessagesReport,
	renderMessage,
	type Static,
	type Translation,
} from "../../src/index.ts";
import { composeTranslations } from "../../src/surfaces/translations.ts";

const notes = defineMessages("notes", {
	en: {
		newNote: "New note",
		empty: "No notes yet",
		count: (n: number) => (n === 1 ? "1 note" : `${formatNumber(n)} notes`),
		saved: (title: string, at: string) => `Saved "${title}" at ${at}`,
		when: (at: Date) => at.toISOString(),
	},
	de: {
		newNote: "Neue Notiz",
		empty: "Noch keine Notizen",
		count: (n) => (n === 1 ? "1 Notiz" : `${formatNumber(n)} Notizen`),
		saved: (title, at) => `„${title}“ um ${at} gespeichert`,
		when: (at) => at.toISOString(),
	},
	pt: { newNote: "Nova nota", empty: "Sem notas", count: (n) => `${n} notas`, saved: (t) => t, when: (at) => `${at}` },
});

const other = defineMessages("other", { en: { hello: "Hello" } });

/** A language for `locale` with the contributed `translations`, its reports collected in `reports`. */
function language(locale: string, translations: readonly Translation[] = [], reports: MessagesReport[] = []) {
	const index = composeTranslations([{ plugin: "@test/fr", version: 1, value: translations }], { report: () => {} });
	return createLanguage(locale, index, (report) => reports.push(report));
}

describe("defineMessages", () => {
	it("types every catalog by the first", () => {
		defineMessages("typed", {
			en: { a: "A", b: (n: number) => `${n}`, c: "C" },
			// @ts-expect-error a catalog without a key of the first
			de: { a: "A", b: (n) => `${n}` },
		});
		defineMessages("typed", {
			en: { a: "A", b: (n: number) => `${n}` },
			// @ts-expect-error a key's argument of another type
			de: { a: "A", b: (n: string) => n },
		});
		defineMessages("typed", {
			en: { a: "A" },
			// @ts-expect-error a key the first does not have
			de: { a: "A", c: "C" },
		});
		// Type checks only: never called.
		const calls = () => {
			// @ts-expect-error a wrong argument
			notes("count", "3");
			// @ts-expect-error an unknown key
			notes("svaed");
			// @ts-expect-error a missing argument
			notes("saved", "Plan");
		};
		const fr: MessagesOf<typeof notes> = {
			newNote: "Nouvelle note",
			empty: "Aucune note",
			count: (n) => `${n} notes`,
			saved: (title, at) => `« ${title} » ${at}`,
			when: (at) => at.toISOString(),
		};
		// @ts-expect-error a translation's type has every key
		const partial: MessagesOf<typeof notes> = { newNote: "Nouvelle note" };
		expect([fr.newNote, partial.newNote, typeof calls]).toEqual(["Nouvelle note", "Nouvelle note", "function"]);
	});

	it("refuses a namespace that is no name and a catalog key that is no language tag", () => {
		expect(() => defineMessages("Notes!", { en: { a: "A" } })).toThrow(/namespace/);
		expect(() => defineMessages("notes", { "not a tag": { a: "A" } })).toThrow(/no language tag/);
		expect(() => defineMessages("notes", {})).toThrow(/needs a catalog/);
	});

	it("lists its catalogs as contributions, by canonical locale", () => {
		const regional = defineMessages("regional", { en: { a: "A" }, "pt-br": { a: "Á" } });
		expect(regional.translations.map(({ namespace, locale }) => `${namespace} ${locale}`)).toEqual([
			"regional en",
			"regional pt-BR",
		]);
	});
});

describe("rendering in a language", () => {
	it("renders the first catalog outside a language", () => {
		expect(notes("count", 2)).toBe("2 notes");
		expect(notes.in(undefined)("newNote")).toBe("New note");
	});

	it("renders the plugin's own catalog of the language, values and functions", () => {
		const de = notes.in(language("de"));
		expect(de("newNote")).toBe("Neue Notiz");
		expect(de("count", 1234)).toBe("1.234 Notizen");
	});

	it("prefers the host's contributed catalog, falling back key by key down the chain, reported", () => {
		const reports: MessagesReport[] = [];
		const brazil = language(
			"pt-BR",
			[{ namespace: "notes", locale: "pt-BR", messages: { newNote: "Nova anotação" } }],
			reports,
		);
		const t = notes.in(brazil);
		expect(t("newNote")).toBe("Nova anotação");
		expect(t("empty")).toBe("Sem notas");
		expect(reports).toEqual([{ kind: "fallback", namespace: "notes", locale: "pt-BR", key: "empty", used: "pt" }]);
	});

	it("takes a key a partial contributed catalog lacks from the plugin's own of the same locale", () => {
		const reports: MessagesReport[] = [];
		const better = [
			{ namespace: "notes", locale: "de", messages: { newNote: "Neue Notiz!" }, override: true as const },
		];
		const t = notes.in(language("de", better, reports));
		expect([t("newNote"), t("empty")]).toEqual(["Neue Notiz!", "Noch keine Notizen"]);
		expect(reports).toEqual([]);
	});

	it("falls back to the first catalog when no catalog of the chain has the key", () => {
		const reports: MessagesReport[] = [];
		expect(notes.in(language("ja", [], reports))("newNote")).toBe("New note");
		expect(reports).toEqual([
			{ kind: "fallback", namespace: "notes", locale: "ja", key: "newNote", used: undefined },
		]);
	});

	it("reports a contributed message that throws and goes on (here: the plugin's own catalog)", () => {
		const reports: MessagesReport[] = [];
		const error = new Error("broken translation");
		const messages = {
			count: () => {
				throw error;
			},
		};
		const t = notes.in(language("de", [{ namespace: "notes", locale: "de", messages, override: true }], reports));
		expect(t("count", 2)).toBe("2 Notizen");
		expect(reports[0]).toEqual({
			kind: "failed",
			namespace: "notes",
			locale: "de",
			key: "count",
			plugin: "@test/fr",
			error,
		});
	});

	it("renders in the language a reader gives at each call (`reading`): `t` and `t.render`", () => {
		let current: ReturnType<typeof language> | undefined;
		const t = notes.reading(() => current);
		expect(t("newNote")).toBe("New note");
		current = language("de");
		expect([t("newNote"), t.render(notes.message("count", 2))]).toEqual(["Neue Notiz", "2 Notizen"]);
	});

	it("renders a plain `t` inside a message function in the language under way", () => {
		const outer = defineMessages("outer", {
			en: { line: (n: number) => `${notes("count", n)}!` },
			de: { line: (n) => `${notes("count", n)}!` },
		});
		expect(outer.in(language("de"))("line", 2)).toBe("2 Notizen!");
		expect(outer("line", 2)).toBe("2 notes!");
	});
});

describe("messages as data", () => {
	it("builds typed data for the keys whose arguments are data", () => {
		const saved = notes.message("saved", "Plan", "2026-11-03T10:00:00Z");
		expect(saved).toEqual({ namespace: "notes", key: "saved", params: ["Plan", "2026-11-03T10:00:00Z"] });
		const key: "saved" = saved.key;
		// @ts-expect-error a `Date` is no data: it would not cross a link
		notes.message("when", new Date());
		// @ts-expect-error a wrong argument
		notes.message("count", "2");
		expect(key).toBe("saved");
	});

	it("renders a message in the viewer's language", () => {
		const saved = notes.message("saved", "Plan", "10:00");
		expect(notes.in(language("de")).render(saved)).toBe("„Plan“ um 10:00 gespeichert");
		expect(notes.render(saved)).toBe('Saved "Plan" at 10:00');
		// @ts-expect-error a message of another namespace
		notes.render(other.message("hello"));
	});

	it("shows the key of a foreign or unknown message from a link, reported", () => {
		const reports: MessagesReport[] = [];
		const t = notes.in(language("de", [], reports));
		const foreign: Static<typeof MessageSchema> = { namespace: "other", key: "hello", params: [] };
		const unknown: MessageData = { namespace: "notes", key: "renamed", params: [] };
		expect(t.render(foreign)).toBe("hello");
		expect(t.render(unknown)).toBe("renamed");
		expect(reports).toEqual([
			{ kind: "unknown", namespace: "other", key: "hello", expected: "notes" },
			{ kind: "unknown", namespace: "notes", key: "renamed", expected: "notes" },
		]);
	});

	it("shows the key of a message whose params do not fit, reported", () => {
		const reports: MessagesReport[] = [];
		const wrong: MessageData = { namespace: "notes", key: "when", params: ["not a date"] };
		expect(notes.in(language("de", [], reports)).render(wrong)).toBe("when");
		expect(reports[0]).toMatchObject({ kind: "failed", namespace: "notes", key: "when", plugin: undefined });
	});
});

describe("a message of any namespace (renderMessage)", () => {
	/** Notes' time format, declared once: `formatTime` keeps one formatter per language and options object. */
	const WRITTEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" };
	const stamped = defineMessages("stamped", {
		en: {
			written: (author: string, at: number) => `${author} · ${formatTime(at, WRITTEN)}`,
			title: "Notes",
			body: "Body",
		},
		de: {
			written: (author, at) => `${author} · ${formatTime(at, WRITTEN)}`,
			title: "Notizen",
			body: "Inhalt",
		},
	});
	const at = Date.UTC(2026, 10, 3, 14, 5);

	/** A page's language over what `contributions` (by plugin, in plugin-name order) contribute, its reports collected. */
	function page(
		locale: string,
		contributions: Record<string, readonly Translation[]>,
		reports: MessagesReport[] = [],
	) {
		const table = Object.entries(contributions).map(([plugin, value]) => ({ plugin, version: 1, value }));
		return createLanguage(locale, composeTranslations(table, { report: () => {} }), (each) => reports.push(each));
	}

	it("renders as the plugin's own `t` does, its functions in the reader's language", () => {
		const de = page("de", { "@test/stamped": stamped.translations });
		const written = stamped.message("written", "Ada", at);
		expect(renderMessage(written, de)).toBe("Ada · 03.11.2026, 14:05");
		expect(renderMessage(written, de)).toBe(stamped.in(de).render(written));
		expect(renderMessage(written, page("en", { "@test/stamped": stamped.translations }))).toBe(
			"Ada · Nov 3, 2026, 2:05 PM",
		);
	});

	it("falls back down the chain to the first catalog, never to a pack that sorts first, reported", () => {
		const reports: MessagesReport[] = [];
		const french: Translation = { namespace: "stamped", locale: "fr", messages: { title: "Notes (fr)" } };
		const partial: Translation = { namespace: "stamped", locale: "de-AT", messages: {} };
		const austria = page("de-AT", { "@a/fr": [french, partial], "@b/stamped": stamped.translations }, reports);
		expect(renderMessage(stamped.message("title"), austria)).toBe("Notizen");
		const japan = page("ja", { "@a/fr": [french], "@b/stamped": stamped.translations }, reports);
		expect(renderMessage(stamped.message("title"), japan)).toBe("Notes");
		expect(reports).toEqual([
			{ kind: "fallback", namespace: "stamped", locale: "de-AT", key: "title", used: "de" },
			{ kind: "fallback", namespace: "stamped", locale: "ja", key: "title", used: undefined },
		]);
	});

	it("reports a contributed message that throws and goes on down the chain, as `t` does", () => {
		const reports: MessagesReport[] = [];
		const error = new Error("broken pack");
		const pack: Translation = {
			namespace: "stamped",
			locale: "de",
			messages: {
				title: () => {
					throw error;
				},
			},
			override: true,
		};
		const de = page("de", { "@a/pack": [pack], "@b/stamped": stamped.translations }, reports);
		const title = stamped.message("title");
		expect(renderMessage(title, de)).toBe("Notizen");
		expect(stamped.in(de).render(title)).toBe("Notizen");
		const failed = { kind: "failed", namespace: "stamped", locale: "de", key: "title", plugin: "@a/pack", error };
		expect(reports).toEqual([failed, failed]);
	});

	it("takes a key a partial override lacks from the plugin's own catalog of the locale, as `t` does", () => {
		const reports: MessagesReport[] = [];
		const pack: Translation = { namespace: "stamped", locale: "de", messages: { title: "Notizen!" }, override: true };
		const de = page("de", { "@a/pack": [pack], "@b/stamped": stamped.translations }, reports);
		const both = [stamped.message("title"), stamped.message("written", "Ada", at)];
		expect(both.map((message) => renderMessage(message, de))).toEqual(["Notizen!", "Ada · 03.11.2026, 14:05"]);
		expect(both.map((message) => stamped.in(de).render(message))).toEqual(["Notizen!", "Ada · 03.11.2026, 14:05"]);
		expect(reports).toEqual([]);
	});

	it("keeps the plugin's own catalogs under an override in its own contribution, as `t` does", () => {
		const reports: MessagesReport[] = [];
		const error = new Error("broken override");
		const override: Translation = {
			namespace: "stamped",
			locale: "de",
			override: true,
			messages: {
				title: "Override",
				written: () => {
					throw error;
				},
			},
		};
		const de = page("de", { "@test/stamped": [...stamped.translations, override] }, reports);
		const shown = [stamped.message("title"), stamped.message("body"), stamped.message("written", "Ada", at)];
		const expected = ["Override", "Inhalt", "Ada · 03.11.2026, 14:05"];
		expect(shown.map((message) => renderMessage(message, de))).toEqual(expected);
		expect(shown.map((message) => stamped.in(de).render(message))).toEqual(expected);
		const failed = {
			kind: "failed",
			namespace: "stamped",
			locale: "de",
			key: "written",
			plugin: "@test/stamped",
			error,
		};
		expect(reports).toEqual([failed, failed]);
	});

	it("shows the key where the message's plugin contributes nothing, while its own `t` renders it", () => {
		const reports: MessagesReport[] = [];
		const access = defineMessages("access", { en: { denied: "No access" }, de: { denied: "Kein Zugriff" } });
		const de = page("de", { "@test/stamped": stamped.translations }, reports);
		const denied = access.message("denied");
		expect(access.in(de).render(denied)).toBe("Kein Zugriff");
		expect(renderMessage(denied, de)).toBe("denied");
		expect(reports).toEqual([{ kind: "unknown", namespace: "access", key: "denied", expected: "access" }]);
	});

	it("reads own keys only: an inherited name is an unknown key", () => {
		const reports: MessagesReport[] = [];
		const en = page("en", { "@test/stamped": stamped.translations }, reports);
		expect(renderMessage({ namespace: "stamped", key: "constructor", params: [] }, en)).toBe("constructor");
		expect(reports).toEqual([{ kind: "unknown", namespace: "stamped", key: "constructor", expected: "stamped" }]);
	});

	it("shows the key of a namespace with no first catalog here, an unknown key and params that are no list", () => {
		const reports: MessagesReport[] = [];
		const onlyPack: Translation = { namespace: "absent", locale: "de", messages: { hello: "Hallo" } };
		const de = page("de", { "@a/pack": [onlyPack], "@b/stamped": stamped.translations }, reports);
		const wrong = { namespace: "stamped", key: "title", params: "no list" } as unknown as MessageData;
		expect(renderMessage({ namespace: "absent", key: "hello", params: [] }, de)).toBe("hello");
		expect(renderMessage({ namespace: "stamped", key: "renamed", params: [] }, de)).toBe("renamed");
		expect(renderMessage(wrong, de)).toBe("title");
		expect(reports.map(({ kind, namespace, key }) => `${kind} ${namespace} ${key}`)).toEqual([
			"unknown absent hello",
			"unknown stamped renamed",
			"unknown stamped title",
		]);
	});

	it("shows the key of a first catalog's message that throws, reported, as `t` does", () => {
		const reports: MessagesReport[] = [];
		const throwing = defineMessages("throwing", {
			en: {
				count: (): string => {
					throw new Error("bad");
				},
			},
		});
		const en = page("en", { "@test/throwing": throwing.translations }, reports);
		expect(renderMessage(throwing.message("count"), en)).toBe("count");
		expect(throwing.in(en).render(throwing.message("count"))).toBe("count");
		// Each render: the host's catalog (the plugin's own, contributed) reported, then the first catalog's throw.
		const plugins = reports.map((each) => (each.kind === "failed" ? each.plugin : each.kind));
		expect(plugins).toEqual(["@test/throwing", undefined, "@test/throwing", undefined]);
	});
});
