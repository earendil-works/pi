// `plugin(name)` (`src/api/v1/shared/plugin.ts`, target §2 "Names"): every method declares `<plugin>.<short>` (a
// catalog the plugin's name, or `<plugin>.<short>` for a second one; a route under `/x/<plugin>/`), the names keep
// their literal types, and it refuses a plugin name that is no dot-separated kebab-case name, the base's `pi`, and a
// short name that is no kebab case (`.`, `/`, `@`, `_`, `--`, a leading or trailing `-`, a leading digit).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	bool,
	int,
	type KindName,
	type ModalRouteId,
	marked,
	obj,
	plugin,
	Server,
	str,
	type ViewId,
} from "@earendil-works/pi-roam/v1";
import { plugin as webPlugin } from "@earendil-works/pi-roam/v1/web";

const polls = plugin("acme.polls");

describe("plugin's names", () => {
	it("declares every name as <plugin>.<short>", () => {
		const label = { namespace: "acme.polls", key: "vote", params: [] };
		const Face = polls.interface("ballot", { version: 1, ticks: {} });
		const names = [
			polls.thing("poll", { version: 1, ticks: { vote: { label } } }).name,
			polls.workspace("room", { leaf: false, make: { atLeast: "editor", for: "people" }, input: obj({}) }).name,
			Face.name,
			polls.local("store", { version: 1, params: {}, members: { count: int() } }).name,
			polls.remote("tally", { version: 1, params: {}, hostAddress: () => Server(), state: { count: int() } }).name,
			polls.table("votes", { version: 1, columns: { poll: str(), count: int() }, key: ["poll"] }).name,
			polls.job("close", { version: 1, args: obj({}), result: str() }).name,
			polls.document("settings", { version: 1, schema: obj({ open: bool() }), initial: () => ({ open: true }) })
				.name,
			polls.registry<string, string>("parts", { version: 1 }).name,
			polls.columns("refs", { columns: { poll: str() }, key: ["poll"] }).name,
			polls.hostKind("booth").kind,
			polls.mark("voted", bool(), false).name,
			polls.preference("show-results", { version: 1, schema: bool(), default: true }).name,
			polls.selection("open", { kinds: "all", depth: "here", sort: [] }).name,
			polls.view("results"),
			polls.app("app"),
			polls.modalRoute("ballots"),
			polls.entry("ballot-cast").kind,
			polls.kindName("room"),
			polls.id("x"),
		];
		assert.deepEqual(names, [
			"acme.polls.poll",
			"acme.polls.room",
			"acme.polls.ballot",
			"acme.polls.store",
			"acme.polls.tally",
			"acme.polls.votes",
			"acme.polls.close",
			"acme.polls.settings",
			"acme.polls.parts",
			"acme.polls.refs",
			"acme.polls.booth",
			"acme.polls.voted",
			"acme.polls.show-results",
			"acme.polls.open",
			"acme.polls.results",
			"acme.polls.app",
			"acme.polls.ballots",
			"acme.polls.ballot-cast",
			"acme.polls.room",
			"acme.polls.x",
		]);
		assert.equal(polls.name, "acme.polls");
		assert.equal(webPlugin("acme.polls").component<{ readonly id: string }>("chip").name, "acme.polls.chip");
	});

	it("mints the declared preference name even when reusing another preference's options", () => {
		const initial = polls.preference("show-results", { version: 1, schema: bool(), default: true });
		assert.equal(polls.preference("show-summary", initial).name, "acme.polls.show-summary");
	});

	it("names its catalog by the plugin, a second one by <plugin>.<short>", () => {
		assert.equal(polls.messages({ en: { vote: "Vote" } }).namespace, "acme.polls");
		assert.equal(polls.messages({ en: { title: "Results" } }, "page").namespace, "acme.polls.page");
	});

	it("puts a route under /x/<plugin>/", () => {
		assert.equal(polls.route("export"), "/x/acme.polls/export");
	});

	it("keeps each name's literal type", () => {
		// Type tests: never run, only checked.
		const _typed = () => {
			const id: "acme.polls.poll" = polls.id("poll");
			const kind: "acme.polls.poll" = polls.thing("poll", { version: 1, ticks: {} }).contract.name;
			const view: ViewId = polls.view("results");
			const kindName: KindName = polls.kindName("room");
			const named: "acme.polls.results" = polls.view("results");
			// @ts-expect-error another short name's type
			const other: "acme.polls.other" = polls.view("results");
			// @ts-expect-error a view id is a brand: plain text is none
			const plain: ViewId = "acme.polls.results";
			const modalRoute: ModalRouteId = polls.modalRoute("ballots");
			// @ts-expect-error a modal route's id is a brand of its own: it goes nowhere a view's or an app's goes (review round
			// 2)
			const asView: ViewId = polls.modalRoute("ballots");
			// @ts-expect-error nor a view's where a modal route's goes
			const asModalRoute: ModalRouteId = polls.view("results");
			return [id, kind, view, kindName, named, other, plain, modalRoute, asView, asModalRoute];
		};
		assert.equal(typeof _typed, "function");
	});
});

describe("what plugin refuses", () => {
	it("refuses a plugin name that is no dot-separated kebab case: `_`, `--`, a leading or trailing `-`, a leading digit", () => {
		const refused = [
			"",
			"Polls",
			"@acme/polls",
			"acme/polls",
			"polls~x",
			"a:b",
			".polls",
			"polls.",
			"a..b",
			"_polls",
		];
		for (const name of [
			...refused,
			"-polls",
			"acme.-polls",
			"polls-",
			"acme.polls_x",
			"acme.my--polls",
			"a b",
			"2d.polls",
			"acme.2d",
		])
			assert.throws(() => plugin(name), /expected dot-separated kebab-case names/, name);
		assert.equal(plugin("polls").id("x"), "polls.x");
		assert.equal(plugin("acme.polls-2x").id("x"), "acme.polls-2x.x");
		assert.equal(plugin("pi.markdown-documents").id("x"), "pi.markdown-documents.x");
	});

	it("refuses the base's pi", () => {
		assert.throws(() => plugin("pi"), /pi's names are the base's/, "no plugin is named pi");
		assert.throws(() => plugin("mcp.tools"), /MCP servers' tools/, "no plugin's agent forms read as MCP tools");
	});

	it("refuses a short name that is no kebab case: `.`, `/`, `@`, `_`, `--`, a leading or trailing `-`, a leading digit", () => {
		for (const short of ["a_b", "a--b", "a-", "-a", "2x", "9"])
			assert.throws(() => polls.id(short), /is no short name/, `${short} is refused (kebab)`);
		for (const short of ["", "a.b", "a/b", "@a", "A", "a b", "a~b"])
			assert.throws(() => polls.id(short), /is no short name/, short);
		assert.throws(() => polls.thing("a_b", { version: 1, ticks: {} }), /is no short name/, "a kind's short name");
		assert.throws(() => polls.view("my_view"), /is no short name/, "a view's short name");
		assert.throws(
			() => polls.preference("my_pref", { version: 1, schema: bool(), default: true }),
			/is no short name/,
		);
		assert.equal(polls.id("ab-9"), "acme.polls.ab-9");
		assert.equal(polls.id("x2"), "acme.polls.x2");
	});

	// A name past its wire bound must be refused at declaration, never minted unusable.
	it("refuses a view, app, modal route, mark or preference name past its wire bound (256), and takes one at it", () => {
		// The longest plugin name (128): its names reach 256 with a short name of 127.
		const long = plugin(`acme.${"a".repeat(123)}`);
		assert.throws(
			() => long.view(`v${"x".repeat(127)}`),
			/longer than a view id may be/,
			"a long view id is refused",
		);
		assert.throws(() => long.app(`v${"x".repeat(127)}`), /longer than a view id may be/);
		assert.throws(() => long.modalRoute(`v${"x".repeat(127)}`), /longer than a view id may be/);
		assert.equal(long.view(`v${"x".repeat(126)}`).length, 256);
		const preference = { version: 1, schema: bool(), default: true };
		assert.throws(() => long.preference(`p${"x".repeat(127)}`, preference), /longer than a preference name may be/);
		assert.equal(long.preference(`p${"x".repeat(126)}`, preference).name.length, 256);
		assert.throws(
			() => long.mark(`m${"x".repeat(127)}`, bool(), false),
			/longer than a mark's name may be/,
			"a long mark name is refused",
		);
		const widest = plugin(`acme.${"a".repeat(123)}`);
		const read = widest.mark("read", bool(), false);
		assert.doesNotThrow(() =>
			widest.selection("unread", { kinds: "all", where: marked(read, false), depth: "here", sort: [] }),
		);
	});
});
