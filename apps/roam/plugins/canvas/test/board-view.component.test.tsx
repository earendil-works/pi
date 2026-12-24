// The board view (`board-view.tsx`, `gestures.ts`, `toolbar.tsx`, `undo.ts`) in a page: the board's items drawn,
// an empty board saying what to do; a pen stroke shown to the others as it is drawn and done once added, undone and
// redone as the person's own; an erase undone by restoring its items; the eraser
// erasing what it passes over; the text tool writing a text added as the person leaves the field; a reader shown no
// tools; another's view followed from their chip until the person presses the board; Clear asked before it clears. What the others see live (`live.ts`) is `board-view.test.ts`'s. What only a browser has (the layout at both widths, pinch, the wheel, the
// export's pixels) is `board-view.test.ts`'s.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { BoardScreen } from "../board-view.tsx";
import { BoardKind, type Item, type ItemBody, type ItemId } from "../contract.ts";

let page: ComponentPage | undefined;

/** A call the view made on the board, by its method's name. */
type Call = { readonly method: string; readonly args: unknown };

/** An item `id` of `body` in the box `x`, `y`, `w`, `h`, filled solid (so a press inside it touches it). */
function item(id: string, body: ItemBody, x: number, y: number, w: number, h: number): Item {
	return {
		// A test's id, as a page mints one.
		id: id as ItemId,
		z: 0,
		author: { kind: "server" },
		x,
		y,
		w,
		h,
		rotation: 0,
		style: { color: "ink", stroke: "medium", fill: "solid" },
		body,
	};
}

/** A tick's stand-in: each method records its call and answers at once. */
function recording(calls: Call[], methods: readonly string[]) {
	return Object.fromEntries(
		methods.map((method) => [
			method,
			async (args: unknown) => {
				calls.push({ method, args: args ?? null });
				// What the board applied: an add's ids, an erase's or a restore's items (all of them, here).
				if (method === "add") return ((args as { items: { id: string }[] }).items ?? []).map(({ id }) => id);
				if (method === "erase" || method === "restore") return (args as { items: string[] }).items;
				return [];
			},
		]),
	);
}

/** The board view over `rows`, drawing unless `drawing` is false, an Admin when `admin`; its calls in `calls`. */
function View(props: {
	readonly rows: readonly Item[];
	readonly calls: Call[];
	readonly drawing?: boolean;
	readonly admin?: boolean;
	readonly here?: readonly unknown[];
}) {
	const viewProps = {
		workspace: ids.workspace("w1"),
		thing: ids.thing("b1", BoardKind),
		held: {
			data: { items: { rows: props.rows, moreAfter: false }, here: props.here ?? [] },
			can: {
				read: recording(props.calls, ["point"]),
				...(props.drawing === false
					? {}
					: { draw: recording(props.calls, ["add", "erase", "restore", "change", "sketch"]) }),
				...(props.admin === true ? { wipe: recording(props.calls, ["clear"]) } : {}),
			},
		},
		route: { value: undefined, go: () => {}, replace: () => {} },
	} as unknown as Parameters<typeof BoardScreen>[0];
	// The room its pane gives it.
	return (
		<div style={{ display: "grid", height: 700, width: 1000 }}>
			<BoardScreen {...viewProps} />
		</div>
	);
}

/** The element `selector` finds once it shows. */
function shown(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} shows`);
		return found;
	});
}

/**
 * A press, a drag through `points` (from the corner of what `from` finds: the surface, or an item, wherever the board
 * put it) and a release there, as the person's mouse.
 */
async function drag(points: readonly (readonly [number, number])[], from = "[data-canvas-surface]") {
	const box = (await shown(from)).getBoundingClientRect();
	const { mouse } = page!.user;
	const [first, ...rest] = points.map(([x, y]) => ({ x: box.left + x, y: box.top + y }));
	await mouse.move(first!);
	await mouse.down();
	for (const point of rest) await mouse.move(point);
	await mouse.up();
}

/** The changes called so far, in order (what goes to the others live, `sketch` and `point`, left out). */
const methods = (calls: readonly Call[]) =>
	calls.map(({ method }) => method).filter((method) => method !== "sketch" && method !== "point");

describe("the board view", () => {
	it("draws the board's items, and says what to do on an empty board", async () => {
		page = await componentPage({ builtIns: ["things", "transcript", "mentions", "preferences"] });
		page.render(
			<View
				calls={[]}
				rows={[
					item("a", { kind: "rect" }, 0, 0, 10, 10),
					item("b", { kind: "text", text: "Hi", size: 20 }, 20, 0, 40, 25),
				]}
			/>,
		);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-item]").length, 2));
		page.render(<View calls={[]} rows={[]} />);
		await waitFor(() =>
			assert.match(document.querySelector("[data-canvas]")?.textContent ?? "", /Draw with the pen/),
		);
		assert.deepEqual(page.errors, []);
	});

	it("adds a pen stroke on release, and undoes and redoes it as the person's own", async () => {
		page = await componentPage({ builtIns: ["things", "transcript", "mentions", "preferences"] });
		const calls: Call[] = [];
		page.render(<View calls={calls} rows={[]} />);
		await drag([
			[10, 10],
			[30, 20],
			[60, 40],
		]);
		await waitFor(() => assert.deepEqual(methods(calls), ["add"]));
		const added = (calls.find(({ method }) => method === "add")!.args as { items: { id: string; body: ItemBody }[] })
			.items;
		assert.equal(added[0]?.body.kind, "pencil");
		await page.user.click(await shown("[data-canvas-undo]"));
		await waitFor(() => assert.deepEqual(methods(calls), ["add", "erase"]));
		assert.deepEqual(calls.find(({ method }) => method === "erase")!.args, { items: [added[0]!.id] });
		const sketched = calls
			.filter(({ method }) => method === "sketch")
			.map(({ args }) => args as { kind: string; item: string });
		assert.ok(
			sketched.some(({ kind, item }) => kind === "stroke" && item === added[0]!.id),
			"the others saw it drawn",
		);
		assert.ok(
			sketched.some(({ kind, item }) => kind === "end" && item === added[0]!.id),
			"and done",
		);
		await page.user.click(await shown("[data-canvas-redo]"));
		await waitFor(() => assert.deepEqual(methods(calls), ["add", "erase", "restore"]));
		assert.deepEqual(page.errors, []);
	});

	it("undoes every one of the person's strokes in turn, the last one drawn first", async () => {
		page = await componentPage({ builtIns: ["things", "transcript", "mentions", "preferences"] });
		const calls: Call[] = [];
		page.render(<View calls={calls} rows={[]} />);
		for (const y of [10, 40, 70]) {
			await drag([
				[10, y],
				[60, y],
			]);
		}
		await waitFor(() => assert.deepEqual(methods(calls), ["add", "add", "add"]));
		const added = calls
			.filter(({ method }) => method === "add")
			.map(({ args }) => (args as { items: Item[] }).items[0]!.id);
		for (let undone = 1; undone <= 3; undone++) {
			const undo = await shown("[data-canvas-undo]");
			await waitFor(() => assert.equal(undo.hasAttribute("disabled"), false));
			await page.user.click(undo);
			await waitFor(() => assert.equal(methods(calls).filter((method) => method === "erase").length, undone));
		}
		const erased = calls
			.filter(({ method }) => method === "erase")
			.map(({ args }) => (args as { items: string[] }).items[0]);
		assert.deepEqual(erased, [...added].reverse());
		assert.equal((await shown("[data-canvas-undo]")).hasAttribute("disabled"), true, "nothing left to undo");
		assert.deepEqual(page.errors, []);
	});

	it("undoes an erase by restoring the items as they were, not adding them anew", async () => {
		page = await componentPage({ builtIns: ["things", "transcript", "mentions", "preferences"] });
		const calls: Call[] = [];
		page.render(<View calls={calls} rows={[item("box", { kind: "rect" }, 0, 0, 50, 50)]} />);
		await page.user.click(await shown('button[data-tool="eraser"]'));
		await drag(
			[
				[10, 10],
				[20, 20],
			],
			'[data-item="box"]',
		);
		await waitFor(() => assert.deepEqual(methods(calls), ["erase"]));
		await page.user.click(await shown("[data-canvas-undo]"));
		await waitFor(() => assert.deepEqual(methods(calls), ["erase", "restore"]));
		assert.deepEqual(calls.find(({ method }) => method === "restore")!.args, { items: ["box"] });
		assert.deepEqual(page.errors, []);
	});

	it("erases what the eraser passes over", async () => {
		page = await componentPage({ builtIns: ["things", "transcript", "mentions", "preferences"] });
		const calls: Call[] = [];
		page.render(
			<View
				calls={calls}
				rows={[item("box", { kind: "rect" }, 0, 0, 50, 50), item("far", { kind: "rect" }, 500, 500, 10, 10)]}
			/>,
		);
		await page.user.click(await shown('button[data-tool="eraser"]'));
		await drag(
			[
				[10, 10],
				[20, 20],
			],
			'[data-item="box"]',
		);
		await waitFor(() => assert.deepEqual(methods(calls), ["erase"]));
		assert.deepEqual(calls.find(({ method }) => method === "erase")!.args, { items: ["box"] });
		assert.deepEqual(page.errors, []);
	});

	it("writes a text with the text tool, added as the person leaves the field", async () => {
		page = await componentPage({ builtIns: ["things", "transcript", "mentions", "preferences"] });
		const calls: Call[] = [];
		page.render(<View calls={calls} rows={[]} />);
		await page.user.click(await shown('button[data-tool="text"]'));
		await drag([[100, 80]]);
		await page.user.type(await shown("[data-canvas-text-editor]"), "Plan");
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.deepEqual(methods(calls), ["add"]));
		const [made] = (calls.find(({ method }) => method === "add")!.args as { items: Item[] }).items;
		assert.deepEqual([made?.body, made?.x, made?.y], [{ kind: "text", text: "Plan", size: 24 }, 100, 80]);
		// Shown to the others as it was typed, under the id its row has, and done once added.
		const sketched = calls
			.filter(({ method }) => method === "sketch")
			.map(({ args }) => args as { kind: string; item: { id: string; body: ItemBody } | string });
		const typed = sketched
			.filter(({ kind }) => kind === "shape")
			.map(({ item }) => item as { id: string; body: ItemBody });
		assert.ok(typed.length > 0 && typed.every(({ id }) => id === made?.id), "the text as typed, under its row's id");
		assert.deepEqual(typed.at(-1)?.body, { kind: "text", text: "Plan", size: 24 });
		await waitFor(() => assert.ok(sketched.some(({ kind, item }) => kind === "end" && item === made?.id)));
		assert.deepEqual(page.errors, []);
	});

	it("follows another's view from their chip, until the person moves the board", async () => {
		page = await componentPage({ builtIns: ["things", "transcript", "mentions", "preferences"] });
		const bea = {
			// A test's ids, as the server and a page mint them.
			tab: "t-bea",
			by: { kind: "person", person: "bea" },
			name: "Bea",
			viewport: { x: 1000, y: 2000, w: 400, h: 300 },
			cursor: null,
			since: 0,
		};
		page.render(<View calls={[]} here={[bea]} rows={[]} />);
		const camera = () => document.querySelector("[data-canvas-surface] > g")?.getAttribute("transform");
		const before = camera();
		await page.user.click(await shown('[data-canvas-present="person:bea"]'));
		await waitFor(() => assert.notEqual(camera(), before, "the camera moved to Bea's view"));
		assert.equal((await shown('[data-canvas-present="person:bea"]')).getAttribute("aria-pressed"), "true");
		await drag([[5, 5]]);
		await waitFor(() =>
			assert.equal(
				document.querySelector('[data-canvas-present="person:bea"]')?.getAttribute("aria-pressed"),
				"false",
			),
		);
		assert.deepEqual(page.errors, []);
	});

	it("opens an existing text's shared editor over it with the text tool, and closes it with a press on the board", async () => {
		page = await componentPage({ builtIns: ["things", "transcript", "mentions", "preferences"] });
		page.render(<View calls={[]} rows={[item("t", { kind: "text", text: "Kickoff", size: 20 }, 0, 0, 100, 25)]} />);
		await page.user.click(await shown('button[data-tool="text"]'));
		await drag([[10, 10]], '[data-item="t"]');
		await shown('[data-canvas-shared-text="t"]');
		assert.ok(document.querySelector('[data-item="t"]') === null, "the text shows in its editor alone");
		await drag([[300, 300]]);
		await waitFor(() => assert.ok(document.querySelector("[data-canvas-shared-text]") === null));
		assert.deepEqual(page.errors, []);
	});

	it("shows a reader no tools", async () => {
		page = await componentPage({ builtIns: ["things", "transcript", "mentions", "preferences"] });
		page.render(<View calls={[]} drawing={false} rows={[]} />);
		await shown("[data-canvas-bar]");
		assert.ok(document.querySelector("[data-tool]") === null, "no tools");
		assert.ok(document.querySelector("[data-canvas-undo]") === null, "no undo");
		assert.deepEqual(page.errors, []);
	});

	it("asks before Clear clears", async () => {
		page = await componentPage({ builtIns: ["things", "transcript", "mentions", "preferences"] });
		const calls: Call[] = [];
		page.render(<View admin calls={calls} rows={[]} />);
		await page.user.click(await shown("[data-canvas-clear]"));
		await page.user.click(await shown("[data-things-confirm-go]"));
		await waitFor(() => assert.deepEqual(methods(calls), ["clear"]));
		assert.deepEqual(page.errors, []);
	});
});
