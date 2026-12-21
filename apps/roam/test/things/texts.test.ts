// Messages as the person reads them (`texts.ts`, decision 65): a message of any plugin rendered as its plugin renders
// it (Chord's `renderMessage`) in the reader's language: along the language's chain key by key (a contributed catalog
// may be partial), then the plugin's own first catalog, a function message with its params and its time in that
// language; a key no catalog has (an object's own property names among them) as itself, reported; a contributed
// message that throws reported and passed over; the key itself before the page follows a language. And the message
// read off an error from the server (a trust boundary): only `details.message` of a message's shape. In a browser, on
// the hooks probe (`hooks-world.ts`, skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`): `useMessageText`
// renders down the page language's chain, then the namespace's first catalog, and `useErrorText` a failure's message,
// else its text; both answer one function per language (a render keeps it, a language change gives a new one).

import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	createLanguage,
	defineFacet,
	formatTime,
	type Language,
	type MessageData,
	type MessagesReport,
	type PiRoamPrincipal,
	plugin,
	Server,
	type TranslationIndex,
	Translations,
	translationsFacet,
} from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { messageOf } from "@earendil-works/pi-roam/v1/web";
import { messageText } from "../../src/things/texts.ts";

import { closeChecked, type HooksWorld, hooksWorld, takeMessageReports } from "../hooks-world.ts";

/** How `written` shows a time: one options object, so Chord keeps one formatter for it per reader's language. */
const WRITTEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** A plugin's own catalog: plain messages and a function message with a time. */
const messages = plugin("roam-test-texts").messages({
	en: {
		tickRead: "Read",
		tickWrite: "Write",
		order: "Order",
		written: (author: string, at: number) => `${author} · ${formatTime(at, WRITTEN)}`,
	},
});

const message = (key: string, ...params: MessageData["params"]): MessageData => ({
	namespace: messages.namespace,
	key,
	params,
});

/** The plugin's own catalogs, and translations another plugin contributes (partial; one message throws). */
const host = createHost<PiRoamPrincipal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
let index: TranslationIndex;

before(async () => {
	const translator = defineFacet((_host, self) =>
		self.contribute(Translations, [
			{ namespace: messages.namespace, locale: "pt", messages: { tickRead: "Ler", tickWrite: "Escrever" } },
			{ namespace: messages.namespace, locale: "pt-BR", messages: { tickRead: "Leitura" } },
			{
				namespace: messages.namespace,
				locale: "de",
				messages: {
					tickRead: "Lesen",
					tickWrite: () => {
						throw new Error("a broken translation");
					},
				},
			},
		]),
	);
	await host.load(
		[
			{ name: "chord.translations", facet: translationsFacet() },
			{ name: "own", facet: defineFacet((_host, self) => self.contribute(Translations, messages.translations)) },
			{ name: "translator", facet: translator },
		],
		context,
	);
	index = (await host.registry(Translations, context)).value;
});

after(() => host.close(context));

/** A language of `locale` over the index, its reports kept in `reports`. */
function language(locale: string, reports: MessagesReport[] = []): Language {
	return createLanguage(locale, index, (report) => reports.push(report));
}

describe("a message's text", () => {
	it("is read along the language's chain, key by key, then the plugin's first catalog", () => {
		const brazil = language("pt-BR");
		assert.equal(messageText(message("tickRead"), brazil), "Leitura");
		// pt-BR lacks it: pt has it.
		assert.equal(messageText(message("tickWrite"), brazil), "Escrever");
		// Neither has it: the plugin's first catalog.
		assert.equal(messageText(message("order"), brazil), "Order");
	});

	it("renders a function message with its params, its time in the reader's language (Astra)", () => {
		const at = new Date(2026, 10, 3, 14, 5).getTime();
		assert.equal(messageText(message("written", "Ada", at), language("de")), "Ada · 03.11.2026, 14:05");
		assert.equal(messageText(message("written", "Ada", at), language("en-US")), "Ada · Nov 3, 2026, 2:05 PM");
	});

	it("is the key itself for a key no catalog has, an object's own property name too, and reports it (Astra)", () => {
		const reports: MessagesReport[] = [];
		const de = language("de", reports);
		assert.equal(messageText(message("constructor"), de), "constructor");
		assert.equal(messageText(message("nothing"), de), "nothing");
		assert.equal(messageText({ namespace: "other", key: "x", params: [] }, de), "x");
		assert.deepEqual(
			reports.map((report) => report.kind),
			["unknown", "unknown", "unknown"],
		);
	});

	it("passes over a contributed message that throws, reported, to the next catalog (Opus)", () => {
		const reports: MessagesReport[] = [];
		const de = language("de", reports);
		assert.equal(messageText(message("tickRead"), de), "Lesen");
		assert.equal(messageText(message("tickWrite"), de), "Write");
		assert.deepEqual(
			reports.map((report) => [report.kind, "plugin" in report ? report.plugin : undefined]),
			// The broken translation, then the fallback the text came from.
			[
				["failed", "translator"],
				["fallback", undefined],
			],
		);
	});

	it("is the key before the page follows a language", () => {
		assert.equal(messageText(message("tickRead"), undefined), "tickRead");
	});
});

describe("the message an error carries (messageOf)", () => {
	it("is `details.message` of a message's shape, else nothing", () => {
		const sent = message("noNote");
		assert.equal(messageOf({ code: "invalid", details: { message: sent } }), sent);
		assert.equal(messageOf(new Error("plain")), undefined);
		assert.equal(messageOf(undefined), undefined);
		assert.equal(messageOf({ details: "text" }), undefined);
		assert.equal(messageOf({ details: { message: "text" } }), undefined);
		assert.equal(messageOf({ details: { message: { namespace: messages.namespace, key: "noNote" } } }), undefined);
		assert.equal(messageOf({ details: { message: { namespace: 1, key: "noNote", params: [] } } }), undefined);
	});
});

describe("useMessageText and useErrorText, in a browser", { skip: BROWSER_SKIP }, () => {
	let w: HooksWorld;
	beforeEach(async () => {
		w = await hooksWorld();
	});
	afterEach(() => closeChecked(w));

	/** The device's languages the page sees from its next document on: `window.languages`, set here first. */
	const languages = (first: readonly string[]) =>
		w.page.browser.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `window.languages = ${JSON.stringify(first)};
Object.defineProperty(Navigator.prototype, "languages", { get: () => window.languages });`,
		});

	/** The texts the probe shows: the three chain messages, a refusal's, an error's, a string's. */
	const texts = async () =>
		JSON.parse(await w.value<string>(`document.querySelector("[data-texts]").dataset.texts`)) as string[];

	it("renders a message down the language's chain, then its namespace's first catalog; a failure's message, else its text", async () => {
		await languages(["de-AT"]);
		await w.probe("texts");
		await w.shows(`[data-texts][data-locale="de-AT"]`);
		assert.deepEqual(
			await texts(),
			["oans", "zwei", "three", "Too loud to ring", "plain failure", "a string"],
			"the texts in de-AT",
		);
		// Found further down the chain: `chain2` in `de`, `chain3` and `tooLoud` in the first catalog.
		takeMessageReports(w, 3);
	});

	it("answers one function per language: a render keeps them, a language change gives new ones", async () => {
		await languages(["en"]);
		await w.probe("texts");
		await w.shows(`[data-texts][data-locale="en"]`);
		assert.deepEqual((await texts()).slice(0, 3), ["one", "two", "three"]);
		const before = await w.value<[number, number]>("[hooksProbe.textFunctions, hooksProbe.errorFunctions]");
		await w.page.browser.click("[data-rerender]");
		await w.shows(`[data-texts][data-renders="1"]`);
		assert.deepEqual(
			await w.value("[hooksProbe.textFunctions, hooksProbe.errorFunctions]"),
			before,
			"a render keeps both functions",
		);
		await w.value(`void (window.languages = ["de"], dispatchEvent(new Event("languagechange")))`);
		await w.shows(`[data-texts][data-locale="de"]`);
		assert.deepEqual((await texts()).slice(0, 3), ["eins", "zwei", "three"]);
		assert.deepEqual(await w.value("[hooksProbe.textFunctions, hooksProbe.errorFunctions]"), [
			before[0] + 1,
			before[1] + 1,
		]);
		// In `de`: `chain3` and `tooLoud` from the first catalog.
		takeMessageReports(w, 2);
	});
});
