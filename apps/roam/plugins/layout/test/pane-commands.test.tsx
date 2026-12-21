// The pane layout's commands (`pane-commands.tsx`) and the focus a press gives a pane's body (`pane-splits.tsx`), on
// page stand-ins with the layout's and the commands plugin's real page facets on a desktop: a row of g1 (p1, p2; p1
// shown and focused) and g2 (p3, holding a selectable region), its host applying each edit to its tree and taking each
// focus and close. A press on a pane's text focuses its body, one in a field keeps the field's; behind `mod+;`: an
// arrow focuses the neighbouring group's pane (by press, the DOM's focus following), `\` splits the pane off to the
// right, `w` closes it (and does nothing for one that can't close), `z` zooms its group (the other drawn out of sight) until
// the focus moves to another group (the DOM's focus landing there once it shows), `]` and a digit show a tab of its group (by tab), shift and an arrow move it to the
// neighbouring group. Select all (Ctrl+A) selects the focused pane's region alone, and leaves the key to the browser in
// a pane without one and in a text field (its own text), also one the pane's content focused as it mounted. The prefix is taken inside a view that keeps its control keys too
// (Ctrl+; types none). The platform is Windows here, so `mod` is Ctrl.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { CommandScope } from "@earendil-works/pi-roam/v1/web";
import {
	applyPaneEdit,
	closePanes,
	groupOf,
	type PaneFocus,
	type PaneId,
	PaneLayout,
	type PaneNode,
	parsePaneTree,
	zoomedGroup,
} from "@earendil-works/pi-roam/v1/web/layout";
import { waitFor } from "@testing-library/dom";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { piKeysStandIn } from "../../../test/command-menu-rows.ts";

const [P1, P2, P3] = ["p1", "p2", "p3"] as PaneId[];

/** A row of g1 (p1, p2; p1 shown) and g2 (p3), half each. */
const TREE: PaneNode = parsePaneTree({
	kind: "split",
	direction: "row",
	sizes: [0.5, 0.5],
	children: [
		{ kind: "group", paneGroup: "g1", tabs: ["p1", "p2"], active: "p1" },
		{ kind: "group", paneGroup: "g2", tabs: ["p3"], active: "p3" },
	],
})!;

/** What a case reads of its host: its tree, its focus, and each focus change and close it was asked for. */
type Seen = { tree: PaneNode; focused: PaneId; readonly focuses: [PaneId, PaneFocus["by"]][]; closed: PaneId[] };

/** The host: p1 and p2 closable, p3 not; p3 holds a selectable region and a field, p2 one it focuses as it mounts. */
function Host({ seen }: { readonly seen: Seen }) {
	const [tree, setTree] = useState<PaneNode>(TREE);
	const [focused, setFocused] = useState<PaneId>(P1);
	useLayoutEffect(() => {
		seen.tree = tree;
		seen.focused = focused;
	});
	const panes = [P1, P2, P3].map((pane) => ({
		pane,
		title: pane,
		closable: pane !== P3,
		content:
			pane === P3 ? (
				<div>
					<p data-selectable="" data-text={pane}>
						region of p3
					</p>
					<input data-field="" />
				</div>
			) : pane === P1 ? (
				<div>
					<p data-text={pane}>text of {pane}</p>
					<Terminal />
				</div>
			) : (
				<FocusedOnMount pane={pane} />
			),
	}));
	return (
		<>
			<p data-selectable="" data-outside="">
				outside every pane
			</p>
			<PaneLayout
				focused={focused}
				onChange={(edit) => setTree((now) => applyPaneEdit(now, edit))}
				onClose={(closed) => {
					seen.closed = [...seen.closed, ...closed];
					const next = closePanes(tree, closed, focused);
					setTree(next.tree);
					if (next.focus !== undefined) setFocused(next.focus);
				}}
				onFocus={(pane, { by }) => {
					seen.focuses.push([pane, by]);
					setFocused(pane);
				}}
				panes={panes}
				tree={tree}
			/>
		</>
	);
}

/** A view that keeps its keys (a terminal), with a field to focus. */
function Terminal() {
	return (
		<CommandScope keeps="control-keys">
			<textarea data-terminal="" />
		</CommandScope>
	);
}

/** A view holding a region and a field it focuses as it mounts, in an effect (as the transcript's composer does). */
function FocusedOnMount({ pane }: { readonly pane: PaneId }) {
	const field = useRef<HTMLTextAreaElement>(null);
	useEffect(() => field.current?.focus(), []);
	return (
		<div>
			<p data-selectable="" data-text={pane}>
				text of {pane}
			</p>
			<textarea data-mount-field="" ref={field} />
		</div>
	);
}

/** The element `selector` finds, once drawn. */
function drawn(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const element = document.querySelector<HTMLElement>(selector);
		assert.ok(element !== null, selector);
		return element;
	});
}

/** The pane whose body has the DOM's focus. */
const focusedBody = () => document.activeElement?.closest("[data-pane-body]")?.getAttribute("data-pane");

/** Presses the prefix, Ctrl+;, then `second` (user-event's key syntax). */
const prefixed = (page: PageStandIns, second: string) => page.user.keyboard(`{Control>}[Semicolon]{/Control}${second}`);

describe("the pane commands", () => {
	let page: PageStandIns | undefined;
	let seen: Seen;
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

	/** The page with the host drawn, the focus on p1's text (its body focused by the press). */
	async function opened(): Promise<PageStandIns> {
		const opening = await pageStandIns(
			{ builtIns: ["commands", "preferences", "things", "layout"], viewport: DESKTOP, serve: [piKeysStandIn()] },
			context,
		);
		seen = { tree: TREE, focused: P1, focuses: [], closed: [] };
		opening.render(<Host seen={seen} />);
		page = opening;
		await opening.user.click(await drawn("[data-text='p1']"));
		await waitFor(() => assert.equal(focusedBody(), P1, "the press focused p1's body"));
		return opening;
	}

	it("focuses a pane's body by a press on its text, and keeps a field's focus by a press in it", async () => {
		const at = await opened();
		await at.user.click(await drawn("[data-field]"));
		assert.equal(document.activeElement?.hasAttribute("data-field"), true, "the field kept the press's focus");
	});

	it("moves the focus to the neighbouring group's pane by an arrow, the DOM's focus following", async () => {
		const at = await opened();
		await prefixed(at, "[ArrowRight]");
		await waitFor(() => assert.deepEqual(seen.focuses, [[P3, "press"]]));
		await waitFor(() => assert.equal(focusedBody(), P3));
		await prefixed(at, "[ArrowRight]");
		assert.deepEqual(seen.focuses, [[P3, "press"]], "nothing to the right of the edge");
	});

	it("takes the prefix inside a view that keeps its keys, off a Mac too", async () => {
		const at = await opened();
		await at.user.click(await drawn("[data-terminal]"));
		await prefixed(at, "[ArrowRight]");
		await waitFor(() => assert.deepEqual(seen.focuses, [[P3, "press"]]));
	});

	it("splits the pane off to the right, closes it, and does nothing for one that can't close", async () => {
		const at = await opened();
		await prefixed(at, "[Backslash]");
		await waitFor(() => assert.deepEqual(groupOf(seen.tree, P1)?.tabs, [P1], "p1 in a group of its own"));
		await waitFor(() => assert.equal(groupOf(seen.tree, P2)?.paneGroup, "g1"));
		await prefixed(at, "w");
		await waitFor(() => assert.deepEqual(seen.closed, [P1]));
		await waitFor(() => assert.equal(seen.focused, P3, "the focus went on"));
		await prefixed(at, "w");
		assert.deepEqual(seen.closed, [P1], "p3 can't close: no Close the pane is handled");
	});

	it("zooms the pane's group, the other out of sight, until the focus moves to another group", async () => {
		const at = await opened();
		await prefixed(at, "z");
		await waitFor(() => assert.equal(zoomedGroup(seen.tree)?.paneGroup, "g1"));
		await waitFor(() =>
			assert.equal(
				document.querySelector<HTMLElement>("[data-pane-group='g2']")?.closest<HTMLElement>("[data-share]")?.style
					.display,
				"none",
			),
		);
		await prefixed(at, "[ArrowRight]");
		await waitFor(() => assert.equal(zoomedGroup(seen.tree), undefined, "the focus left: the zoom ended"));
		await waitFor(() => assert.equal(focusedBody(), P3, "the DOM's focus on p3's body, once out of the zoom"));
	});

	it("shows the next tab and a tab by its number, each by tab", async () => {
		const at = await opened();
		await prefixed(at, "]");
		await waitFor(() => assert.deepEqual(seen.focuses, [[P2, "tab"]]));
		await waitFor(() => assert.equal(groupOf(seen.tree, P2)?.active, P2));
		await prefixed(at, "1");
		await waitFor(() => assert.deepEqual(seen.focuses.at(-1), [P1, "tab"]));
	});

	it("moves the pane to the neighbouring group by shift and an arrow", async () => {
		const at = await opened();
		await prefixed(at, "{Shift>}[ArrowRight]{/Shift}");
		await waitFor(() => assert.equal(groupOf(seen.tree, P1)?.paneGroup, "g2"));
		assert.equal(seen.focused, P1, "the focus stays on the pane moved");
	});

	it("selects all of the focused pane's region alone, and leaves Ctrl+A to the browser in a pane without one", async () => {
		const at = await opened();
		// Whether a press of `a` went on untaken: read on the window after the dispatcher's own listener there (added at
		// the page's start, so it runs first), which prevents the default of a key a command takes.
		let reached = false;
		const listener = (event: KeyboardEvent) => {
			if (event.key === "a") reached = !event.defaultPrevented;
		};
		window.addEventListener("keydown", listener);
		try {
			await at.user.keyboard("{Control>}a{/Control}");
			assert.equal(reached, true, "p1 holds no region: the key is the browser's");
			await at.user.click(await drawn("[data-text='p3']"));
			await waitFor(() => assert.equal(focusedBody(), P3));
			reached = false;
			await at.user.keyboard("{Control>}a{/Control}");
			assert.equal(reached, false, "taken");
			assert.equal(getSelection()?.toString().trim(), "region of p3", "p3's region alone");
			getSelection()?.removeAllRanges();
			// Ctrl+A in p3's field selects the field's text: the key goes on, the region untouched.
			await at.user.click(await drawn("[data-field]"));
			reached = false;
			await at.user.keyboard("{Control>}a{/Control}");
			assert.equal(reached, true, "Ctrl+A in p3's field is the field's: defaultPrevented false");
			assert.equal(getSelection()?.toString().trim() === "region of p3", false, "the region isn't selected");
			// p2's field focuses itself as p2 mounts, before Select all's focus listeners are there: still the field's.
			await at.user.click(await drawn("[data-text='p1']"));
			await prefixed(at, "]");
			await waitFor(() => assert.equal(document.activeElement?.hasAttribute("data-mount-field"), true));
			reached = false;
			await at.user.keyboard("{Control>}a{/Control}");
			assert.equal(reached, true, "Ctrl+A in the field p2 focused as it mounted is the field's");
		} finally {
			window.removeEventListener("keydown", listener);
		}
	});
});
