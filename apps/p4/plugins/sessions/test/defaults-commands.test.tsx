// The command menu's commands on the session defaults (`defaults-commands.tsx`) on page stand-ins, with the commands
// plugin's and the sessions plugin's real page facets, the holder in a command scope of its own: Set current model as
// default applies only while a holder shows a choice (`MakeDefaultCommand`), its page's one pick writing that choice
// into the nearest session defaults (`setFields`, the model alone); none of them is offered without Edit on the
// defaults; Set default model… (`PlaceDefaultsCommands`) lists the models new sessions there may use (the providers'
// `ModelChoices`, a stand-in here: its own tests are the providers plugin's) with the defaults' model as the current
// one, a pick writing it. The platform is Windows here, so `mod` is Ctrl.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, ordered } from "@earendil-works/p4/v1";
import type { ModelChoice } from "@earendil-works/p4/v1/harness";
import { ListedProvider, ModelProviderV1, SessionModels } from "@earendil-works/p4/v1/providers";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInRows,
} from "@earendil-works/p4/v1/testing/page";
import { CommandScope, componentOf } from "@earendil-works/p4/v1/web";
import { CommandItem } from "@earendil-works/p4/v1/web/commands";
import { ModelChoices, type ModelChoicesProps } from "@earendil-works/p4/v1/web/providers";
import { waitFor } from "@testing-library/dom";
import {
	menuClosed,
	openMenu as openMenuWith,
	pickRow as pick,
	piKeysStandIn,
	menuRows as rows,
} from "../../../test/command-menu-rows.ts";
import { FIRST_DEFAULTS, SessionDefaultsKind } from "../contract.ts";
import { MakeDefaultCommand, PlaceDefaultsCommands } from "../contract.web.ts";

const PI = ids.workspace("pi");
const DEFAULTS = ids.thing("defaults", SessionDefaultsKind);
const provider = ids.thing("anthropic", ModelProviderV1);
const SONNET: ModelChoice = { provider, model: ids.model("sonnet"), thinking: "high" };
const HAIKU: ModelChoice = { provider, model: ids.model("haiku"), thinking: "low" };

/** The models a new session's agents get at Pi: none listed (the choices are a stand-in's). */
const MODELS: StandIn = (() => {
	const listed = standInRows("listed", ordered(ListedProvider, { key: ["provider"], order: ["at"] }), []);
	return {
		serve: (host) => {
			listed.serve(host);
			host.serve(
				SessionModels,
				(_params, _principal, _admitted, self) => ({
					complete: constant(true),
					providers: constant([]),
					listed: listed.list(self, "listed").value,
					definition: async () => null,
					list: async () => [],
				}),
				{ admit: () => constant(allow({})) },
			);
		},
	};
})();

/** The model choices' stand-in: one choice, Sonnet, checked by its title while it is the value. */
function OneChoice({ value, onPick }: ModelChoicesProps) {
	return (
		<CommandItem
			onPick={() => onPick(SONNET)}
			title={value?.model === SONNET.model ? "sonnet (current)" : "sonnet"}
		/>
	);
}

/** A holder showing `value` at Pi, with Pi's defaults' commands, in a command scope of its own with a button to focus. */
function Holder({ value }: { readonly value: ModelChoice | null }) {
	return (
		<CommandScope>
			<button data-holder="" type="button" />
			<MakeDefaultCommand models={undefined} value={value} workspace={PI} />
			<PlaceDefaultsCommands place={PI} />
		</CommandScope>
	);
}

/** The page at Pi, its defaults' model Haiku, the reader with `ticks` on them. */
function opened(ticks: readonly string[] = ["read", "edit"]): Promise<PageStandIns> {
	return pageStandIns(
		{
			tree: {
				workspace: PI,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: DEFAULTS, kind: SessionDefaultsKind.name, name: "Defaults", ticks }],
			},
			builtIns: ["commands", "sessions", "mentions", "transcript", "things", "preferences"],
			components: [componentOf(ModelChoices, OneChoice)],
			serve: [
				piKeysStandIn(),
				MODELS,
				standIn(SessionDefaultsKind, ({ answer }) => ({
					defaults: () => constant({ ...FIRST_DEFAULTS, model: HAIKU }),
					setFields: (args, ctx) => answer("setFields", args, ctx),
				})),
			],
			answers: ({ method }) => (method === "setFields" ? { ...FIRST_DEFAULTS, model: SONNET } : undefined),
		},
		context,
	);
}

/** Puts the focus in the holder, then opens the menu, once it offers `title`. */
async function openMenu(page: PageStandIns, title?: string): Promise<void> {
	await waitFor(() => assert.ok(document.querySelector("[data-holder]") !== null, "the holder"));
	document.querySelector<HTMLElement>("[data-holder]")?.focus();
	await openMenuWith(page, title);
}

/** The model each `setFields` the page made wrote. */
function written(page: PageStandIns): readonly unknown[] {
	return page.log.calls.flatMap(({ method, params, args }) =>
		method === "setFields" ? [{ thing: params.thing, args }] : [],
	);
}

describe("the commands on the session defaults", () => {
	let page: PageStandIns | undefined;
	beforeEach(() => {
		Object.defineProperty(navigator, "platform", { value: "Win32", configurable: true });
	});
	afterEach(async () => {
		const done = page;
		page = undefined;
		try {
			assert.deepEqual(done?.errors, []);
		} finally {
			await done?.close(context);
		}
	});

	it("Set current model as default applies only while a holder shows a choice", async () => {
		page = await opened();
		page.render(<Holder value={null} />);
		await openMenu(page, "Set default model…");
		assert.ok(!rows().includes("Set current model as default"), rows().join(", "));
	});

	it("Set current model as default writes the holder's choice into the nearest defaults", async () => {
		page = await opened();
		page.render(<Holder value={SONNET} />);
		await openMenu(page, "Set current model as default");
		await pick(page, "Set current model as default");
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-command-group]")?.textContent,
				"Default for new sessions heresonnet · high",
			),
		);
		await pick(page, "sonnet · high");
		await waitFor(menuClosed);
		await waitFor(() => assert.deepEqual(written(page!), [{ thing: DEFAULTS, args: { model: SONNET } }]));
	});

	it("offers none of them without Edit on the defaults", async () => {
		page = await opened(["read"]);
		page.render(<Holder value={SONNET} />);
		await openMenu(page, "Restore session…");
		for (const title of ["Set current model as default", "Set default model…", "Change default location…"])
			assert.ok(!rows().includes(title), rows().join(", "));
	});

	it("Set default model… offers the models with the defaults' one current, a pick writing it", async () => {
		page = await opened();
		page.render(<Holder value={null} />);
		await openMenu(page, "Set default model…");
		await pick(page, "Set default model…");
		// Haiku is the defaults' model: the stand-in's one choice isn't it.
		await pick(page, "sonnet");
		await waitFor(menuClosed);
		await waitFor(() => assert.deepEqual(written(page!), [{ thing: DEFAULTS, args: { model: SONNET } }]));
	});
});
