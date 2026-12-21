// The model choice's `@` sources in the session's composer on page stand-ins (`model-mention-web.ts`;
// `test/mentions-stand-ins.ts`, its session's models one provider's, "Faux" with the model `faux-1`; the browser's
// `model-mention-web.test.ts`, ERNDL-1768): a bare `@` lists the models and the thinking levels; a picked model and a
// thinking level are chips the check finds readable (the secret plan beside them marked alone), sent as their mentions.
// The text goes in by `insertText` chunks. The browser keeps the desktop's pick and send, the sent chips in the
// transcript.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, ordered } from "@earendil-works/pi-roam/v1";
import type { SendPart } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { insertText, type PageStandIns, type StandIn, standInRows } from "@earendil-works/pi-roam/v1/testing/page";
import { Composer, type ComposerProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { DRAFT, mentionsStandIns, WHERE } from "../../../test/mentions-stand-ins.ts";
import { PlanMention } from "../../../test/plugins/mention-probe/contract.ts";
import { ListedProvider, type ModelId, ModelInfo, type ProviderId, SessionModels } from "../contract.ts";
import { ModelMention, ThinkingMention } from "../model-mention.ts";
import { ModelProviderModels } from "../own.ts";

/** The session's one model provider and its one model. */
const FAUX = "faux" as ProviderId;
const MODELS = standInRows("faux-models", ordered(ModelInfo, { key: ["model"], order: ["name", "model"] }), [
	{
		model: "faux-1" as ModelId,
		name: "faux-1",
		reasoning: true,
		contextWindow: 1000,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	},
]);

/** The listed provider: Faux, named so. */
const LISTED = standInRows("listed", ordered(ListedProvider, { key: ["provider"], order: ["at"] }), [
	{ provider: FAUX, name: "Faux", at: 0 },
]);

/** The session's models: Faux's. */
const SESSION_MODELS: StandIn = {
	serve: (host, calls) => {
		MODELS.serve(host);
		LISTED.serve(host);
		host.serve(
			SessionModels,
			(params, _principal, _admitted, self) => ({
				providers: constant([FAUX]),
				listed: LISTED.list(self, "listed").value,
				complete: constant(true),
				definition: (args, ctx) =>
					calls.answer({ contract: SessionModels.name, params, method: "definition", args }, ctx),
				list: (args, ctx) => calls.answer({ contract: SessionModels.name, params, method: "list", args }, ctx),
				typed: (args, ctx) => calls.answer({ contract: SessionModels.name, params, method: "typed", args }, ctx),
			}),
			{ admit: () => constant(allow({})) },
		);
		host.serve(
			ModelProviderModels,
			(_params, _principal, _admitted, self) => ({
				providerName: constant("Faux"),
				refreshedAt: constant({ kind: "none" as const }),
				defined: constant(""),
				models: MODELS.list(self, "models").value,
			}),
			{ admit: () => constant(allow({})) },
		);
	},
};

/** How the composer's `check` answers: the secret plan unavailable, every other mention readable. */
const answering: NonNullable<ComposerProps["check"]> = async (mentions) =>
	mentions.map(({ subject }) => ((subject as { id?: string } | null)?.id === "secret" ? "unavailable" : "readable"));

let page: PageStandIns | undefined;
let sent: SendPart[][];

afterEach(async () => {
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
});

/** Opens the session's composer at `viewport`, its sends kept in `sent`. */
async function open(viewport: Viewport): Promise<PageStandIns> {
	sent = [];
	page = await mentionsStandIns(viewport, context, {}, { sessionModels: SESSION_MODELS });
	page.render(
		<Composer
			check={answering}
			draft={DRAFT}
			send={(parts) => {
				sent.push([...parts]);
				return Promise.resolve(null);
			}}
			where={WHERE}
		/>,
	);
	await page.screen.findByRole("textbox", { name: "Message" });
	return page;
}

/** The composer's field. */
const field = () => document.querySelector<HTMLElement>("[data-message]")!;

/** The suggestion `label` answering the current query. */
const item = (label: string) =>
	document.querySelector<HTMLElement>(
		`[data-suggestions]:not([data-stale]) [data-suggestion=${JSON.stringify(label)}]`,
	);

/** Writes `text` at the field's caret in one input (focusing it first), then picks suggestion `label` by a press. */
async function typeAndPick(p: PageStandIns, text: string, label: string): Promise<void> {
	if (document.activeElement !== field()) await p.user.click(field());
	insertText(field(), text);
	await waitFor(() => assert.ok(item(label) !== null, `${label} offered`));
	await p.user.click(item(label)!);
}

describe("model mentions on stand-ins", () => {
	for (const viewport of [DESKTOP, PHONE])
		it(`a bare @ lists the models and the thinking levels (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const p = await open(viewport);
			await p.user.click(field());
			insertText(field(), "@");
			await waitFor(() => assert.ok(item("faux-1") !== null, "faux-1 listed"));
			await waitFor(() => assert.ok(item("thinking off") !== null, "thinking off listed"));
		});

	// The desktop's run stays in the browser: the sent chips in the transcript.
	it("a picked model and thinking level are readable chips, sent as their mentions (phone)", async () => {
		const p = await open(PHONE);
		await typeAndPick(p, "use @faux-1", "faux-1");
		await typeAndPick(p, "with @hig", "thinking high");
		await typeAndPick(p, "not @secret", "Secret plan");
		// The answer that marks the secret plan covers both chips before it: neither is marked.
		await waitFor(() =>
			assert.ok(document.querySelector("[data-message] [data-mention-unavailable]") !== null, "the secret marked"),
		);
		assert.deepEqual(
			[...document.querySelectorAll<HTMLElement>("[data-message] [data-mention-unavailable]")].map(
				(chip) => chip.dataset.mentionType,
			),
			[PlanMention.name],
		);
		await p.user.click(document.querySelector<HTMLElement>("[data-composer-send]")!);
		await waitFor(() => assert.equal(sent.length, 1, "sent"));
		assert.deepEqual(
			sent[0]!.flatMap((part) => (typeof part === "string" ? [] : [{ type: part.type, label: part.label }])),
			[
				{ type: ModelMention.name, label: "faux-1" },
				{ type: ThinkingMention.name, label: "thinking high" },
				{ type: PlanMention.name, label: "Secret plan" },
			],
			"the model and the level sent as their mentions",
		);
	});
});
