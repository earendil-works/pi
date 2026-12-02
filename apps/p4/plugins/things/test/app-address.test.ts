// Reading an app view's address (`app-address.ts`), on the test app's shapes: app workspace A (`test.app`, declaring
// the app `test.app`), its children of `test.child` (shown), `test.other` (not shown), a second instance A2, and a
// nested app N (`test.nested`). On the page: the canonical form runs from the opened workspace's info alone (a guest
// never needs A); an opened id of another instance, of a kind the app doesn't show, or under a nested app gives a
// reader present in A the start and anyone else the opened workspace's own address; a workspace inheriting the app is
// canonicalized to the app's workspace, a piece already starting with it kept; a view F neither declares nor inherits
// is the order's; denied only when neither can be read. In a tab on X: X's own app at its start, the inherited app
// opening X, an invalid id the start or the tab's own view.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "@earendil-works/p4/v1";
import { type AppAddress, type InfoRead, readAppAddress } from "../app-address.ts";
import type { AppInfo, WorkspaceInfo } from "../workspace.ts";

/** A workspace's info: of `kind`, inheriting `app`. */
function info(workspace: string, kind: string, app: AppInfo | null): InfoRead {
	const value: WorkspaceInfo = {
		present: true,
		id: workspace,
		name: workspace,
		kind,
		parent: null,
		app,
		showsThings: true,
		showsPeople: true,
		view: null,
		touchedAt: 0,
		attention: "none",
		summary: null,
	};
	return { kind: "ready", info: value };
}

/** `test.app`'s inherited-app answer at `workspace` A for a reader present from `highest`. */
function app(highest: string, between: readonly string[] = [], workspace = "A"): AppInfo {
	return { view: "test.app", kind: "test.app", workspace, highest, between: [...between] };
}

const DENIED = { kind: "denied" } as const;

/** The piece's opened workspace (its first segment) held as `read`; none when the piece opens nothing. */
function openedOf(piece: readonly string[], read: InfoRead | undefined): AppAddress["opened"] {
	const [workspace] = piece;
	return workspace === undefined || read === undefined ? undefined : { workspace, info: read };
}

/**
 * The reading of `test.app` on the page at `F` with `piece`, `over` replacing parts (`opened`: the piece's opened
 * workspace's hold).
 */
function onPage(
	F: string,
	piece: readonly string[],
	{ opened, ...over }: Partial<Omit<AppAddress, "opened">> & { readonly opened?: InfoRead },
): ReturnType<typeof readAppAddress> {
	return readAppAddress({
		view: "test.app",
		host: { kind: "page", workspace: F },
		piece,
		opened: openedOf(piece, opened),
		at: undefined,
		declares: (kind) => ({ "test.app": "test.app", "test.nested": "test.nested" })[kind],
		shown: (kind, between) => ["test.child"].includes(kind) && between.every((each) => each === "test.child"),
		...over,
	});
}

describe("an app address on the page", () => {
	it("runs the canonical form from the opened workspace alone, for its guest", () => {
		const opened = info("C", "test.child", app("C"));
		const reading = onPage("A", ["C", "t1"], { opened });
		assert.deepEqual(reading, { kind: "run", appKind: "test.app", workspace: "C", open: "C", inner: ["t1"] });
	});

	it("runs the app's start at A, which needs A", () => {
		assert.deepEqual(onPage("A", [], {}), { kind: "hold" });
		const reading = onPage("A", [], { at: info("A", "test.app", app("A")) });
		assert.deepEqual(reading, { kind: "run", appKind: "test.app", workspace: "A", open: undefined, inner: [] });
	});

	it("gives a reader present in A the start for an opened id the app doesn't show", () => {
		const other = info("O", "test.other", app("A"));
		assert.deepEqual(onPage("A", ["O"], { opened: other }), { kind: "hold" });
		const at = info("A", "test.app", app("A"));
		assert.deepEqual(onPage("A", ["O"], { opened: other, at }), { kind: "piece", piece: [] });
	});

	it("gives a guest of the opened workspace its own address when the app stops showing it", () => {
		const opened = info("C", "test.child", app("C"));
		const reading = onPage("A", ["C"], { opened, at: DENIED, shown: () => false });
		assert.deepEqual(reading, {
			kind: "address",
			target: { kind: "workspace", workspace: "C" },
			face: { kind: "view", view: undefined },
			piece: [],
		});
	});

	it("shows this instance's start for a child of another, never a rewrite", () => {
		const opened = info("C2", "test.child", app("A2", [], "A2"));
		const reading = onPage("A", ["C2"], { opened, at: info("A", "test.app", app("A")) });
		assert.deepEqual(reading, { kind: "piece", piece: [] });
	});

	it("shows the start for a workspace under a nested app", () => {
		const opened = info("M", "test.child", {
			view: "test.nested",
			kind: "test.nested",
			workspace: "N",
			highest: "N",
			between: [],
		});
		assert.deepEqual(onPage("A", ["M"], { opened, at: info("A", "test.app", app("A")) }), {
			kind: "piece",
			piece: [],
		});
	});

	it("canonicalizes a workspace inheriting the app to the app's workspace, the piece kept", () => {
		const at = info("C", "test.child", app("A"));
		// The reading holds the piece's first segment as the opened workspace: here none (denied), or C itself.
		const address = (piece: readonly string[]) => onPage("C", piece, { opened: piece[0] === "C" ? at : DENIED, at });
		assert.deepEqual(address(["x"]), {
			kind: "address",
			target: { kind: "workspace", workspace: "A" },
			face: { kind: "view", view: "test.app" },
			piece: ["C", "x"],
		});
		assert.deepEqual((address(["C", "x"]) as { readonly piece: readonly string[] }).piece, ["C", "x"]);
	});

	it("leaves a view F neither declares nor inherits to the order, and is denied only when nothing reads", () => {
		const at = info("P", "things.plain", null);
		assert.deepEqual(onPage("P", ["y"], { opened: DENIED, at }), {
			kind: "address",
			target: { kind: "workspace", workspace: "P" },
			face: { kind: "view", view: undefined },
			piece: ["y"],
		});
		assert.deepEqual(onPage("A", ["C"], { opened: DENIED, at: DENIED }), { kind: "denied" });
	});

	it("waits for the opened workspace and the app's registry", () => {
		assert.deepEqual(onPage("A", ["C"], { opened: { kind: "loading" } }), { kind: "loading" });
		const opened = info("C", "test.child", app("C"));
		assert.deepEqual(onPage("A", ["C"], { opened, shown: () => undefined }), { kind: "loading" });
	});
});

describe("an app address in a tab", () => {
	/** The reading of `test.app` in a tab on `X` (held as `at`) with `piece`. */
	const inTab = (X: string, at: InfoRead, piece: readonly string[], opened?: InfoRead) =>
		readAppAddress({
			view: "test.app",
			host: { kind: "tab", target: X },
			piece,
			opened: openedOf(piece, opened),
			at,
			declares: (kind) => (kind === "test.app" ? "test.app" : undefined),
			shown: (kind) => kind === "test.child",
		});

	it("runs X's own app at its start, and a child it shows", () => {
		const A = info("A", "test.app", app("A"));
		assert.equal(inTab("A", A, []).kind, "run");
		const reading = inTab("A", A, ["C"], info("C", "test.child", app("A")));
		assert.deepEqual(reading, { kind: "run", appKind: "test.app", workspace: "A", open: "C", inner: [] });
	});

	it("opens X with the app X inherits, writing X into the piece when it lacks it", () => {
		const X = info("C", "test.child", app("A"));
		assert.deepEqual(inTab("C", X, []), { kind: "piece", piece: ["C"] });
		assert.equal(inTab("C", X, ["C"], X).kind, "run");
	});

	it("gives an invalid id the start for a reader present in the app's workspace, else the tab's own view", () => {
		const other = info("O", "test.other", app("A"));
		assert.deepEqual(inTab("C", info("C", "test.child", app("A")), ["O"], other), { kind: "piece", piece: [] });
		assert.deepEqual(inTab("C", info("C", "test.child", app("C")), ["O"], other), { kind: "own" });
	});
});
