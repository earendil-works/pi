// The things layer's list hooks in a page (`src/things/lists-page.ts`): the agents picker's ready answer is
// one object across a change of the page's language (its rows and `more` with it, its search sent once), and a broken
// hold answers failed in its words;
// `useLocate` answers a broken hold as failed, in its words. The hooks against the real server in a browser:
// `plugins/things/test/lists-page.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineFacet, Locate, plugin, Translations, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { type PagedHold, useLocate, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useAgentsPicker } from "@earendil-works/pi-roam/v1/web/kit";
import { useLayoutEffect } from "react";
import { type AgentPickRow, AgentsPicker } from "../../src/things/lists.ts";
import { worldPage } from "../world-page.tsx";

const probe = plugin("roam-lists-page-probe");
const messages = probe.messages({
	en: { said: "hello", down: "The picker is down" },
	de: { said: "hallo", down: "Die Auswahl ist nicht erreichbar" },
});
const facet = defineFacet((_host, self) => self.contribute(Translations, messages.translations));

/** Every answer the probe's picker gave, at each commit. */
const answers: PagedHold<AgentPickRow>[] = [];

/** The agents picker at Pi, its answer at each commit; a word in the page's language, to see the language change. */
function Probe({ pi }: { readonly pi: WorkspaceId }) {
	const answer = useAgentsPicker(pi, { query: "" });
	const { t } = useMessages(messages);
	useLayoutEffect(() => {
		answers.push(answer);
	});
	return <p data-probe="">{`${t("said")} ${answer.kind === "failed" ? answer.error : answer.kind}`}</p>;
}

/** The owner's page in German, a session Chat in Pi, whose agents the picker offers. */
const open = () =>
	worldPage(
		{ as: "owner", builtIns: [], language: "de", facets: [{ name: "roam-lists-page-probe", facet }] },
		async ({ pi, place }) => ({ pi, chat: await place("Chat", pi, SessionWorkspace) }),
	);

describe("the agents picker", () => {
	// Astra, milestone 2: the language's error text made the ready page anew.
	it("answers one ready object across a change of language, searching once", async () => {
		const { page, pi } = await open();
		page.render(<Probe pi={pi} />);
		await page.screen.findByText("hallo ready");
		const ready = answers.at(-1)!;
		page.setLanguage("en");
		await page.screen.findByText("hello ready");
		assert.ok(ready.kind === "ready" && ready.rows.some(({ name }) => name === "Chat"), "Chat's agents");
		assert.ok(answers.at(-1) === ready, "the same answer");
		const searches = page.calls.log.filter(
			({ contract, method }) => contract === AgentsPicker.name && method === "search",
		);
		assert.equal(searches.length, 1, "no search sent again");
	});

	it("answers a broken hold as failed, in its words", async () => {
		const { page, pi } = await open();
		page.calls.refuseHolds(AgentsPicker, "The picker is down.");
		page.render(<Probe pi={pi} />);
		await page.screen.findByText("hallo The picker is down.");
	});
});

describe("useLocate", () => {
	// The plan's base-things finding: a broken Locate was folded into "denied".
	it("answers a broken hold as failed, in its words, not as unavailable", async () => {
		const page = await componentPage({ as: "owner", builtIns: [] });
		page.calls.refuseHolds(Locate, "Locate is down.");
		page.render(<Located pi={page.pi} />);
		await page.screen.findByText(/failed: .*Locate is down\./);
	});
});

/** Pi's `Locate` answer, as words. */
function Located({ pi }: { readonly pi: WorkspaceId }) {
	const located = useLocate({ kind: "workspace", workspace: pi });
	return <p data-located="">{located.kind === "failed" ? `failed: ${located.error}` : located.kind}</p>;
}
