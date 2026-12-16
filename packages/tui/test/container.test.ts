import assert from "node:assert";
import { describe, it } from "node:test";
import { Box } from "../src/components/box.ts";
import { Spacer } from "../src/components/spacer.ts";
import { Text } from "../src/components/text.ts";
import { ChildLines, Container, type TuiMouseEvent } from "../src/tui.ts";

function wheelAt(y: number, width: number, height: number): TuiMouseEvent {
	return {
		type: "wheel",
		button: "none",
		x: 0,
		y,
		screenX: 0,
		screenY: y,
		width,
		height,
		shift: false,
		alt: false,
		ctrl: false,
		wheelDelta: 1,
	};
}

// #9549: copying every transcript line on every frame made long fullscreen transcripts expensive.
describe("container output reuse", () => {
	it("returns the same lines while children are unchanged", () => {
		const text = new Text("hello", 0, 0);
		const inner = new Container();
		inner.addChild(text);
		inner.addChild(new Spacer(1));
		const outer = new Container();
		outer.addChild(inner);

		const first = outer.render(20);
		assert.strictEqual(outer.render(20), first);

		text.setText("changed");
		const changed = outer.render(20);
		assert.notStrictEqual(changed, first);
		assert.deepStrictEqual(
			changed.map((line) => line.trimEnd()),
			["changed", ""],
		);
		assert.deepStrictEqual(
			first.map((line) => line.trimEnd()),
			["hello", ""],
		);
	});

	it("re-renders when children are added or the width changes", () => {
		const container = new Container();
		container.addChild(new Text("a", 0, 0));
		const first = container.render(20);
		container.addChild(new Text("b", 0, 0));
		assert.deepStrictEqual(
			container.render(20).map((line) => line.trimEnd()),
			["a", "b"],
		);
		assert.notStrictEqual(container.render(10), first);
	});

	it("reuses box output while its children are unchanged", () => {
		const text = new Text("boxed", 0, 0);
		const box = new Box(1, 0);
		box.addChild(text);
		const first = box.render(20);
		assert.strictEqual(box.render(20), first);
		text.setText("next");
		assert.notStrictEqual(box.render(20), first);
	});

	it("compares a child by identity again after it returned new equal lines", () => {
		const lines = ["same"];
		let current = lines;
		const child = { render: () => current, invalidate: () => {} };
		const container = new Container();
		container.addChild(child);
		container.addChild(new Text("tail", 0, 0));
		const first = container.render(20);

		// A new array with equal lines, e.g. after invalidate(): the output stays, and the entry takes the new array.
		current = ["same"];
		assert.strictEqual(container.render(20), first);
		const comparisons = countComparisons(current, () => container.render(20));
		assert.strictEqual(comparisons, 0);
	});

	it("builds changed output from this frame's child lines", () => {
		const head = new Text("head", 0, 0);
		const tail = new Text("tail", 0, 0);
		const container = new Container();
		container.addChild(head);
		container.addChild(tail);
		container.render(20);

		tail.setText("changed");
		assert.deepStrictEqual(
			container.render(20).map((line) => line.trimEnd()),
			["head", "changed"],
		);
		head.setText("first\nsecond");
		assert.deepStrictEqual(
			container.render(20).map((line) => line.trimEnd()),
			["first", "second", "changed"],
		);
	});

	it("renders a spacer's row count like before and keeps its array", () => {
		const rows = (lines: number) => new Spacer(lines).render(10).length;
		assert.deepStrictEqual([rows(0), rows(-1), rows(Number.NaN), rows(1.5), rows(2)], [0, 0, 0, 2, 2]);
		const spacer = new Spacer(2);
		assert.strictEqual(spacer.render(10), spacer.render(20));
		spacer.setLines(3);
		assert.strictEqual(spacer.render(10).length, 3);
	});

	it("does not call the background function while box output is reused", () => {
		let calls = 0;
		const box = new Box(1, 0, (text) => {
			calls++;
			return `[${text}]`;
		});
		box.addChild(new Text("boxed", 0, 0));
		const first = box.render(20);
		const callsAfterFirst = calls;
		assert.strictEqual(box.render(20), first);
		assert.strictEqual(calls, callsAfterFirst);
	});

	it("renders a box again for a new background function or after invalidate", () => {
		let color = "red";
		const bg = (text: string) => `<${color}>${text}`;
		const box = new Box(0, 0, bg);
		box.addChild(new Text("x", 0, 0));
		assert.ok(box.render(10)[0]!.startsWith("<red>"));

		// Without a call, a change in what the function reads keeps the output: a theme change invalidates.
		color = "blue";
		assert.ok(box.render(10)[0]!.startsWith("<red>"));
		box.invalidate();
		assert.ok(box.render(10)[0]!.startsWith("<blue>"));

		// Setting the same function again paints again, like Text.setCustomBgFn().
		color = "yellow";
		box.setBgFn(bg);
		assert.ok(box.render(10)[0]!.startsWith("<yellow>"));

		box.setBgFn((text) => `<green>${text}`);
		assert.ok(box.render(10)[0]!.startsWith("<green>"));
	});

	it("joins nested plain containers once, at the outermost container", () => {
		const message = new Text("message", 0, 0);
		const chat = new Container();
		chat.addChild(message);
		const document = new Container();
		document.addChild(new Text("header", 0, 0));
		document.addChild(chat);

		let first: readonly string[] = [];
		let changed: readonly string[] = [];
		const joins = countJoins(() => {
			first = document.render(20);
			message.setText("changed");
			changed = document.render(20);
		});
		assert.deepStrictEqual(
			first.map((line) => line.trimEnd()),
			["header", "message"],
		);
		assert.deepStrictEqual(
			changed.map((line) => line.trimEnd()),
			["header", "changed"],
		);
		// One join per frame, by the outer container; the inner one never builds its own array.
		assert.strictEqual(joins, 2);
		// Rendering the inner container directly still works.
		assert.deepStrictEqual(
			chat.render(20).map((line) => line.trimEnd()),
			["changed"],
		);
	});

	it("reads a nested container through a render() patched onto the prototype", () => {
		const inner = new Container();
		inner.addChild(new Text("x", 0, 0));
		const outer = new Container();
		outer.addChild(inner);
		const render = Container.prototype.render;
		Container.prototype.render = function (this: Container, width: number) {
			return render.call(this, width).map((line) => `*${line}`);
		};
		try {
			assert.deepStrictEqual(
				outer.render(10).map((line) => line.trimEnd()),
				["**x"],
			);
		} finally {
			Container.prototype.render = render;
		}
	});

	it("keeps the outer lines while a nested container is unchanged", () => {
		const chat = new Container();
		chat.addChild(new Text("message", 0, 0));
		const document = new Container();
		document.addChild(chat);
		document.addChild(new Spacer(1));
		const first = document.render(20);
		assert.strictEqual(document.render(20), first);
		chat.addChild(new Text("next", 0, 0));
		assert.deepStrictEqual(
			document.render(20).map((line) => line.trimEnd()),
			["message", "next", ""],
		);
	});

	it("does not take apart a container subclass with its own render", () => {
		class Prefixed extends Container {
			override render(width: number): readonly string[] {
				return super.render(width).map((line) => `> ${line}`);
			}
		}
		const quoted = new Prefixed();
		quoted.addChild(new Text("quoted", 0, 0));
		const outer = new Container();
		outer.addChild(quoted);
		assert.deepStrictEqual(
			outer.render(20).map((line) => line.trimEnd()),
			["> quoted"],
		);
	});

	it("dispatches mouse events into nested plain containers", () => {
		const hits: string[] = [];
		const target = (name: string) => ({
			render: () => [name],
			invalidate: () => {},
			handleMouse: () => {
				hits.push(name);
				return { handled: true };
			},
		});
		const inner = new Container();
		inner.addChild(target("a"));
		inner.addChild(target("b"));
		const outer = new Container();
		outer.addChild(target("top"));
		outer.addChild(inner);
		outer.render(20);
		outer.handleMouse(wheelAt(2, 20, 3));
		outer.handleMouse(wheelAt(0, 20, 3));
		assert.deepStrictEqual(hits, ["b", "top"]);
	});

	it("dispatches mouse events by the rendered child heights", () => {
		const hits: string[] = [];
		const target = (name: string, lines: number) => ({
			render: () => Array.from({ length: lines }, () => name),
			invalidate: () => {},
			handleMouse: () => {
				hits.push(name);
				return { handled: true };
			},
		});
		const container = new Container();
		container.addChild(target("first", 2));
		container.addChild(target("second", 1));
		container.render(20);
		container.handleMouse(wheelAt(2, 20, 3));
		container.handleMouse(wheelAt(1, 20, 3));
		assert.deepStrictEqual(hits, ["second", "first"]);
	});
});

/** Count element reads of `lines` while `run` runs; zero means it was only compared by identity. */
function countComparisons(lines: string[], run: () => void): number {
	let reads = 0;
	const original = lines[0];
	Object.defineProperty(lines, 0, {
		get: () => {
			reads++;
			return original;
		},
	});
	run();
	return reads;
}

/** Count calls of ChildLines.joinLines() while `run` runs. */
function countJoins(run: () => void): number {
	let joins = 0;
	const join = ChildLines.prototype.joinLines;
	ChildLines.prototype.joinLines = function (this: ChildLines) {
		joins++;
		return join.call(this);
	};
	try {
		run();
	} finally {
		ChildLines.prototype.joinLines = join;
	}
	return joins;
}
