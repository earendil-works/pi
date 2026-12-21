// A call's words (`call-words.tsx`, `CallWords`) on page stand-ins: a verb given its object as a parameter places it
// as the reader's language does, the object styled where it stands (code for a command, words in `bdi` else), never at
// another occurrence of its words; a verb not given it is followed by it; the extra after them.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, plugin, Translations } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { CallWords } from "../call-words.tsx";
import type { CardCall, Label } from "../contract.web.ts";

const messages = plugin("roam-words-probe").messages({
	en: {
		ran: (command: string) => `Ran ${command}`,
		searched: (pattern: string) => `Searched for ${pattern}`,
		moved: (name: string, place: string) => `Moved ${name} to ${place}`,
		probed: "Probed",
		calls: (count: number) => `${count} calls`,
	},
	ja: {
		ran: (command: string) => `${command} を実行`,
		searched: (pattern: string) => `${pattern} を検索`,
		moved: (name: string, place: string) => `${name} を ${place} に移動`,
		probed: "調査",
		calls: (count: number) => `${count} 件の呼び出し`,
	},
});

/** The probe's texts, as a plugin's web facet contributes them. */
const TEXTS = defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
});

/** A done call; its arguments are not read: the card's label is the test's. */
const CALL: CardCall = {
	name: "probe",
	args: { kind: "object", value: {} },
	status: "done",
	session: ids.session("s"),
};

describe("a call's words", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	/** `label`'s words drawn in `language`: the element holding them, once they show. */
	async function drawn(label: Label, language = "en"): Promise<HTMLElement> {
		page = await pageStandIns({ language, facets: [{ name: "roam-words-probe", facet: TEXTS }] }, context);
		page.render(
			<p data-words="">
				<CallWords card={{ describe: () => label }} call={CALL} />
			</p>,
		);
		return await waitFor(() => {
			const words = document.querySelector<HTMLElement>("[data-words]");
			// The key shows until the language is followed.
			assert.ok(words !== null && /[^a-z]/.test(words.textContent ?? ""));
			return words;
		});
	}

	it("places the object where the verb's language puts it, in the code typeface for a command", async () => {
		const label: Label = { kind: "command", verb: messages.message("ran", "npm test"), object: "npm test" };
		const english = await drawn(label);
		assert.equal(english.textContent, "Ran npm test");
		assert.equal(english.querySelector("code")?.textContent, "npm test");
		assert.equal(english.lastElementChild?.tagName, "CODE", "the object last");
		await page?.close(context);
		page = undefined;
		const japanese = await drawn(label, "ja");
		assert.equal(japanese.textContent, "npm test を実行");
		assert.equal(japanese.firstElementChild?.tagName, "CODE", "the object first");
	});

	it("styles the object's parameter, not the same words elsewhere in the verb", async () => {
		const searched = await drawn({ kind: "search", verb: messages.message("searched", "for"), object: "for" });
		assert.equal(searched.textContent, "Searched for for");
		assert.equal(searched.querySelector("code")?.textContent, "for");
		assert.equal(searched.querySelector("code")?.previousSibling?.textContent, "Searched for ");
	});

	it("sets an object of words apart in bdi, with the verb's words on both sides of it", async () => {
		const moved = await drawn(
			{ kind: "file", verb: messages.message("moved", "notes.md", "Archive"), object: "notes.md" },
			"ja",
		);
		assert.equal(moved.textContent, "notes.md を Archive に移動");
		assert.equal(moved.querySelector("bdi")?.textContent, "notes.md");
		assert.ok(moved.querySelector("code") === null, "a file name is no code");
	});

	it("follows a verb not given its object with the object, and ends with the extra", async () => {
		const probed = await drawn({
			kind: "tool",
			verb: messages.message("probed"),
			object: "pushups",
			extra: messages.message("calls", 3),
		});
		assert.equal(probed.querySelector("bdi")?.textContent, "pushups");
		assert.match(probed.textContent ?? "", /^Probed pushups, 3 calls$/);
	});
});
