// The things layer's list hooks on page stand-ins (`src/things/lists-page.ts`): the agents picker's ready answer is
// one object across a change of the page's language (its rows and `more` with it, its search sent once), and a broken
// hold answers failed in its words;
// `useLocate` answers a broken hold as failed, in its words. The hooks against the real server in a browser:
// `plugins/things/test/lists-page.test.ts`. Run with `node --import @earendil-works/pi-roam/v1/testing/page`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, Locate, plugin, Translations } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandInAgent } from "@earendil-works/pi-roam/v1/testing/page";
import { type PagedHold, useLocate, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useAgentsPicker } from "@earendil-works/pi-roam/v1/web/kit";
import { useLayoutEffect } from "react";
import { type AgentPickRow, AgentsPicker } from "../../src/things/lists.ts";

const pi = ids.workspace("pi");
const probe = plugin("roam-lists-page-probe");
const messages = probe.messages({
	en: { said: "hello", down: "The picker is down" },
	de: { said: "hallo", down: "Die Auswahl ist nicht erreichbar" },
});
const facet = defineFacet((_host, self) => self.contribute(Translations, messages.translations));

/** Every answer the probe's picker gave, at each commit. */
const answers: PagedHold<AgentPickRow>[] = [];

/** The agents picker at Pi, its answer at each commit; a word in the page's language, to see the language change. */
function Probe() {
	const answer = useAgentsPicker(pi, { query: "" });
	const { t } = useMessages(messages);
	useLayoutEffect(() => {
		answers.push(answer);
	});
	return <p data-probe="">{`${t("said")} ${answer.kind === "failed" ? answer.error : answer.kind}`}</p>;
}

/** A page in German whose agents picker (the stand-ins') offers `agents`. */
function open(agents: readonly StandInAgent[] = []): Promise<PageStandIns> {
	return pageStandIns(
		{
			tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
			language: "de",
			facets: [{ name: "roam-lists-page-probe", facet }],
			agents,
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
	it("answers one ready object across a change of language, searching once", async () => {
		page = await open([{ session: ids.session("chat"), name: "Chat", touchedAt: 1 }]);
		page.render(<Probe />);
		await page.screen.findByText("hallo ready");
		const ready = answers.at(-1)!;
		page.behavior.setLanguage("en");
		await page.screen.findByText("hello ready");
		assert.ok(answers.at(-1) === ready, "the same answer");
		const searches = page.log.calls.filter(
			({ contract, method }) => contract === AgentsPicker.name && method === "search",
		);
		assert.equal(searches.length, 1, "no search sent again");
	});

	it("answers a broken hold as failed, in its words", async () => {
		page = await open();
		page.behavior.failHolds(AgentsPicker, "The picker is down.");
		page.render(<Probe />);
		await page.screen.findByText("hallo The picker is down.");
	});
});

describe("useLocate", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	// The plan's base-things finding: a broken Locate was folded into "denied".
	it("answers a broken hold as failed, in its words, not as unavailable", async () => {
		page = await pageStandIns({ tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" } }, context);
		page.behavior.failHolds(Locate, "Locate is down.");
		page.render(<Located />);
		await page.screen.findByText(/failed: .*Locate is down\./);
		assert.deepEqual(page.errors, []);
	});
});

/** Pi's `Locate` answer, as words. */
function Located() {
	const located = useLocate({ kind: "workspace", workspace: pi });
	return <p data-located="">{located.kind === "failed" ? `failed: ${located.error}` : located.kind}</p>;
}
