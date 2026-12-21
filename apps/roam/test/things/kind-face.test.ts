// What a Settings face shows around a kind's parts, and how a place's things group (`thing-page.ts`'s `thingFaceOf` and
// `workspaceFaceOf`, `kind-groups.ts`; target §5, §8, §18, §20), as pure functions: a content kind shows Share, a
// configuration kind (`isConfiguration`, as its registration says, never by its views) none; an `override` kind offers
// Delete alone, any other Move and Delete; an interface's face is its kinds' default, a kind's own wins, each part on
// its own; a workspace kind shows everything unless it says otherwise. Groups: a kind each, the kinds of one interface
// under its heading; `override` kinds first, then the rest by title; a group's rows in their given order; one group
// object per key.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { KindName, KindView } from "@earendil-works/pi-roam/v1";
import { DocumentKind, DocumentView } from "@earendil-works/pi-roam/v1/markdown-documents";
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import { groupRows, type InterfaceHeading, kindGrouping } from "@earendil-works/pi-roam/v1/web";
import { isConfiguration, thingFaceOf, workspaceFaceOf } from "@earendil-works/pi-roam/v1/web/kit";
import type { HostedThingProps, ThingPage, WorkspacePage } from "../../src/things/thing-page.ts";
import type { HostedEntry } from "../../src/things/views.ts";

/**
 * `Kind`'s page entry as `thingPage` makes it, its `face` given: documents with their view, content; coding tools
 * with none, configuration.
 */
function pageOf(Kind: typeof DocumentKind | typeof CodingToolsKind, face?: ThingPage["face"]): ThingPage {
	return {
		kind: Kind.name,
		info: Kind.info,
		contract: Kind.contract,
		reads: new Map(),
		views: Kind === DocumentKind ? [DOCUMENT_VIEW] : [],
		...(face === undefined ? {} : { face }),
		configuration: Kind === CodingToolsKind,
	};
}

/** The document kind's view as its page entry keeps it. */
const DOCUMENT_VIEW: HostedEntry<HostedThingProps> = {
	id: DocumentView,
	title: { namespace: "pi.markdown-documents", key: "view", params: [] },
	component: () => null,
	route: undefined,
	area: "main",
	nests: true,
	keepMounted: false,
};

/** An interface's heading, its `face` given. */
function heading(face?: InterfaceHeading["face"]): InterfaceHeading {
	return {
		interface: { name: "acme.machines.machine" as KindName, version: 1, fingerprint: "" },
		title: { namespace: "acme", key: "machines", params: [] },
		icon: () => null,
		...(face === undefined ? {} : { face }),
	};
}

describe("a thing kind's Settings face", () => {
	it("derives Share from whether it is configuration, Manage from override", () => {
		assert.deepEqual(thingFaceOf(pageOf(DocumentKind), undefined), { share: true, manage: ["move", "delete"] });
		assert.deepEqual(thingFaceOf(pageOf(CodingToolsKind), undefined), { share: false, manage: ["delete"] });
		// A kind no plugin registers on the page: nothing to share it through, Move and Delete.
		assert.deepEqual(thingFaceOf(undefined, undefined), { share: false, manage: ["move", "delete"] });
	});

	it("is configuration as its registration says, an unregistered kind too: what Share derives from", () => {
		assert.equal(isConfiguration(pageOf(DocumentKind)), false, "Document is content");
		assert.deepEqual([isConfiguration(pageOf(CodingToolsKind)), isConfiguration(undefined)], [true, true]);
		// Views don't decide it: a content kind without a view of its own (known to the page only) is content.
		assert.equal(
			isConfiguration({ ...pageOf(CodingToolsKind), configuration: false }),
			false,
			"a content kind without a view of its own is content",
		);
		assert.deepEqual(thingFaceOf({ ...pageOf(DocumentKind), configuration: true }, undefined).share, false);
	});

	it("takes its interface's face as the default, its own winning, part by part", () => {
		assert.equal(thingFaceOf(pageOf(DocumentKind), heading({ share: false })).share, false);
		assert.deepEqual(thingFaceOf(pageOf(DocumentKind), heading({ share: false })).manage, ["move", "delete"]);
		const own = thingFaceOf(pageOf(DocumentKind, { share: true }), heading({ share: false, manage: ["delete"] }));
		assert.deepEqual(own, { share: true, manage: ["delete"] });
	});
});

describe("a workspace kind's Settings face", () => {
	it("shows everything unless it says otherwise", () => {
		const page: WorkspacePage = {
			kind: "acme.labs.lab" as KindName,
			title: heading().title,
			icon: () => null,
			views: [],
		};
		assert.deepEqual(workspaceFaceOf(page), {
			share: true,
			manage: ["opensWith", "inheritThings", "move", "archive", "delete"],
		});
		assert.deepEqual(workspaceFaceOf({ ...page, face: { manage: ["archive", "delete"] } }), {
			share: true,
			manage: ["archive", "delete"],
		});
	});
});

/** A kind's data as grouping reads it. */
function kindView(name: string, over: Partial<KindView> = {}): KindView {
	return {
		name: name as KindName,
		plugin: name.split(".").slice(0, -1).join(".") as KindView["plugin"],
		version: 1,
		ticks: [],
		make: null,
		roles: [],
		override: false,
		appliesOnlyBelow: false,
		implements: "" as KindName,
		served: [],
		...over,
	};
}

/** The kinds' titles (the interface's kinds go under its heading). */
const TITLES: ReadonlyMap<string, string> = new Map([
	["acme.notes.note", "Notes"],
	["acme.tools.tools", "Tools"],
	["acme.prompt.text", "Text"],
]);

describe("a place's things in groups", () => {
	const kinds = Object.fromEntries(
		[
			kindView("acme.notes.note"),
			kindView("acme.tools.tools", { override: true }),
			kindView("acme.prompt.text"),
			kindView("acme.box.box", { implements: "acme.machines.machine" as KindName }),
			kindView("acme.ssh.host", { implements: "acme.machines.machine" as KindName }),
		].map((view) => [view.name, view]),
	);
	const grouping = kindGrouping({
		kinds,
		headingOf: (kind) => (kinds[kind]?.implements === "" ? undefined : heading()),
		kindTitle: (kind) => TITLES.get(kind) ?? kind,
		kindIcon: () => () => null,
		text: (message) => (message.key === "machines" ? "Machines" : message.key),
	});
	const row = (name: string, kind: string) => ({ name, kind: kind as KindName });

	it("groups by kind, one interface's kinds under its heading; override kinds first, then by title", () => {
		const rows = [
			row("Plan", "acme.notes.note"),
			row("Box", "acme.box.box"),
			row("Host", "acme.ssh.host"),
			row("Text", "acme.prompt.text"),
			row("Tools", "acme.tools.tools"),
		];
		const groups = groupRows(rows, (each) => each.kind, grouping);
		assert.deepEqual(
			groups.map(({ group, rows: grouped }) => [group.kind, group.title, grouped.map((each) => each.name)]),
			[
				["kind", "Tools", ["Tools"]],
				["interface", "Machines", ["Box", "Host"]],
				["kind", "Notes", ["Plan"]],
				["kind", "Text", ["Text"]],
			],
		);
	});

	it("gives one group object per key", () => {
		assert.equal(grouping.groupOf("acme.box.box" as KindName), grouping.groupOf("acme.ssh.host" as KindName));
		assert.equal(grouping.groupOf("acme.notes.note" as KindName), grouping.groupOf("acme.notes.note" as KindName));
	});
});
