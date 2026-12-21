// Each pane of `PaneLayout` is a command scope of its own (`pane-splits.tsx`, `pane-chips.tsx`; target §21, "Commands
// and keys"), named for the key log by its pane, at both widths: a handler mounted in a pane's content runs for a press
// whose focus is in it, and its header is the same scope (a handler mounted in a pane's header runs for its own pane,
// never another pane's header's); a press on a pane's body itself (a hosted view's plain text pressed) starts at the
// view it hosts, one on a header control at the pane's scope; with nothing focused a press goes from the main scope into the host's focused pane
// (the trace: two sessions in panes, nothing focused, Cmd+T opens the terminal in the focused one).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { type Command, command, plugin, useCommand, useComponent } from "@earendil-works/pi-roam/v1/web";
import {
	CommandScopeProvider,
	commandsAt,
	NamedCommandScope,
	useMainCommandScope,
} from "@earendil-works/pi-roam/v1/web/kit";
import { type PaneId, PaneLayout, type PaneNode, parsePaneTree } from "@earendil-works/pi-roam/v1/web/layout";
import { waitFor } from "@testing-library/dom";
import type { ReactNode } from "react";

/** A command a pane's content handles. */
const Save: Command = {
	id: "roam-test-panes.save",
	title: plugin("roam-test-panes")
		.messages({ en: { save: "Save" } })
		.message("save"),
};

/** A command a pane's header handles. */
const Refresh: Command = { ...Save, id: "roam-test-panes.refresh" };

/** A command each pane's content handles with a key: New terminal. */
const NewTerminal: Command = { ...Save, id: "roam-test-panes.new-terminal", keys: ["mod+t"] };

/** The page facet declaring it. */
const declaring = defineFacet((_host, self) => command(self, NewTerminal));

/** Two panes side by side. */
const TREE: PaneNode = parsePaneTree({
	kind: "split",
	direction: "row",
	sizes: [0.5, 0.5],
	children: [
		{ kind: "group", paneGroup: "g1", tabs: ["p1"], active: "p1" },
		{ kind: "group", paneGroup: "g2", tabs: ["p2"], active: "p2" },
	],
})!;

/**
 * The layout with two panes, each content handling `Save` (`content`: in place of it); `focused` the host's focused
 * pane.
 */
function Panes({
	focused = "p2",
	content = (pane) => <PaneContent pane={pane} />,
}: {
	readonly focused?: string;
	readonly content?: (pane: string) => ReactNode;
}) {
	const Layout = useComponent(PaneLayout);
	const panes = (["p1", "p2"] as PaneId[]).map((pane) => ({
		pane,
		title: pane,
		closable: false,
		content: content(pane),
		header: <PaneHeader pane={pane} />,
	}));
	return Layout === undefined ? null : (
		<Layout
			focused={focused as PaneId}
			onChange={() => undefined}
			onClose={() => undefined}
			onFocus={() => undefined}
			panes={panes}
			tree={TREE}
		/>
	);
}

/** A pane's content, saving. */
function PaneContent({ pane }: { readonly pane: string }) {
	useCommand(Save, () => undefined);
	useCommand(NewTerminal, () => {
		ran.push(`new-terminal ${pane}`);
	});
	return <i data-pane-content={pane} />;
}

/** A hosted view in a pane (a document in a session's pane): a named scope of its own, saving. */
function HostedContent({ pane }: { readonly pane: string }) {
	return (
		<NamedCommandScope name={`view ${pane}`}>
			<PaneContent pane={pane} />
		</NamedCommandScope>
	);
}

/** What the pane headers' handlers ran. */
const ran: string[] = [];

/** A pane's header, refreshing its pane. */
function PaneHeader({ pane }: { readonly pane: string }) {
	useCommand(Refresh, () => {
		ran.push(pane);
	});
	return (
		<button type="button" data-pane-header-probe={pane}>
			{pane}
		</button>
	);
}

/** The main area, the main scope on its own element, as the chrome's frame draws it. */
function Main({ children }: { readonly children: ReactNode }) {
	const scope = useMainCommandScope();
	return (
		<main ref={scope.ref}>
			<CommandScopeProvider scope={scope}>{children}</CommandScopeProvider>
		</main>
	);
}

/**
 * The test's own commands handled on the walk from `selector`'s element, each `<command> @ <scope>` (the layout's own,
 * the pane commands it handles around itself, left out).
 */
function handledFrom(selector: string): readonly string[] {
	const element = document.querySelector(selector);
	if (element === null) assert.fail(`${selector} is not drawn`);
	return commandsAt(element)
		.filter(({ command }) => command.startsWith("roam-test-panes."))
		.map(({ command, scope }) => `${command} @ ${scope.name}`);
}

describe("the panes' command scopes", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	for (const viewport of [DESKTOP, PHONE])
		it(`makes each pane's content a scope named by its pane (${viewport.phone ? "phone" : "desktop"})`, async () => {
			page = await pageStandIns({ builtIns: ["layout"], viewport }, context);
			page.render(<Panes />);
			await waitFor(() =>
				assert.deepEqual([...handledFrom('[data-pane-content="p2"]')].sort(), [
					`${NewTerminal.id} @ pane p2`,
					`${Refresh.id} @ pane p2`,
					`${Save.id} @ pane p2`,
				]),
			);
			assert.deepEqual(page.errors, []);
		});

	it("starts a press on a pane's body itself (a press on a hosted view's plain text focused it) at its view", async () => {
		page = await pageStandIns({ builtIns: ["layout"], viewport: DESKTOP }, context);
		page.render(<Panes content={(pane) => <HostedContent pane={pane} />} />);
		const body = '[data-pane-body][data-pane="p1"]';
		// Once p1's view and its handlers are mounted (read from inside the view).
		await waitFor(() => assert.equal(handledFrom('[data-pane-content="p1"]').length, 3));
		assert.deepEqual(
			[...handledFrom(body)].sort(),
			[`${NewTerminal.id} @ view p1`, `${Refresh.id} @ pane p1`, `${Save.id} @ view p1`],
			"a focus on the pane's body itself starts at its hosted view",
		);
		assert.deepEqual(
			handledFrom('[data-pane-header-probe="p1"]'),
			[`${Refresh.id} @ pane p1`],
			"a control in its header starts at the pane's scope",
		);
		assert.deepEqual(page.errors, []);
	});

	for (const viewport of [DESKTOP, PHONE])
		it(`makes a pane's header its pane's scope: its handler acts on its own pane (${viewport.phone ? "phone" : "desktop"})`, async () => {
			page = await pageStandIns({ builtIns: ["layout"], viewport }, context);
			page.render(<Panes />);
			ran.length = 0;
			// The phone shows the focused pane alone, p2.
			const panes = viewport.phone ? ["p2"] : ["p1", "p2"];
			await waitFor(() => assert.ok(document.querySelector('[data-pane-header-probe="p2"]') !== null, "drawn"));
			for (const pane of panes) {
				const refresh = () =>
					commandsAt(document.querySelector(`[data-pane-header-probe="${pane}"]`)).find(
						({ command }) => command === Refresh.id,
					);
				assert.equal(refresh()?.scope.name, `pane ${pane}`, "the header's scope is its pane's");
				// The handler mounted for good (StrictMode replays the mount a turn later): it runs.
				await waitFor(() => {
					const before = ran.length;
					void refresh()?.handler.run(undefined);
					assert.equal(ran.length, before + 1);
				});
			}
			assert.deepEqual(ran, panes, "each header's own handler ran");
			assert.deepEqual(page.errors, []);
		});

	for (const viewport of [DESKTOP, PHONE])
		it(`runs the host's focused pane's command for a press with nothing focused (${viewport.phone ? "phone" : "desktop"})`, async () => {
			page = await pageStandIns(
				{ builtIns: ["layout"], viewport, facets: [{ name: "declaring", facet: declaring }] },
				context,
			);
			for (const focused of ["p1", "p2"]) {
				page.render(
					<Main>
						<Panes focused={focused} />
					</Main>,
				);
				// Once the layout shows `focused` as the focused pane (its group marked, or the one shown on a phone), and its
				// handlers mounted for good (StrictMode replays the mount a turn later).
				await waitFor(() => {
					const body = document.querySelector(`[data-pane="${focused}"]`);
					assert.ok(body !== null && (body.closest("[data-pane-group]")?.hasAttribute("data-focused") ?? true));
				});
				await waitFor(() => {
					const before = ran.length;
					const handled = commandsAt(document.querySelector(`[data-pane-content="${focused}"]`));
					void handled.find(({ command }) => command === NewTerminal.id)?.handler.run(undefined);
					assert.equal(ran.length, before + 1);
				});
				const before = ran.length;
				const event = new KeyboardEvent("keydown", {
					key: "t",
					code: "KeyT",
					ctrlKey: true,
					bubbles: true,
					cancelable: true,
				});
				document.body.dispatchEvent(event);
				assert.deepEqual(ran.slice(before), [`new-terminal ${focused}`], "the host's focused pane's handler runs");
			}
			assert.deepEqual(page.errors, []);
		});
});
