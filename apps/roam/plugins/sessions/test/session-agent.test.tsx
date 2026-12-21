// A session's agent thing and the nearest defaults on page stand-ins (`session-agent.ts`, `nearest-defaults.ts`,
// `defaults-form.tsx`): a session without an agent thing of its own, and a place the reader is refused, answer
// unavailable, never loading for good; the main conversation is the session's summary's (the root while it has none),
// read with the session's own hold, unavailable with it; defaults that failed are no start for the make form: their
// words show and Make is held, never the first ones in their place.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import { AgentKind, SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandInPlace, standIn } from "@earendil-works/pi-roam/v1/testing/page";
import { componentOf, ErrorLine, type MakeState } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { SessionDefaults } from "../contract.ts";
import { DefaultsMake } from "../defaults-form.tsx";
import { useMainConversation, useSessionAgent } from "../session-agent.ts";

const pi = ids.workspace("pi");
const session = ids.workspace("session");
const agent = ids.thing("agent", AgentKind);
const defaults = ids.thing("defaults", SessionDefaultsKind);
const main = ids.conversation("1");

const NO_READ = [] as const;

/** A's hold's state and the main conversation's, as text. */
function Probe() {
	const hold = useSessionAgent(sessionOf(session), NO_READ);
	const main = useMainConversation(sessionOf(session));
	return <output data-probe="">{`${hold.kind} ${main.kind === "ready" ? main.main : main.kind}`}</output>;
}

/** The refusal line's stand-in (the line is the things plugin's): its words. */
function Refusal({ text }: { readonly text?: string }) {
	return text === undefined ? null : <p data-error-line="">{text}</p>;
}

/** The session's things: A with Read, or none; the session's row facts `facts` (none: no summary yet). */
function tree(things: StandInPlace["things"], facts?: StandInPlace["facts"]): StandInPlace {
	return {
		workspace: pi,
		kind: ids.kind("pi.things.pi"),
		name: "Root",
		children: [
			{
				workspace: session,
				kind: SessionWorkspace.name,
				name: "Session",
				things,
				...(facts === undefined ? {} : { facts }),
			},
		],
	};
}

const AGENT_SERVED = standIn(AgentKind, ({ answer }) => ({
	conversations: constant({ rows: [] }) as never,
	subagents: constant({ rows: [], moreAfter: false }),
	archivedSubagents: constant({ rows: [], moreAfter: false }),
	settings: constant({ rows: [] }) as never,
	model: constant(null),
	location: constant(null),
	main: constant(main),
	setModel: (args, ctx) => answer("setModel", args, ctx),
	moveLocation: (args, ctx) => answer("moveLocation", args, ctx),
	setCompaction: (args, ctx) => answer("setCompaction", args, ctx),
	setMain: (args, ctx) => answer("setMain", args, ctx),
	addAgent: (args, ctx) => answer("addAgent", args, ctx),
	setTools: (args, ctx) => answer("setTools", args, ctx),
	archiveAgent: (args, ctx) => answer("archiveAgent", args, ctx),
}));

describe("a session's agent thing on the page", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	// Page audit round 2 (sessions-subagents-1 A1): both stayed loading for good.
	it("answers unavailable for a session without an agent thing of its own, and for a place refused", async () => {
		page = await pageStandIns({ tree: tree([]), serve: [AGENT_SERVED] }, context);
		page.render(<Probe />);
		// The main conversation is the session's own hold's: no summary yet, the root.
		await waitFor(() => assert.equal(document.querySelector("[data-probe]")?.textContent, `unavailable ${main}`));
		page.behavior.setTicks(session, "none");
		await waitFor(() => assert.equal(document.querySelector("[data-probe]")?.textContent, "unavailable unavailable"));
		assert.deepEqual(page.errors, []);
	});

	it("answers the summary's main, never A's", async () => {
		const moved = ids.conversation("7");
		const summary = { run: "idle", busy: 0, answeredAt: 0, main: moved };
		page = await pageStandIns(
			{
				tree: tree([{ thing: agent, kind: AgentKind.name, name: "Agents", ticks: ["read"] }], { summary }),
				serve: [AGENT_SERVED],
			},
			context,
		);
		page.render(<Probe />);
		await waitFor(() => assert.equal(document.querySelector("[data-probe]")?.textContent, `ready ${moved}`));
		assert.deepEqual(page.errors, []);
	});

	it("answers A held and the main conversation, and unavailable once the place is refused", async () => {
		page = await pageStandIns(
			{
				tree: tree([{ thing: agent, kind: AgentKind.name, name: "Agents", ticks: ["read"] }]),
				serve: [AGENT_SERVED],
			},
			context,
		);
		page.render(<Probe />);
		await waitFor(() => assert.equal(document.querySelector("[data-probe]")?.textContent, `ready ${main}`));
		page.behavior.setTicks(session, "none");
		await waitFor(() => assert.equal(document.querySelector("[data-probe]")?.textContent, "unavailable unavailable"));
		assert.deepEqual(page.errors, []);
	});
});

describe("the defaults' make form", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	// Page audit round 2 (sessions-subagents-1 P3): a failed read started the form from the first defaults, which share
	// what a private place above keeps.
	it("holds Make with the failure's words while the nearest defaults failed, never the first ones", async () => {
		page = await pageStandIns(
			{
				components: [componentOf(ErrorLine, Refusal)],
				tree: tree([{ thing: defaults, kind: SessionDefaultsKind.name, name: "Defaults", ticks: ["read"] }]),
				serve: [
					// The object fails to activate: its hold fails, as a broken store's would.
					standIn(SessionDefaultsKind, () => {
						throw new Error("the defaults are broken");
					}),
				],
			},
			context,
		);
		const states: MakeState<{ readonly defaults: SessionDefaults }>[] = [];
		page.render(
			<DefaultsMake
				blocked={false}
				onState={(state) => {
					states.push(state);
				}}
				workspace={sessionOf(session)}
			/>,
		);
		await waitFor(() => assert.ok(document.querySelector("[data-error-line]") !== null));
		assert.ok(states.length > 0 && states.every((state) => state.kind === "missing"), JSON.stringify(states));
		assert.deepEqual(
			page.errors.map((error) => (error as { readonly kind?: string }).kind),
			["activation_failed"],
			"the host's report of the broken object, nothing else",
		);
	});
});
