// The things layer's list hooks on page stand-ins (`src/things/lists-page.ts`): the agents picker's ready answer is
// one object across a change of the page's language (its rows and `more` with it), and a refused first page's failed
// answer, in the refusal's words, is one object while the language stays, a new one in the new language's words;
// `useLocate` answers a broken hold as failed, in its words. The hooks against the real server in a browser:
// `plugins/things/test/lists-page.test.ts`. Run with `node --import @earendil-works/p4/v1/testing/page`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	ChordError,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	Locate,
	plugin,
	Translations,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { type PagedHold, useLocate, useMessages } from "@earendil-works/p4/v1/web";
import { useAgentsPicker } from "@earendil-works/p4/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { useLayoutEffect } from "react";
import { type AgentsPage, AgentsPicker, type PickerRow } from "../../src/things/lists.ts";

const pi = ids.workspace("pi");
const probe = plugin("p4-lists-page-probe");
const messages = probe.messages({
	en: { said: "hello", down: "The picker is down" },
	de: { said: "hallo", down: "Die Auswahl ist nicht erreichbar" },
});
const facet = defineFacet((_host, self) => self.contribute(Translations, messages.translations));

/** Every answer the probe's picker gave, at each commit. */
const answers: PagedHold<PickerRow>[] = [];

/** The agents picker at Pi, its answer at each commit; a word in the page's language, to see the language change. */
function Probe() {
	const answer = useAgentsPicker(pi, { query: "" });
	const { t } = useMessages(messages);
	useLayoutEffect(() => {
		answers.push(answer);
	});
	return <p data-probe="">{`${t("said")} ${answer.kind === "failed" ? answer.error : answer.kind}`}</p>;
}

/** A page in German whose picker answers its first page with `agents`. */
function open(agents: () => Promise<AgentsPage>): Promise<PageStandIns> {
	return pageStandIns(
		{
			tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
			language: "de",
			facets: [{ name: "p4-lists-page-probe", facet }],
			allowWarnings: "a refused first page is reported",
			serve: [
				{
					serve: (host) => host.serve(AgentsPicker, () => ({ agents }), { admit: () => constant(allow({})) }),
				},
			],
		},
		context,
	);
}

describe("the agents picker", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		answers.length = 0;
	});

	// Astra, milestone 2: the language's error text made the ready page anew.
	it("answers one ready object across a change of language", async () => {
		let asked = 0;
		page = await open(async () => {
			asked++;
			return { rows: [], next: null };
		});
		page.render(<Probe />);
		await page.screen.findByText("hallo ready");
		const ready = answers.at(-1)!;
		page.behavior.setLanguage("en");
		await page.screen.findByText("hello ready");
		assert.ok(answers.at(-1) === ready, "the same answer");
		assert.equal(asked, 1, "no page read again");
	});

	it("answers one failed object per language for a refused first page, in its words", async () => {
		page = await open(() =>
			Promise.reject(
				new ChordError({
					code: "unavailable",
					message: "picker down",
					details: { message: messages.message("down") },
				}),
			),
		);
		page.render(<Probe />);
		await page.screen.findByText("hallo Die Auswahl ist nicht erreichbar");
		const failed = answers.at(-1)!;
		const before = answers.length;
		page.render(<Probe />);
		await waitFor(() => assert.ok(answers.length > before, "the probe rendered again"));
		assert.ok(answers.at(-1) === failed, "the same answer while the language stays");
		page.behavior.setLanguage("en");
		await page.screen.findByText("hello The picker is down");
		assert.ok(answers.at(-1) !== failed, "a new answer in the new language");
	});
});

describe("useLocate", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	// The plan's base-things finding: a broken Locate was folded into "denied".
	it("answers a broken hold as failed, in its words, not as unavailable", async () => {
		page = await pageStandIns(
			{
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
				allowWarnings: "a hold the test breaks is reported",
			},
			context,
		);
		const hold = page.host.hold.bind(page.host);
		Object.assign(page.host, {
			hold: (...args: Parameters<typeof hold>) => {
				if (args[0].name === Locate.name) throw new Error("test hold down");
				return hold(...args);
			},
		});
		page.render(<Located />);
		await page.screen.findByText(/failed: .*test hold down/);
	});
});

/** Pi's `Locate` answer, as words. */
function Located() {
	const located = useLocate({ kind: "workspace", workspace: pi });
	return <p data-located="">{located.kind === "failed" ? `failed: ${located.error}` : located.kind}</p>;
}
