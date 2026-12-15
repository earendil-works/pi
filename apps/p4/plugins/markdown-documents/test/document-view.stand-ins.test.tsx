// The document view (`document-view.tsx`, `version-text.ts`, `draft.ts`) on page stand-ins: the version shown rendered
// (raw HTML in it shown as text), an empty one saying so, a read refused saying why; stepping through versions moves
// the view's piece; while the next version is read, the text read last stays under its own number; Edit only for a
// writer on the newest version; an edit saved writes from its base and closes, one refused keeps the text and says why,
// Cancel drops it; an edit not saved is still there after the view mounts again. In a browser: `document-view.test.ts`.
// Run with `node --conditions=source --import @earendil-works/p4/v1/testing/page --test
// plugins/markdown-documents/test/document-view.stand-ins.test.tsx`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { fireEvent, waitFor } from "@testing-library/dom";
import { DocumentKind } from "../contract.ts";
import type { ShownVersion } from "../document-route.ts";
import { DocumentScreen } from "../document-view.tsx";

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** A version as the stand-in Read answers it. */
type Version = { readonly version: number; readonly writtenAt: number; readonly markdown: string };

/** What a stand-in Read gives the view: a version read whole. */
type ReadStandIn = { readonly readVersion: (args: { readonly version?: number }) => Promise<Version> };

/** What a stand-in Write gives the view: the next version written whole. */
type WriteStandIn = {
	readonly saveUrl: (args: { readonly base: number }) => Promise<{ url: string }>;
};

/** A Read answering `versions` (version n is `versions[n - 1]`), each at once. */
function readOf(versions: readonly string[]): ReadStandIn {
	return {
		readVersion: async ({ version }) => {
			const number = version ?? versions.length;
			const markdown = versions[number - 1];
			if (markdown === undefined) throw new Error(`no version ${number}`);
			return { version: number, writtenAt: 0, markdown };
		},
	};
}

/** The document's id in every case. */
const DOCUMENT = ids.thing("d1", DocumentKind);

/**
 * The view at `shown`, over a held document whose newest version is `newest`, with `read` and `write` (absent: no
 * Write), its piece's moves recorded in `moves` (the view's props as a host gives them, cast once).
 */
function View({
	newest,
	shown,
	read,
	write,
	moves = [],
}: {
	readonly newest: number;
	readonly shown: ShownVersion;
	readonly read: ReadStandIn;
	readonly write?: WriteStandIn | undefined;
	readonly moves?: ShownVersion[];
}) {
	const props = {
		workspace: ids.workspace("w1"),
		thing: DOCUMENT,
		held: { data: { newest: { version: newest, writtenAt: 0 } }, can: { read, ...(write ? { write } : {}) } },
		route: { value: shown, go: (to: ShownVersion) => moves.push(to), replace: () => {} },
	} as unknown as Parameters<typeof DocumentScreen>[0];
	return <DocumentScreen {...props} />;
}

/** What the view shows: the version the bar names, the version drawn, its text, and whether Edit and an editor show. */
function shown() {
	return {
		label:
			document.querySelector("[data-markdown-documents-version]")?.getAttribute("data-markdown-documents-version") ??
			null,
		drawn:
			document.querySelector("[data-markdown-documents-text]")?.getAttribute("data-markdown-documents-text") ?? null,
		text: document.querySelector("[data-markdown-documents-text]")?.textContent ?? null,
		edit: document.querySelector("[data-markdown-documents-edit]") !== null,
		editing: document.querySelector("[data-markdown-documents-source]") !== null,
		error: document.querySelector("[data-error-line]")?.textContent ?? null,
	};
}

describe("the document view", () => {
	it("renders the version shown, raw HTML in it as text", async () => {
		page = await pageStandIns({ builtIns: ["things"] }, context);
		page.render(<View newest={1} read={readOf(["# Plan\n\nShip <b>it</b><script>x()</script>"])} shown="newest" />);
		await waitFor(() => assert.equal(shown().drawn, "1"));
		assert.equal(document.querySelector("[data-markdown-documents-text] h1")?.textContent, "Plan");
		assert.ok(document.querySelector("[data-markdown-documents-text] script") === null, "no script element");
		assert.match(shown().text ?? "", /<script>x\(\)<\/script>/, "the script shown as text");
		assert.equal(shown().label, "1");
		assert.deepEqual(page.errors, []);
	});

	it("says an empty document is empty, and a refused read why", async () => {
		page = await pageStandIns({ builtIns: ["things"] }, context);
		page.render(<View newest={1} read={readOf([""])} shown="newest" />);
		await waitFor(() => assert.equal(shown().text, "This document is empty."));
		page.render(<View newest={2} read={readOf([""])} shown="newest" />);
		await waitFor(() => assert.match(shown().error ?? "", /no version 2/));
		assert.deepEqual(page.errors, []);
	});

	it("steps through versions by its piece: older, newer, back to the newest", async () => {
		page = await pageStandIns({ builtIns: ["things"] }, context);
		const moves: ShownVersion[] = [];
		const read = readOf(["one", "two", "three"]);
		page.render(<View moves={moves} newest={3} read={read} shown={2} />);
		await waitFor(() => assert.equal(shown().drawn, "2"));
		await page.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-older]")!);
		await page.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-newer]")!);
		await page.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-newest]")!);
		assert.deepEqual(moves, [1, "newest", "newest"], "version 3 is the newest: no number in the piece");
		assert.deepEqual(page.errors, []);
	});

	it("keeps the text read last under its own number while the next version is read", async () => {
		page = await pageStandIns({ builtIns: ["things"] }, context);
		const second = Promise.withResolvers<Version>();
		const read: ReadStandIn = {
			readVersion: ({ version }) =>
				version === 2 ? second.promise : Promise.resolve({ version: 1, writtenAt: 0, markdown: "one" }),
		};
		page.render(<View newest={1} read={read} shown="newest" />);
		await waitFor(() => assert.equal(shown().text, "one"));
		// Someone wrote version 2 while it was read.
		page.render(<View newest={2} read={read} shown="newest" />);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-markdown-documents-text]")?.getAttribute("aria-busy"), "true"),
		);
		assert.deepEqual([shown().label, shown().drawn, shown().text], ["1", "1", "one"], "version 1's text, named 1");
		second.resolve({ version: 2, writtenAt: 0, markdown: "two" });
		await waitFor(() => assert.equal(shown().text, "two"));
		assert.equal(shown().label, "2");
		assert.deepEqual(page.errors, []);
	});

	it("offers Edit only to a writer, on the newest version", async () => {
		page = await pageStandIns({ builtIns: ["things"] }, context);
		const read = readOf(["one", "two"]);
		const write: WriteStandIn = WRITE;
		page.render(<View newest={2} read={read} shown="newest" />);
		await waitFor(() => assert.equal(shown().drawn, "2"));
		assert.equal(shown().edit, false, "a reader: no Edit");
		page.render(<View newest={2} read={read} shown={1} write={write} />);
		await waitFor(() => assert.equal(shown().drawn, "1"));
		assert.equal(shown().edit, false, "an older version: no Edit");
		page.render(<View newest={2} read={read} shown="newest" write={write} />);
		await waitFor(() => assert.equal(shown().edit, true, "a writer on the newest: Edit"));
		assert.deepEqual(page.errors, []);
	});
});

/** A Write whose save address names the base it was asked for. */
const WRITE: WriteStandIn = { saveUrl: async ({ base }) => ({ url: `http://pi.test/save/${base}` }) };

/**
 * What the save route answers a `PUT` (its status and JSON), the saves it got (the base and the body each), and
 * `read`, called once the page has read an answer (its JSON taken).
 */
type Route = {
	answer: (save: { readonly base: number; readonly markdown: string }) => Promise<{ status: number; json: unknown }>;
	readonly saves: { readonly base: number; readonly markdown: string }[];
	readonly read?: () => void;
};

/**
 * Runs `fn` with the page's `fetch` answering as `route` says, the process's own put back after it (stand-in files
 * share their process: nothing global stays changed).
 */
async function withRoute(route: Route, fn: () => Promise<void>): Promise<void> {
	const own = globalThis.fetch;
	globalThis.fetch = (async (url: string, init?: RequestInit) => {
		const save = { base: Number(String(url).split("/").at(-1)), markdown: String(init?.body) };
		route.saves.push(save);
		const { status, json } = await route.answer(save);
		const response = new Response(JSON.stringify(json), { status, headers: { "Content-Type": "application/json" } });
		const taken = response.json.bind(response);
		response.json = async () => {
			const value = await taken();
			route.read?.();
			return value;
		};
		return response;
	}) as typeof globalThis.fetch;
	try {
		await fn();
	} finally {
		globalThis.fetch = own;
	}
}

/** A route that saves every `PUT` as version 3. */
const saving = (): Route => ({ answer: async () => ({ status: 200, json: { version: 3 } }), saves: [] });

describe("an edit", () => {
	/**
	 * The view over a two-version document, with `write`, opened for an edit: the editor showing version 2's text. The
	 * plugin's own page facet is loaded: a refusal's words are its catalog's.
	 */
	async function editing(write: WriteStandIn): Promise<PageStandIns> {
		const opened = await pageStandIns(
			{ builtIns: ["things", "transcript", "mentions", "preferences", "markdown-documents"] },
			context,
		);
		page = opened;
		opened.render(<View newest={2} read={readOf(["one", "# Two"])} shown="newest" write={write} />);
		await waitFor(() => assert.equal(shown().edit, true));
		await opened.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-edit]")!);
		await waitFor(() => assert.equal(shown().editing, true));
		return opened;
	}

	/** The editor's text area. */
	const source = () => document.querySelector<HTMLTextAreaElement>("[data-markdown-documents-source]")!;

	it("starts from the newest version's Markdown, saves it through the save route from its base and closes", async () => {
		const route = saving();
		await withRoute(route, async () => {
			const opened = await editing(WRITE);
			assert.equal(source().value, "# Two");
			fireEvent.change(source(), { target: { value: "# Two, edited" } });
			await opened.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-save]")!);
			await waitFor(() => assert.equal(shown().editing, false, "closed"));
			assert.deepEqual(route.saves, [{ base: 2, markdown: "# Two, edited" }]);
			assert.deepEqual(opened.errors, []);
		});
	});

	it("keeps the text and says the refusal's words when the save is refused", async () => {
		const refusal = { namespace: "pi.markdown-documents", key: "notNewest", params: [] };
		const route: Route = {
			answer: async () => ({ status: 409, json: { details: { message: refusal } } }),
			saves: [],
		};
		await withRoute(route, async () => {
			const opened = await editing(WRITE);
			fireEvent.change(source(), { target: { value: "mine" } });
			await opened.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-save]")!);
			await waitFor(() => assert.match(shown().error ?? "", /a newer version is there/));
			assert.deepEqual([shown().editing, source().value], [true, "mine"]);
			assert.deepEqual(opened.errors, []);
		});
	});

	it("saved after it was cancelled and a new edit began leaves the new edit", async () => {
		const gate = Promise.withResolvers<void>();
		const read = Promise.withResolvers<void>();
		const route: Route = {
			answer: async () => {
				await gate.promise;
				return { status: 200, json: { version: 3 } };
			},
			saves: [],
			read: () => read.resolve(),
		};
		await withRoute(route, async () => {
			const opened = await editing(WRITE);
			fireEvent.change(source(), { target: { value: "first" } });
			await opened.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-save]")!);
			await waitFor(() => assert.equal(route.saves.length, 1, "the save is out"));
			await opened.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-cancel]")!);
			await opened.user.click(
				await waitFor(() => document.querySelector<HTMLElement>("[data-markdown-documents-edit]")!),
			);
			await waitFor(() => assert.equal(shown().editing, true));
			fireEvent.change(source(), { target: { value: "second" } });
			gate.resolve();
			// The first save's answer read by the page; one turn of the event loop (no time) runs what follows it there.
			await read.promise;
			await new Promise((done) => setImmediate(done));
			assert.deepEqual(
				[shown().editing, source().value],
				[true, "second"],
				"the second edit is another draft and stays",
			);
			assert.deepEqual(opened.errors, []);
		});
	});

	it("is dropped by Cancel", async () => {
		const opened = await editing(WRITE);
		await opened.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-cancel]")!);
		await waitFor(() => assert.equal(shown().editing, false));
		assert.equal(shown().text, "Two");
		assert.deepEqual(opened.errors, []);
	});

	it("not saved is still there when the view mounts again", async () => {
		const write: WriteStandIn = WRITE;
		const opened = await editing(write);
		fireEvent.change(source(), { target: { value: "half written" } });
		opened.render(<p>elsewhere</p>);
		await waitFor(() => assert.equal(shown().editing, false, "the view gone"));
		opened.render(<View newest={2} read={readOf(["one", "# Two"])} shown="newest" write={write} />);
		await waitFor(() => assert.equal(shown().editing, true));
		assert.equal(source().value, "half written");
		assert.deepEqual(opened.errors, []);
	});
});
