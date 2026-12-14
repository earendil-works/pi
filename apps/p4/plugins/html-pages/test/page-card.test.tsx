// The page tools' cards (`page-card.tsx`) on page stand-ins: a done `make` or `edit` draws the version the call wrote
// (from its answer, the page from its answer or its arguments) under the page's name, the version and Open (a link to
// the page where the transcript has no session area), its frame loading the address `frame` answers for that version;
// a call still running, or one without a version in its answer, draws nothing; a reader not let in on the page sees no
// card. A card mounted again starts at the height its page last reported for that version, and the heights go with
// their host.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, NO_TIME } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, type StandInPlace, standIn } from "@earendil-works/p4/v1/testing/page";
import type { NestedCall } from "@earendil-works/p4/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { collected } from "../../../test/until.ts";
import { HtmlPagesKind, type PageId } from "../contract.ts";
import { BRIDGE_CHANNEL } from "../own.ts";
import { EDIT_TOOL, heightsOf, MAKE_CARD, MAKE_TOOL, WRITE_CARD } from "../page-card.tsx";

const pi = ids.workspace("pi");
const session = ids.session("charts");
const page = ids.thing("q3") as string as PageId;
const other = ids.thing("q4") as string as PageId;

/** The session holding the pages Q3 (`ticks` are Anna's on it; none: not let in) and Q4 (Anna reads it). */
function tree(ticks: readonly string[]): StandInPlace {
	return {
		workspace: pi,
		kind: ids.kind("pi.things.pi"),
		name: "Root",
		ticks: "inert",
		children: [
			{
				workspace: session,
				kind: ids.kind("pi.sessions.session"),
				name: "Charts",
				ticks: [],
				things: [
					{ thing: page, kind: HtmlPagesKind.name, name: "Q3 chart", ticks: [...ticks] },
					{ thing: other, kind: HtmlPagesKind.name, name: "Q4 chart", ticks: ["read"] },
				],
			},
		],
	};
}

/** A script's call of `tool`, done with `output` (the tool's answer as text) and `args`. */
function call(tool: string, output: string, args: object, status: NestedCall["status"] = "done"): NestedCall {
	return {
		name: tool,
		toolCall: "c1",
		depth: 1,
		args: { kind: "object", value: args as NestedCall["args"] extends { value: infer V } ? V : never },
		status,
		session,
		output,
	};
}

describe("the page tools' cards", () => {
	let shown: PageStandIns | undefined;
	afterEach(async () => {
		await shown?.close(context);
		shown = undefined;
	});

	/** Anna's page with `ticks` on Q3, its object answering `frame` with an address naming the version asked. */
	const opened = (ticks: readonly string[]) =>
		pageStandIns(
			{
				as: { person: ids.person("anna"), name: "Anna" },
				tree: tree(ticks),
				builtIns: ["things"],
				serve: [
					standIn(HtmlPagesKind, () => ({
						newest: () => constant({ version: 2, writtenAt: NO_TIME }),
						errors: () => constant({ version: 2, errors: [] }),
						readVersion: async () => ({ version: 2, writtenAt: NO_TIME, html: "<p>q3</p>" }),
						frame: async ({ version }) => ({ version: version ?? 2, url: `/frame-of/${version ?? 2}` }),
						report: async () => null,
						writeVersion: async () => 3,
						edit: async () => 3,
					})),
				],
			},
			context,
		);

	it("draws a made page's version under its name, its version and Open, framed", async () => {
		shown = await opened(["read"]);
		const Detail = MAKE_CARD.callDetail!;
		shown.render(<Detail call={call(MAKE_TOOL, JSON.stringify({ page, version: 1 }), { name: "Q3 chart" })} />);
		await waitFor(() => assert.ok(document.querySelector("iframe[data-html-pages-frame]") !== null));
		const card = document.querySelector(`[data-html-pages-card="${page}"]`);
		assert.ok(card?.textContent?.includes("Q3 chart"), card?.textContent ?? "");
		assert.ok(card?.textContent?.includes("Version 1"), card?.textContent ?? "");
		const frame = document.querySelector<HTMLIFrameElement>("iframe[data-html-pages-frame]");
		assert.equal(frame?.getAttribute("src"), "/frame-of/1");
		assert.equal(frame?.getAttribute("sandbox"), "allow-scripts allow-modals");
		const open = document.querySelector("[data-html-pages-open]")?.getAttribute("href") ?? "";
		assert.ok(open.includes(`/t/${page}`), open);
		assert.deepEqual(shown.errors, []);
	});

	it("draws an edit's version, the page named by its arguments", async () => {
		shown = await opened(["read", "write"]);
		const Detail = WRITE_CARD.callDetail!;
		shown.render(<Detail call={call(EDIT_TOOL, JSON.stringify({ version: 2 }), { page })} />);
		await waitFor(() => assert.ok(document.querySelector("iframe[data-html-pages-frame]") !== null));
		assert.equal(document.querySelector("iframe[data-html-pages-frame]")?.getAttribute("src"), "/frame-of/2");
	});

	it("draws nothing for a call still running, nor for a reader not let in on the page", async () => {
		shown = await opened([]);
		const Detail = MAKE_CARD.callDetail!;
		shown.render(
			<>
				<Detail call={call(MAKE_TOOL, "", { name: "Q3 chart" }, "running")} />
				<Detail call={call(MAKE_TOOL, JSON.stringify({ page, version: 1 }), { name: "Q3 chart" })} />
				<Detail call={call(MAKE_TOOL, JSON.stringify({ page: other, version: 1 }), { name: "Q4 chart" })} />
			</>,
		);
		// Q4's card, held in the same wave as Q3's, says the holds have answered.
		await waitFor(() => assert.ok(document.querySelector(`[data-html-pages-card="${other}"] iframe`) !== null));
		assert.ok(document.querySelector(`[data-html-pages-card="${page}"]`) === null, "no card for a reader not let in");
		assert.equal(document.querySelectorAll("[data-html-pages-card]").length, 1, "the running call draws nothing");
	});

	it("starts a card mounted again at the height its page last reported for that version", async () => {
		shown = await opened(["read"]);
		const Detail = MAKE_CARD.callDetail!;
		const made = call(MAKE_TOOL, JSON.stringify({ page, version: 1 }), { name: "Q3 chart" });
		/** The box around the card's frame, which takes the page's height. */
		const box = () => document.querySelector<HTMLElement>(`[data-html-pages-card="${page}"] > div:last-child`);
		shown.render(<Detail call={made} />);
		await waitFor(() => assert.ok(document.querySelector("iframe[data-html-pages-frame]") !== null));
		const frame = document.querySelector<HTMLIFrameElement>("iframe[data-html-pages-frame]")!;
		// The page says its height, as its bridge does: a message from the frame's window. Said again until the card
		// takes it: the frame's listener attaches in an effect after the frame shows.
		const say = () => {
			const said = new window.MessageEvent("message", {
				data: { channel: BRIDGE_CHANNEL, kind: "size", height: 300 },
			});
			Object.defineProperty(said, "source", { value: frame.contentWindow });
			window.dispatchEvent(said);
		};
		await waitFor(() => {
			say();
			assert.equal(box()?.style.blockSize, "300px");
		});
		shown.render(<></>);
		shown.render(<Detail call={made} />);
		// Mounted again, before its page says anything: as tall as it was.
		await waitFor(() => assert.ok(box() !== null));
		assert.equal(box()?.style.blockSize, "300px");
	});

	it("keeps the heights with their host: they go once it does", async () => {
		let host: object | undefined = {};
		heightsOf(host).set(page, new Map([[1, 300]]));
		const heights = new WeakRef(heightsOf(host));
		host = undefined;
		assert.ok(await collected([heights]));
	});
});
