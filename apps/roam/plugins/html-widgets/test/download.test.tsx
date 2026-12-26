// The question before a widget's file is saved (`download.tsx`, `widget-frame.tsx`) in a page, over a real widget whose own
// script calls `pi.download` in its sandboxed frame: the page asks with the cleaned name and the size; Save, and nothing
// before it, starts one download from the page, its bytes as given and of no type, and answers the widget `true`;
// Cancel and Back start none and answer `false`; an ask while one is open is refused; the question goes with its frame; a message from
// another window, one that is no download, and a widget behind another pane ask nothing. The download itself is caught
// at the link's click: what a browser then does with it is the browser's.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { ownerCalls } from "../../../test/owner-calls.node.ts";
import { present, worldPage } from "../../../test/world-page.tsx";
import { type WidgetId, WidgetKind } from "../contract.ts";
import { BRIDGE_CHANNEL } from "../own.ts";
import { WIDGET_READ, WidgetScreen } from "../widget-view.tsx";

/** A widget that asks to save each file it is told to and tells what became of it, and posts what it is told to say. */
const HTML = `<!doctype html><html><body><p>Table</p><script>
addEventListener("message", ({ data }) => {
	if (data.say) parent.postMessage(data.say, "*");
	if (data.save) pi.download(new Blob([data.text], { type: "text/html" }), data.save).then(
		(saved) => parent.postMessage({ told: data.save + ": " + saved }, "*"),
		(error) => parent.postMessage({ told: data.save + ": " + error.message }, "*"),
	);
});
parent.postMessage({ told: "listening" }, "*");
</script></body></html>`;

/** What the widget told, in order. */
let told: string[] = [];
const listen = ({ data }: MessageEvent) => {
	if (typeof data?.told === "string") told.push(data.told);
};
beforeEach(() => {
	told = [];
	window.addEventListener("message", listen);
});
afterEach(() => window.removeEventListener("message", listen));

const QUESTION = "[data-html-widgets-download]";
const question = () => document.querySelector(QUESTION);

function View(props: { readonly version: number; readonly widget: WidgetId; readonly page: ComponentPage }) {
	const { version, widget, page } = props;
	const hold = useThing(WidgetKind, page.team, widget, WIDGET_READ);
	if (hold.kind !== "ready") return null;
	const route = { value: version, inner: [], go: () => {}, replace: () => {} };
	return <WidgetScreen held={hold.held} route={route} thing={widget} workspace={page.team} />;
}

/** The page of a Viewer with version 1 of a widget of two versions listening, and each download the page starts. */
async function opened(t: TestContext, viewport = DESKTOP) {
	const { page, widget } = await worldPage(
		{ viewport, as: "viewer", builtIns: ["things"] },
		async ({ team, thing }) => {
			const widget = (await thing(WidgetKind, "Table", team, { html: HTML })) as WidgetId;
			await ownerCalls(WidgetKind.name, { workspace: team, thing: widget }, "writeVersion", { html: HTML });
			return { widget };
		},
	);
	const downloads: { readonly name: string; readonly href: string }[] = [];
	t.mock.method(HTMLAnchorElement.prototype, "click", function (this: HTMLAnchorElement) {
		downloads.push({ name: this.download, href: this.href });
	});
	const show = (version: number, hidden = false) =>
		page.render(
			<div style={{ display: hidden ? "none" : "flex", blockSize: "20rem" }}>
				<View page={page} version={version} widget={widget} />
			</div>,
		);
	show(1);
	const frame = (await present('iframe[data-html-widgets-frame="1"]')) as HTMLIFrameElement;
	await waitFor(() => assert.deepEqual(told, ["listening"]));
	told = [];
	const inside = frame.contentWindow!;
	return {
		page,
		show,
		downloads,
		inside,
		/** Has the widget's script ask to save `text` as `name`. */
		asks: (name: string, text = "") => inside.postMessage({ save: name, text }, "*"),
	};
}

describe("the question before a widget's file is saved", () => {
	for (const viewport of [DESKTOP, PHONE])
		it(`says the name as it will be and the size; Save downloads the bytes once (${viewport.phone ? "phone" : "desktop"})`, async (t) => {
			const { page, downloads, asks } = await opened(t, viewport);
			const html = `<script>alert(1)</script>${" ".repeat(1_475)}`;
			asks("../invoice\u202Egpj.html", html);
			await present(`${QUESTION}[data-open]`);
			assert.equal(question()!.querySelector("bdi")!.textContent, "_invoicegpj.html");
			assert.match(question()!.textContent!, /1\.5 kB/);
			assert.equal(downloads.length, 0, "nothing before Save");
			await page.user.click(await present("[data-things-confirm-go]"));
			await waitFor(() => assert.deepEqual(told, ["../invoice\u202Egpj.html: true"]));
			assert.deepEqual(
				downloads.map(({ name }) => name),
				["_invoicegpj.html"],
			);
			// Still there after the click, for a browser that reads it later; of no type, so no page.
			const saved = await (await fetch(downloads[0]!.href)).blob();
			assert.equal(saved.type, "application/octet-stream");
			assert.equal(await saved.text(), html);
			await waitFor(() => assert.ok(question() === null));
		});

	it("downloads nothing at Cancel or Back, and answers false; the next ask is asked anew", async (t) => {
		const { page, downloads, asks } = await opened(t);
		asks("one.txt");
		await page.user.click(await present("[data-things-confirm-cancel]"));
		await waitFor(() => assert.deepEqual(told, ["one.txt: false"]));
		await waitFor(() => assert.ok(question() === null));
		asks("two.txt");
		await present(`${QUESTION}[data-open]`);
		history.back();
		await waitFor(() => assert.deepEqual(told, ["one.txt: false", "two.txt: false"]));
		await waitFor(() => assert.ok(question() === null));
		assert.deepEqual(downloads, []);
	});

	it("is one at a time: an ask while one is open is refused, the open one stays", async (t) => {
		const { page, downloads, asks } = await opened(t);
		asks("one.txt");
		asks("two.txt");
		await waitFor(() => assert.deepEqual(told, ["two.txt: pi.download: another file waits for the person's answer"]));
		await present(`${QUESTION}[data-open]`);
		assert.equal(document.querySelectorAll(QUESTION).length, 1);
		assert.equal(question()!.querySelector("bdi")!.textContent, "one.txt");
		await page.user.click(await present("[data-things-confirm-go]"));
		await waitFor(() => assert.equal(told.at(-1), "one.txt: true"));
		assert.deepEqual(
			downloads.map(({ name }) => name),
			["one.txt"],
		);
	});

	it("goes with its frame: another version shown takes it away, nothing saved", async (t) => {
		const { page, show, downloads, asks } = await opened(t);
		asks("one.txt");
		await present(`${QUESTION}[data-open]`);
		show(2);
		await present('iframe[data-html-widgets-frame="2"]');
		await waitFor(() => assert.ok(question() === null, "no question of the frame before"));
		await waitFor(() => assert.deepEqual(told, ["listening"]));
		await page.loaded();
		// And the new version may ask.
		const next = document.querySelector<HTMLIFrameElement>("iframe[data-html-widgets-frame]")!;
		next.contentWindow!.postMessage({ save: "two.txt", text: "" }, "*");
		await waitFor(() => assert.equal(question()?.querySelector("bdi")?.textContent, "two.txt"));
		assert.deepEqual(downloads, []);
	});
});

describe("what asks nothing", () => {
	it("is a message from another window, and one that is no download", async (t) => {
		const { inside, asks } = await opened(t);
		const message = { channel: BRIDGE_CHANNEL, kind: "download", id: "1", name: "spoofed.txt" };
		window.postMessage({ ...message, file: new Blob([]) }, "*");
		inside.postMessage({ say: { ...message, file: "text" } }, "*");
		// Both came before this one, which would be refused had either asked.
		asks("real.txt");
		await waitFor(() => assert.equal(question()?.querySelector("bdi")?.textContent, "real.txt"));
		assert.deepEqual(told, []);
	});

	it("is a widget behind another pane: it is told so", async (t) => {
		const { show, asks } = await opened(t);
		show(1, true);
		await waitFor(() => assert.equal(document.querySelector("iframe")!.checkVisibility(), false));
		asks("hidden.txt");
		await waitFor(() => assert.deepEqual(told, ["hidden.txt: pi.download: the widget is behind another pane"]));
		assert.ok(question() === null);
	});
});
