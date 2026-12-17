import assert from "node:assert";
import { describe, it } from "node:test";
import { HStack } from "../src/components/h-stack.ts";
import { ScrollView } from "../src/components/scroll-view.ts";
import { Spacer } from "../src/components/spacer.ts";
import { Text } from "../src/components/text.ts";
import { VStack } from "../src/components/v-stack.ts";
import { renderLayoutFrame } from "../src/layout.ts";
import { encodeKitty, registerKittyImageMetadata } from "../src/terminal-image.ts";
import { type Component, Container } from "../src/tui.ts";
import { stripTerminalSequences } from "../src/utils.ts";

function visibleLines(lines: string[]): string[] {
	return lines.map((line) => stripTerminalSequences(line).trimEnd());
}

const WORDS = "one two three four five six seven eight nine ten";

/** First visible line of a 4-row frame of `scrollView` at `width`. */
function topLine(scrollView: ScrollView, width: number): string | undefined {
	return visibleLines(renderLayoutFrame(scrollView, width, 4, () => {}).lines)[0];
}

/** First row of `components[index]` when the components are stacked at `width`. */
function rowOf(components: readonly Component[], width: number, index: number): number {
	return components.slice(0, index).reduce((rows, component) => rows + component.render(width).length, 0);
}

describe("viewport layout", () => {
	it("allocates vertical grow space deterministically", () => {
		const frame = renderLayoutFrame(
			new VStack([
				{ component: new Text("top", 0, 0), basis: 1, shrink: 0 },
				{ component: new Text("body", 0, 0), basis: 0, grow: 1 },
			]),
			10,
			4,
			() => {},
		);

		assert.deepStrictEqual(
			frame.root.children.map((child) => child.rect.height),
			[1, 3],
		);
		assert.deepStrictEqual(visibleLines(frame.lines), ["top", "body", "", ""]);
	});

	// #9549: scroll frames reuse earlier output, but only the widths the previous frame used.
	it("reuses earlier frame output without accumulating widths", () => {
		const widths: number[] = [];
		const component = {
			render: (width: number) => {
				widths.push(width);
				return ["line"];
			},
			invalidate: () => {},
		};
		const first = renderLayoutFrame(component, 10, 2, () => {});
		const reused = renderLayoutFrame(component, 10, 2, () => {}, first.renderCache);
		assert.deepStrictEqual(widths, [10]);

		const narrower = renderLayoutFrame(component, 8, 2, () => {}, reused.renderCache);
		assert.deepStrictEqual(widths, [10, 8]);
		assert.deepStrictEqual([...narrower.renderCache.get(component)!.keys()], [8]);

		renderLayoutFrame(component, 10, 2, () => {}, narrower.renderCache);
		assert.deepStrictEqual(widths, [10, 8, 10]);
	});

	it("does not render fixed-basis scroll content during stack measurement", () => {
		let renderCount = 0;
		const transcript = new ScrollView({
			render: () => {
				renderCount += 1;
				return ["one", "two", "three"];
			},
			invalidate: () => {},
		});
		const root = new VStack([
			{ component: transcript, basis: 0, grow: 1 },
			{ component: new Text("dock", 0, 0), basis: "auto" },
		]);
		renderLayoutFrame(root, 10, 3, () => {});
		assert.strictEqual(renderCount, 1);
	});

	it("paints only clipped rows from very large scroll content", () => {
		const lineCount = 1_000_000_000;
		const lines: string[] = [];
		lines.length = lineCount;
		lines[lineCount - 4] = "before";
		lines[lineCount - 3] = "visible 1";
		lines[lineCount - 2] = "visible 2";
		lines[lineCount - 1] = "visible 3";
		const transcript = new ScrollView(
			{
				render: () => lines,
				invalidate: () => {},
			},
			{ follow: "end" },
		);

		const frame = renderLayoutFrame(transcript, 10, 3, () => {});
		assert.deepStrictEqual(visibleLines(frame.lines), ["visible 1", "visible 2", "visible 3"]);
	});

	it("shrinks entries to their minimum sizes", () => {
		const frame = renderLayoutFrame(
			new VStack([
				{ component: new Text("a1\na2\na3", 0, 0), shrink: 1, minSize: 1 },
				{ component: new Text("b1\nb2\nb3", 0, 0), shrink: 0 },
			]),
			10,
			4,
			() => {},
		);

		assert.deepStrictEqual(
			frame.root.children.map((child) => child.rect.height),
			[1, 3],
		);
		assert.deepStrictEqual(visibleLines(frame.lines), ["a1", "b1", "b2", "b3"]);
	});

	it("includes nested minimum sizes in intrinsic stack measurement", () => {
		const dock = new VStack([
			new Text("top1\ntop2\ntop3", 0, 0),
			{ component: new Text("selector", 0, 0), minSize: 3 },
			new Text("below", 0, 0),
			{ component: new Text("footer", 0, 0), minSize: 1 },
		]);
		const frame = renderLayoutFrame(
			new VStack([
				{ component: new Text("body", 0, 0), basis: 0, grow: 1, minSize: 1 },
				{ component: dock, basis: "auto", minSize: 1 },
			]),
			10,
			9,
			() => {},
		);

		assert.deepStrictEqual(visibleLines(frame.lines), [
			"body",
			"top1",
			"top2",
			"top3",
			"selector",
			"",
			"",
			"below",
			"footer",
		]);
	});

	it("omits gaps around invisible entries", () => {
		const stack = new VStack(
			[new Text("one", 0, 0), { component: new Text("hidden", 0, 0), visible: () => false }, new Text("two", 0, 0)],
			{ gap: 1 },
		);
		assert.deepStrictEqual(
			stack.render(10).map((line) => line.trimEnd()),
			["one", "", "two"],
		);
	});

	it("crops Kitty images at a scroll view's lower boundary", () => {
		const imageId = 124;
		const imageLine = encodeKitty("AAAA", { columns: 2, rows: 3, imageId, moveCursor: false });
		registerKittyImageMetadata({ imageId, columns: 2, rows: 3, widthPx: 100, heightPx: 100 });
		const transcript = new ScrollView({
			render: () => ["one", "two", imageLine, "", ""],
			invalidate: () => {},
		});
		const frame = renderLayoutFrame(
			new VStack([{ component: transcript, basis: 0, grow: 1 }, new Text("dock", 0, 0)]),
			20,
			4,
			() => {},
		);

		assert.ok(frame.lines[2]?.includes("y=0,h=34,r=1"));
	});

	it("composes horizontal children at allocated widths", () => {
		const frame = renderLayoutFrame(
			new HStack([
				{ component: new Text("left", 0, 0), basis: 6, shrink: 0 },
				{ component: new Text("right", 0, 0), basis: 6, shrink: 0 },
			]),
			12,
			1,
			() => {},
		);
		assert.deepStrictEqual(visibleLines(frame.lines), ["left  right"]);
	});

	it("does not paint zero-width horizontal children", () => {
		const frame = renderLayoutFrame(
			new HStack([
				{ component: new Text("hidden", 0, 0), basis: 0, shrink: 0 },
				{ component: new Text("shown", 0, 0), basis: 0, grow: 1 },
			]),
			5,
			1,
			() => {},
		);
		assert.deepStrictEqual(visibleLines(frame.lines), ["shown"]);
	});

	it("tracks follow-end state and returns unused scroll delta", () => {
		const scrollView = new ScrollView(new Text("1\n2\n3\n4\n5\n6", 0, 0), {
			follow: "end",
			primary: true,
		});
		renderLayoutFrame(scrollView, 10, 3, () => {});
		assert.strictEqual(scrollView.scrollTop, 3);
		assert.strictEqual(scrollView.isFollowingEnd, true);

		assert.strictEqual(scrollView.scrollBy(-2), 0);
		assert.strictEqual(scrollView.scrollTop, 1);
		assert.strictEqual(scrollView.isFollowingEnd, false);
		assert.strictEqual(scrollView.scrollBy(-3), -2);
		assert.strictEqual(scrollView.scrollTop, 0);
		assert.strictEqual(scrollView.scrollBy(10), 7);
		assert.strictEqual(scrollView.scrollTop, 3);
		assert.strictEqual(scrollView.isFollowingEnd, true);
	});

	// #13255: a width change rewraps the transcript; the text at the top stays at the top.
	it("keeps the top message in view when the width changes", () => {
		const messages = Array.from({ length: 10 }, (_, index) => new Text(`message ${index + 1} ${WORDS}`, 0, 0));
		const nested = new Container();
		for (const message of messages.slice(2)) nested.addChild(message);
		const document = new Container();
		document.addChild(messages[0]!);
		document.addChild(messages[1]!);
		document.addChild(nested);
		const scrollView = new ScrollView(document, { follow: "end", primary: true });

		topLine(scrollView, 30);
		scrollView.scrollTo(rowOf(messages, 30, 3));
		assert.strictEqual(topLine(scrollView, 30), "message 4 one two three four");
		assert.strictEqual(topLine(scrollView, 15), "message 4 one");
		assert.strictEqual(topLine(scrollView, 60), "message 4 one two three four five six seven eight nine ten");
		assert.strictEqual(scrollView.isFollowingEnd, false);

		topLine(scrollView, 15);
		scrollView.scrollTo(rowOf(messages, 15, 2) + 2);
		assert.strictEqual(topLine(scrollView, 15), "five six seven");
		assert.strictEqual(topLine(scrollView, 30), "five six seven eight nine ten");
		assert.strictEqual(topLine(scrollView, 15), "five six seven");
	});

	// #13255: rows of a message rewrap unevenly, so the row is found by the text above it, not by a fraction of rows.
	it("finds the top row inside a message by the text above it", () => {
		const long = "alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike";
		const messages = [
			new Text(`a\nb\nc\n${long}`, 0, 0),
			...Array.from({ length: 6 }, (_, index) => new Text(`message ${index + 2} ${WORDS}`, 0, 0)),
		];
		const document = new Container();
		for (const message of messages) document.addChild(message);
		const scrollView = new ScrollView(document, { follow: "end", primary: true });

		topLine(scrollView, 30);
		scrollView.scrollTo(4);
		assert.strictEqual(topLine(scrollView, 30), "foxtrot golf hotel india");
		// A fraction of the message's rows (row 4 of 6 at width 30, of 9 at width 15) would show row 6: "golf hotel".
		assert.strictEqual(topLine(scrollView, 15), "echo foxtrot");
		// Resizing back returns to the same row, not to the row holding "echo".
		assert.strictEqual(topLine(scrollView, 30), "foxtrot golf hotel india");

		// Scrolling between resizes takes a new anchor, also when it comes back to the same row.
		assert.strictEqual(topLine(scrollView, 15), "echo foxtrot");
		scrollView.scrollBy(1);
		scrollView.scrollBy(-1);
		assert.strictEqual(topLine(scrollView, 30), "alpha bravo charlie delta echo");
		assert.strictEqual(topLine(scrollView, 15), "echo foxtrot");
		scrollView.scrollBy(3);
		assert.strictEqual(topLine(scrollView, 15), "kilo lima mike");
		assert.strictEqual(topLine(scrollView, 30), "juliet kilo lima mike");
	});

	// #13255: a rule's length follows the width, so its characters are not counted as text.
	it("does not count box-drawing decorations as text", () => {
		const body = new Text(WORDS, 0, 0);
		const ruled: Component = { render: (width) => ["─".repeat(width), ...body.render(width)], invalidate: () => {} };
		const document = new Container();
		document.addChild(ruled);
		for (let index = 0; index < 6; index++) document.addChild(new Text(`message ${index + 2} ${WORDS}`, 0, 0));
		const scrollView = new ScrollView(document, { follow: "end", primary: true });

		topLine(scrollView, 15);
		scrollView.scrollTo(2);
		assert.strictEqual(topLine(scrollView, 15), "four five six");
		assert.strictEqual(topLine(scrollView, 30), "one two three four five six");
	});

	// #13255: each of several blank rows keeps its place.
	it("keeps the place among blank rows", () => {
		const messages: Component[] = Array.from(
			{ length: 8 },
			(_, index) => new Text(`message ${index + 1} ${WORDS}`, 0, 0),
		);
		messages.splice(3, 0, new Spacer(3));
		const document = new Container();
		for (const message of messages) document.addChild(message);
		const scrollView = new ScrollView(document, { follow: "end", primary: true });

		topLine(scrollView, 30);
		scrollView.scrollTo(rowOf(messages, 30, 3) + 1);
		topLine(scrollView, 30);
		topLine(scrollView, 15);
		assert.strictEqual(scrollView.scrollTop, rowOf(messages, 15, 3) + 1);
	});

	// #13255: a resize that reaches the end does not start following it, and resizing back returns to the anchor.
	it("does not follow the end after a resize reaches it", () => {
		const messages = Array.from({ length: 4 }, (_, index) => new Text(`message ${index + 1} ${WORDS}`, 0, 0));
		const document = new Container();
		for (const message of messages) document.addChild(message);
		const scrollView = new ScrollView(document, { follow: "end", primary: true });

		topLine(scrollView, 15);
		scrollView.scrollTo(rowOf(messages, 15, 2));
		assert.strictEqual(topLine(scrollView, 15), "message 3 one");
		topLine(scrollView, 60);
		assert.strictEqual(scrollView.isFollowingEnd, false);
		assert.strictEqual(topLine(scrollView, 15), "message 3 one");

		// New content at the end does not scroll a view that reached the end by resizing.
		topLine(scrollView, 60);
		document.addChild(new Text("message 5", 0, 0));
		assert.strictEqual(topLine(scrollView, 60), "message 1 one two three four five six seven eight nine ten");
		assert.strictEqual(scrollView.isFollowingEnd, false);
	});

	// #13255: the same component instance shown more than once is told apart by its place in the tree.
	it("anchors a repeated component instance at its own place", () => {
		const separator = new Text("---", 0, 0);
		const document = new Container();
		for (let index = 0; index < 8; index++) {
			document.addChild(separator);
			document.addChild(new Text(`message ${index + 1} ${WORDS}`, 0, 0));
		}
		const scrollView = new ScrollView(document, { follow: "end", primary: true });

		topLine(scrollView, 30);
		scrollView.scrollTo(rowOf(document.children, 30, 6));
		const at = (width: number): string[] =>
			visibleLines(renderLayoutFrame(scrollView, width, 4, () => {}).lines).slice(0, 2);
		assert.deepStrictEqual(at(30), ["---", "message 4 one two three four"]);
		assert.deepStrictEqual(at(15), ["---", "message 4 one"]);
	});

	// #13255: wrappers around the content's render() and the view's updateLayout() that keep the rows keep the anchoring.
	it("anchors through wrappers of render() and updateLayout()", () => {
		const messages = Array.from({ length: 10 }, (_, index) => new Text(`message ${index + 1} ${WORDS}`, 0, 0));
		const document = new Container();
		for (const message of messages) document.addChild(message);
		const render = document.render;
		document.render = (width) => render.call(document, width).map((line) => `\x1b[1m${line}\x1b[22m`);
		const scrollView = new ScrollView(document, { follow: "end", primary: true });
		const updateLayout = scrollView.updateLayout;
		scrollView.updateLayout = (contentHeight: number, viewportHeight: number, requestRender: () => void) =>
			updateLayout.call(scrollView, contentHeight, viewportHeight, requestRender);

		topLine(scrollView, 30);
		scrollView.scrollTo(rowOf(messages, 30, 3));
		assert.strictEqual(topLine(scrollView, 30), "message 4 one two three four");
		assert.strictEqual(topLine(scrollView, 15), "message 4 one");
	});

	// #13255: a container whose render() adds or removes rows has no child lines matching them to anchor in.
	it("keeps the row index when the content's rows differ from its child lines", () => {
		const messages = Array.from({ length: 10 }, (_, index) => new Text(`message ${index + 1} ${WORDS}`, 0, 0));
		const document = new Container();
		for (const message of messages) document.addChild(message);
		const render = document.render;
		document.render = (width) => ["header", ...render.call(document, width)];
		const scrollView = new ScrollView(document, { follow: "end", primary: true });

		topLine(scrollView, 30);
		scrollView.scrollTo(5);
		topLine(scrollView, 30);
		topLine(scrollView, 15);
		assert.strictEqual(scrollView.scrollTop, 5);
	});

	// #13255: when the component at the top was replaced in the same frame, the row index is kept as before.
	it("keeps the row index when the top component is gone", () => {
		const messages = Array.from({ length: 8 }, (_, index) => new Text(`message ${index + 1} ${WORDS}`, 0, 0));
		const document = new Container();
		for (const message of messages) document.addChild(message);
		const scrollView = new ScrollView(document, { follow: "end", primary: true });

		topLine(scrollView, 30);
		const row = rowOf(messages, 30, 3);
		scrollView.scrollTo(row);
		document.children[3] = new Text(`replaced ${WORDS}`, 0, 0);
		topLine(scrollView, 15);
		assert.strictEqual(scrollView.scrollTop, row);
	});

	it("renders a proportional glyph scrollbar with an expanded active thumb", async () => {
		const sourceLines = ["abcd界", "abcde2", "abcde3", "abcde4", "abcde5", "abcde6", "abcde7", "abcde8"];
		const contentBackground = "\x1b[42m";
		const trackColor = "\x1b[38;5;2m";
		const thumbColor = "\x1b[38;5;1m";
		const scrollbarTrackStyle = (text: string) => `${trackColor}${text}\x1b[39m`;
		const scrollbarThumbStyle = (text: string) => `${thumbColor}${text}\x1b[39m`;
		const content = new Text(sourceLines.join("\n"), 0, 0, (text) => `${contentBackground}${text}\x1b[49m`);
		const scrollView = new ScrollView(content, {
			scrollbar: "auto",
			scrollbarTrackStyle,
			scrollbarThumbStyle,
			scrollbarHideDelayMs: 10,
		});
		const render = () => renderLayoutFrame(scrollView, 6, 4, () => {}).lines;
		const visible = (lines: string[]) => lines.map(stripTerminalSequences);

		let lines = render();
		assert.deepStrictEqual(visible(lines), sourceLines.slice(0, 4));

		scrollView.scrollBy(2);
		lines = render();
		assert.deepStrictEqual(visible(lines), ["abcde│", "abcde┃", "abcde┃", "abcde│"]);
		assert.deepStrictEqual(
			lines.map((line) => line.includes(trackColor)),
			[true, false, false, true],
		);
		assert.deepStrictEqual(
			lines.map((line) => line.includes(thumbColor)),
			[false, true, true, false],
		);

		scrollView.setScrollbarActive(true);
		lines = render();
		assert.deepStrictEqual(visible(lines), ["abcde│", "abcde█", "abcde█", "abcde│"]);
		assert.deepStrictEqual(
			lines.map((line) => line.includes(thumbColor)),
			[false, true, true, false],
		);
		assert.ok(lines[1]!.lastIndexOf(contentBackground) < lines[1]!.lastIndexOf(thumbColor));

		scrollView.setScrollbarActive(false);
		await new Promise((resolve) => setTimeout(resolve, 30));
		lines = render();
		assert.deepStrictEqual(visible(lines), sourceLines.slice(2, 6));

		scrollView.scrollToEnd();
		lines = render();
		assert.deepStrictEqual(visible(lines), ["abcde│", "abcde│", "abcde┃", "abcde┃"]);

		scrollView.scrollToStart();
		lines = render();
		assert.strictEqual(visible(lines)[0], "abcd ┃");

		const followedContent = new Text(sourceLines.join("\n"), 0, 0);
		const followed = new ScrollView(followedContent, {
			follow: "end",
			scrollbar: "auto",
			scrollbarTrackStyle,
			scrollbarThumbStyle,
		});
		renderLayoutFrame(followed, 6, 4, () => {});
		assert.strictEqual(followed.scrollTop, 4);
		followedContent.setText(`${sourceLines.join("\n")}\nabcde9`);
		const growthFrame = renderLayoutFrame(followed, 6, 4, () => {});
		assert.strictEqual(followed.scrollTop, 5);
		assert.ok(growthFrame.lines.every((line) => !/[│┃]/.test(stripTerminalSequences(line))));

		const fittingContent = new Text("1\n2", 0, 0);
		const automatic = new ScrollView(fittingContent, { scrollbar: "auto", scrollbarThumbStyle });
		renderLayoutFrame(automatic, 6, 4, () => {});
		automatic.scrollBy(1);
		assert.ok(
			renderLayoutFrame(automatic, 6, 4, () => {}).lines.every((line) => !/[│┃]/.test(stripTerminalSequences(line))),
		);

		const alwaysFitting = new ScrollView(fittingContent, { scrollbar: "always", scrollbarThumbStyle });
		const alwaysFittingFrame = renderLayoutFrame(alwaysFitting, 6, 4, () => {});
		assert.strictEqual(alwaysFittingFrame.root.children[0]?.rect.width, 5);
		assert.ok(visible(alwaysFittingFrame.lines).every((line) => line.endsWith("┃")));

		const alwaysOverflowing = new ScrollView(content, {
			scrollbar: "always",
			scrollbarTrackStyle,
			scrollbarThumbStyle,
		});
		const alwaysOverflowingFrame = renderLayoutFrame(alwaysOverflowing, 6, 4, () => {});
		assert.strictEqual(alwaysOverflowingFrame.root.children[0]?.rect.width, 5);
		assert.strictEqual(visible(alwaysOverflowingFrame.lines).filter((line) => line.endsWith("┃")).length, 2);
		assert.strictEqual(visible(alwaysOverflowingFrame.lines).filter((line) => line.endsWith("│")).length, 2);
		for (const line of alwaysOverflowingFrame.lines) {
			const scrollbarStyleIndex = Math.max(line.lastIndexOf(trackColor), line.lastIndexOf(thumbColor));
			const reservedColumnResetIndex = line.lastIndexOf("\x1b[0m\x1b]8;;\x07", scrollbarStyleIndex);
			assert.ok(reservedColumnResetIndex > line.lastIndexOf(contentBackground));
		}

		const thumbHeightFor = (contentHeight: number) => {
			const sized = new ScrollView(new Text(Array.from({ length: contentHeight }, () => "x").join("\n"), 0, 0), {
				scrollbar: "auto",
				scrollbarThumbStyle,
			});
			renderLayoutFrame(sized, 6, 20, () => {});
			sized.scrollBy(1);
			return renderLayoutFrame(sized, 6, 20, () => {}).lines.filter((line) =>
				stripTerminalSequences(line).endsWith("┃"),
			).length;
		};
		assert.strictEqual(thumbHeightFor(21), 19);
		assert.strictEqual(thumbHeightFor(40), 10);
		assert.strictEqual(thumbHeightFor(100), 4);
		assert.strictEqual(thumbHeightFor(400), 2);
	});

	it("preserves only the underlying background beneath overlay scrollbar glyphs", () => {
		const background = "\x1b[42m";
		const borderForeground = "\x1b[31m";
		const content = {
			render: (width: number) =>
				Array.from(
					{ length: 8 },
					() => `${background}${"x".repeat(width - 1)}${borderForeground}│\x1b[39m\x1b[49m`,
				),
			invalidate: () => {},
		};
		const scrollView = new ScrollView(content, {
			scrollbar: "auto",
			scrollbarTrackStyle: (text) => text,
			scrollbarThumbStyle: (text) => text,
		});
		renderLayoutFrame(scrollView, 6, 4, () => {});
		scrollView.scrollBy(1);
		const frame = renderLayoutFrame(scrollView, 6, 4, () => {});

		assert.deepStrictEqual(frame.lines.map(stripTerminalSequences), ["xxxxx│", "xxxxx┃", "xxxxx┃", "xxxxx│"]);
		for (const line of frame.lines) {
			assert.ok(line.includes(background));
			assert.ok(!line.includes(borderForeground));
			assert.ok(line.includes(`\x1b[0m\x1b]8;;\x07${background}`));
		}
	});

	it("updates reserved scrollbar layout at runtime", () => {
		const scrollView = new ScrollView(new Text("123456", 0, 0), { scrollbar: "always" });
		const render = () => renderLayoutFrame(new HStack([scrollView], { align: "start" }), 6, 2, () => {});
		const always = render();
		assert.deepStrictEqual(visibleLines(always.lines), ["12345┃", "6    ┃"]);
		assert.strictEqual(always.root.children[0]?.rect.width, 6);
		assert.strictEqual(always.root.children[0]?.children[0]?.rect.width, 5);

		scrollView.setScrollbar("hidden");
		assert.strictEqual(render().root.children[0]?.children[0]?.rect.width, 6);
		assert.strictEqual(scrollView.isScrollbarVisible, false);
	});

	it("measures nested scroll content from constrained child geometry", () => {
		const inner = new ScrollView(new Text("1\n2\n3\n4\n5\n6", 0, 0));
		const outer = new ScrollView(new VStack([{ component: inner, basis: 2 }, new Text("tail", 0, 0)]));
		renderLayoutFrame(outer, 10, 2, () => {});

		assert.strictEqual(inner.viewportHeight, 2);
		assert.strictEqual(outer.scrollBy(10), 9);
		assert.strictEqual(outer.scrollTop, 1);
	});

	it("rebuilds geometry after content changes", () => {
		const text = new Text("one", 0, 0);
		const root = new VStack([text]);
		const first = renderLayoutFrame(root, 10, 4, () => {});
		text.setText("one\ntwo\nthree");
		const second = renderLayoutFrame(root, 10, 4, () => {});

		assert.strictEqual(first.root.children[0]?.lines?.length, 1);
		assert.strictEqual(second.root.children[0]?.lines?.length, 3);
	});
});
