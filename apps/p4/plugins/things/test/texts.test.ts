// Messages as the person reads them (`texts.ts`, decision 65): a message's text along the language's chain, then the
// namespace's first catalog, key by key (a catalog may be partial), a function message with its params, an unknown key
// as itself, the registry's catalogs before the page follows a language; and the message read off an error from the
// server (a trust boundary): only `details.message` of a message's shape. The hooks around them render in a browser
// (ERNDL-1271, D258).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createLanguage, type MessageData, type Translation, type TranslationIndex } from "@earendil-works/p4/v1";
import { messageOf, messageText } from "../texts.ts";

/** The catalogs of namespace `notes`, by locale, in contribution order (the first is the namespace's first). */
const catalogs = (...translations: Omit<Translation, "namespace">[]): TranslationIndex => ({
	catalogs: new Map([
		["notes", new Map(translations.map((t) => [t.locale, { plugin: "notes", value: { ...t, namespace: "notes" } }]))],
	]),
	locales: translations.map((t) => t.locale),
});

const INDEX = catalogs(
	{ locale: "en", messages: { read: "Read", write: "Write", by: (name: string) => `by ${name}` } },
	{ locale: "pt", messages: { read: "Ler", write: "Escrever" } },
	{ locale: "pt-BR", messages: { read: "Leitura" } },
);

const message = (key: string, ...params: MessageData["params"]): MessageData => ({ namespace: "notes", key, params });

describe("a message's text", () => {
	it("is read along the language's chain, key by key, then the namespace's first catalog", () => {
		const brazil = createLanguage("pt-BR", INDEX, () => {});
		assert.equal(messageText(message("read"), brazil, undefined), "Leitura");
		// pt-BR lacks it: pt has it.
		assert.equal(messageText(message("write"), brazil, undefined), "Escrever");
		// Neither has it: the first catalog, with its params.
		assert.equal(messageText(message("by", "Ada"), brazil, undefined), "by Ada");
		assert.equal(messageText(message("nothing"), brazil, undefined), "nothing");
		assert.equal(messageText({ namespace: "other", key: "x", params: [] }, brazil, undefined), "x");
	});

	it("before the page follows a language, is the registry's first catalog's", () => {
		assert.equal(messageText(message("read"), undefined, INDEX), "Read");
		assert.equal(messageText(message("read"), undefined, undefined), "read");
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
