// What the tour reads of the reader's Pi (`tour-facts.ts`, `useTourFacts`), on page stand-ins: a provider reaching new
// sessions and the defaults' model; no session made reads every session fact false; a live session's agent, widget and
// Global's coding tools disabled there; the session's project (its parent while that is a project), the project's
// instructions and another party's role there; another party's role in the session (the craft track's share); a
// session gone (archived, removed, out of reach) reads gone; a fact changes live (a widget made); and nothing read is
// left unused (the page fails a case on such a warning).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	ordered,
	partyKey,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { Project } from "@earendil-works/p4/v1/coding";
import { WidgetKind } from "@earendil-works/p4/v1/html-widgets";
import { InstructionsKind } from "@earendil-works/p4/v1/prompt";
import { ListedProvider, ModelProviderV5, SessionModels } from "@earendil-works/p4/v1/providers";
import { AgentKind, FIRST_DEFAULTS, SessionDefaultsKind, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInPlace,
	type StandInShareRow,
	type StandInThing,
	standIn,
	standInRows,
} from "@earendil-works/p4/v1/testing/page";
import { CodingToolsKind } from "@earendil-works/p4/v1/tools";
import { waitFor } from "@testing-library/dom";
import { type TourFacts, useTourFacts } from "../tour-facts.ts";

const pi = ids.workspace("pi");
const session = ids.workspace("session");
const project = ids.workspace("project");
const anna = ids.person("anna");
const PI_KIND = ids.kind("pi.things.pi");
const PROVIDER = ids.thing("openrouter", ModelProviderV5);

/** The models a new session's agents get at Pi: one provider (`provider`), or none, the list whole either way. */
function models(provider: boolean): StandIn {
	return {
		serve: (host) => {
			const listed = standInRows(
				"listed",
				ordered(ListedProvider, { key: ["provider"], order: ["at"] }),
				provider ? [{ provider: PROVIDER, name: "OpenRouter", at: 0 }] : [],
			);
			listed.serve(host);
			host.serve(
				SessionModels,
				(_params, _principal, _admitted, self) => ({
					complete: constant(true),
					providers: constant(provider ? [PROVIDER] : []),
					listed: listed.list(self, "listed").value,
					definition: async () => null,
					list: async () => [],
					typed: async () => [],
				}),
				{ admit: () => constant(allow({})) },
			);
		},
	};
}

/** Global's defaults as their stand-in serves them: naming a model, or not. */
function defaults(model: boolean): StandIn {
	return standIn(SessionDefaultsKind, () => ({
		defaults: () =>
			constant({
				...FIRST_DEFAULTS,
				model: model ? { provider: PROVIDER, model: ids.model("claude"), thinking: "medium" } : null,
			}),
		setFields: async () => FIRST_DEFAULTS,
	}));
}

/** A thing of `kind` named `name`, the reader let in. */
function thing(id: string, kind: { readonly name: StandInThing["kind"] }, name: string, hidden = false): StandInThing {
	return { thing: ids.thing(id), kind: kind.name, name, ticks: ["read"], hidden };
}

/** Global's own things: its defaults and its coding tools (disabled at and below Pi with `toolsHidden`). */
function globalThings(toolsHidden: boolean): readonly StandInThing[] {
	return [
		thing("defaults", SessionDefaultsKind, "Session defaults"),
		thing("tools", CodingToolsKind, "Coding tools", toolsHidden),
	];
}

/** The tour's session with `things` living in it. */
function sessionPlace(things: readonly StandInThing[]): StandInPlace {
	return { workspace: session, kind: SessionWorkspace.name, name: "My first session", things };
}

/** A party with a role at the project of its own. */
function row(person: string, owner: boolean): StandInShareRow {
	return {
		partyKey: partyKey({ kind: "person", person: ids.person(person) }),
		party: { kind: "person", person: ids.person(person) },
		name: person,
		unnamed: false,
		role: "admin",
		extras: [],
		from: null,
		by: { kind: "person", person: anna, name: "Anna" },
		set: "admin",
		rowHere: true,
		opens: false,
		extrasHere: [],
		owner,
	};
}

/** The facts as the probe draws them: a fact still read as `"loading"`, the session and the project by kind or name. */
function drawn(facts: TourFacts) {
	return {
		provider: facts.provider ?? "loading",
		defaultsModel: facts.defaultsModel ?? "loading",
		session: facts.session ?? "loading",
		agent: facts.agent ?? "loading",
		toolsDisabled: facts.toolsDisabled ?? "loading",
		widget: facts.widget ?? "loading",
		project: facts.project ?? "loading",
		instructions: facts.instructions ?? "loading",
		shared: facts.shared ?? "loading",
		sessionShared: facts.sessionShared ?? "loading",
		sessionFact: facts.sessionFact.kind,
		projectFact: facts.projectFact.kind === "in" ? facts.projectFact.name : facts.projectFact.kind,
	};
}

/** What the probe draws (see `drawn`). */
type Drawn = ReturnType<typeof drawn>;

/** The reader's facts for `tour` (its session), drawn into the page. */
function Probe({ tour }: { readonly tour: WorkspaceId | null }) {
	return <output data-facts={JSON.stringify(drawn(useTourFacts(pi, tour)))} />;
}

/** What the probe draws now (`undefined`: nothing yet). */
function now(): Drawn | undefined {
	const text = document.querySelector<HTMLElement>("[data-facts]")?.dataset.facts;
	// The probe wrote it from a `Drawn`.
	return text === undefined ? undefined : (JSON.parse(text) as Drawn);
}

/** What the probe draws, once nothing is read any more. */
async function settled(): Promise<Drawn> {
	return waitFor(() => {
		const facts = now();
		assert.ok(facts !== undefined, "drawn");
		assert.ok(
			Object.values(facts).every((value) => value !== "loading"),
			`read: ${JSON.stringify(facts)}`,
		);
		return facts;
	});
}

/** Every fact as no session makes them. */
const NO_SESSION = {
	session: false,
	agent: false,
	toolsDisabled: false,
	widget: false,
	project: false,
	instructions: false,
	shared: false,
	sessionShared: false,
	sessionFact: "none",
	projectFact: "none",
};

describe("the tour's facts", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/** The page at Pi holding `children`, its models and defaults as given. */
	async function opened(
		{ provider, model, toolsHidden = false }: { provider: boolean; model: boolean; toolsHidden?: boolean },
		children: readonly StandInPlace[] = [],
	): Promise<PageStandIns> {
		page = await pageStandIns(
			{
				as: { person: anna, name: "Anna", owner: true },
				tree: { workspace: pi, kind: PI_KIND, name: "Root", things: globalThings(toolsHidden), children },
				serve: [models(provider), defaults(model)],
			},
			context,
		);
		return page;
	}

	it("reads a provider reaching new sessions and the defaults' model", async () => {
		const at = await opened({ provider: true, model: true });
		at.render(<Probe tour={null} />);
		assert.deepEqual(await settled(), { provider: true, defaultsModel: true, ...NO_SESSION });
	});

	it("reads no provider and no model, and every session fact false without a session", async () => {
		const at = await opened({ provider: false, model: false });
		at.render(<Probe tour={null} />);
		assert.deepEqual(await settled(), { provider: false, defaultsModel: false, ...NO_SESSION });
	});

	it("reads a live session's agent, its widget and Global's coding tools disabled there", async () => {
		const at = await opened({ provider: true, model: true, toolsHidden: true }, [
			sessionPlace([thing("agent", AgentKind, "Agent"), thing("clock", WidgetKind, "Clock")]),
		]);
		at.render(<Probe tour={session} />);
		const facts = await settled();
		assert.deepEqual(
			[facts.session, facts.agent, facts.widget, facts.toolsDisabled, facts.project, facts.sessionFact],
			[true, true, true, true, false, "live"],
		);
	});

	it("reads the session's project, its instructions and another party's role there", async () => {
		const at = await opened({ provider: true, model: true }, [
			{
				workspace: project,
				kind: Project.name,
				name: "My first project",
				things: [thing("pirate", InstructionsKind, "Project instructions")],
				people: [row("anna", true), row("kim", false)],
				children: [sessionPlace([thing("agent", AgentKind, "Agent")])],
			},
		]);
		at.render(<Probe tour={session} />);
		const facts = await settled();
		assert.deepEqual(
			[facts.project, facts.projectFact, facts.instructions, facts.shared],
			[true, "My first project", true, true],
		);
	});

	it("reads a project nobody else has a role in as not shared: the reader and the owners don't count", async () => {
		const at = await opened({ provider: true, model: true }, [
			{
				workspace: project,
				kind: Project.name,
				name: "My first project",
				people: [row("anna", false), row("olga", true)],
				children: [sessionPlace([])],
			},
		]);
		at.render(<Probe tour={session} />);
		const facts = await settled();
		assert.deepEqual([facts.project, facts.instructions, facts.shared], [true, false, false]);
	});

	it("reads a session another party has a role in as shared, the owners and its agents not counting", async () => {
		const at = await opened({ provider: true, model: true }, [
			{ ...sessionPlace([]), people: [row("anna", true), row("olga", true), row("kim", false)] },
		]);
		at.render(<Probe tour={session} />);
		assert.equal((await settled()).sessionShared, true);
		at.behavior.setPeople(session, [row("anna", true), row("olga", true)]);
		await waitFor(() => assert.equal(now()?.sessionShared, false));
	});

	it("reads a session the reader can't hold any more as gone", async () => {
		const at = await opened({ provider: true, model: true });
		at.render(<Probe tour={session} />);
		const facts = await settled();
		assert.deepEqual([facts.session, facts.sessionFact, facts.agent, facts.project], [false, "gone", false, false]);
	});

	it("follows a fact live: the widget the agent made", async () => {
		const at = await opened({ provider: true, model: true }, [sessionPlace([thing("agent", AgentKind, "Agent")])]);
		at.render(<Probe tour={session} />);
		assert.equal((await settled()).widget, false);
		at.behavior.setThings(session, [thing("agent", AgentKind, "Agent"), thing("clock", WidgetKind, "Clock")]);
		await waitFor(() =>
			assert.equal(
				JSON.parse(String(document.querySelector<HTMLElement>("[data-facts]")?.dataset.facts)).widget,
				true,
			),
		);
	});
});
