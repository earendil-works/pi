// Messages as the person reads them (`texts.ts`, decision 65): a message of any plugin rendered as its plugin renders
// it (Chord's `renderMessage`) in the reader's language: along the language's chain key by key (a contributed catalog
// may be partial), then the plugin's own first catalog, a function message with its params and its time in that
// language; a key no catalog has (an object's own property names among them) as itself, reported; a contributed
// message that throws reported and passed over; the key itself before the page follows a language. And the message
// read off an error from the server (a trust boundary): only `details.message` of a message's shape. The hooks around
// them render in a browser (ERNDL-1271).

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	createLanguage,
	defineFacet,
	type Language,
	type MessageData,
	type MessagesReport,
	type P4Principal,
	Server,
	type TranslationIndex,
	Translations,
	translationsFacet,
} from "@earendil-works/p4/v1";
import { messages } from "../../notes/messages.ts";
import { messageOf, messageText } from "../texts.ts";

const message = (key: string, ...params: MessageData["params"]): MessageData => ({ namespace: "notes", key, params });

/** The notes plugin's own catalogs, and translations another plugin contributes (partial; one message throws). */
const host = createHost<P4Principal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
let index: TranslationIndex;

before(async () => {
	const translator = defineFacet((_host, self) =>
		self.contribute(Translations, [
			{ namespace: "notes", locale: "pt", messages: { tickRead: "Ler", tickWrite: "Escrever" } },
			{ namespace: "notes", locale: "pt-BR", messages: { tickRead: "Leitura" } },
			{
				namespace: "notes",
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
			{ name: "notes", facet: defineFacet((_host, self) => self.contribute(Translations, messages.translations)) },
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
		assert.equal(messageOf({ details: { message: { namespace: "notes", key: "noNote" } } }), undefined);
		assert.equal(messageOf({ details: { message: { namespace: 1, key: "noNote", params: [] } } }), undefined);
	});
});
