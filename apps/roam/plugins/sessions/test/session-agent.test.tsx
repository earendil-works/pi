// A session's agent thing and the nearest defaults in a page (`session-agent.ts`, `nearest-defaults.ts`,
// `defaults-form.tsx`): a session without an agent thing of its own, and a place the reader is refused, answer
// unavailable, never loading for good; the main conversation is the session's summary's (the root while it has none),
// read with the session's own hold, unavailable with it; defaults that failed are no start for the make form: their
// words show and Make is held, never the first ones in their place.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import { AgentKind, FIRST_DEFAULTS, SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { type MakeState, useThings } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { present, worldPage } from "../../../test/world-page.tsx";
import type { SessionDefaults } from "../contract.ts";
import { DefaultsMake } from "../defaults-form.tsx";
import { useMainConversation, useSessionAgent } from "../session-agent.ts";

const NO_READ = [] as const;

/** A's hold's state and the main conversation's, as text. */
function Probe({ session }: { readonly session: SessionId }) {
	const hold = useSessionAgent(session, NO_READ);
	const main = useMainConversation(session);
	return <output data-probe="">{`${hold.kind} ${main.kind === "ready" ? main.main : main.kind}`}</output>;
}

/** The session's own A is fixed. Keep it out of this reader's list alone, leaving the session available. */
function Listed({ session }: { readonly session: SessionId }) {
	const list = useThings(session, { kind: AgentKind });
	return <p data-listed="">{list.kind === "ready" ? list.rows.length : list.kind}</p>;
}

/** A reader of Team, with access to the session made there. */
function opened() {
	return worldPage({ as: "viewer", builtIns: ["things"] }, async ({ team, place, things, role }) => {
		const session = sessionOf(await place("Session", team, SessionWorkspace));
		const agent = (await things.placesIn(session)).find((row) => row.kind === AgentKind.name)!.thing;
		return { session, agent, role };
	});
}

describe("a session's agent thing on the page", () => {
	// Page audit round 2 (sessions-subagents-1 A1): both stayed loading for good.
	it("answers unavailable for a session without an agent thing of its own, and for a place refused", async () => {
		const { page, session, agent, role } = await opened();
		await role(session, "none", { thing: agent });
		page.render(
			<>
				<Listed session={session} />
				<Probe session={session} />
			</>,
		);
		await waitFor(() => assert.equal(document.querySelector("[data-listed]")?.textContent, "0"));
		// The main conversation is the session's own hold's: no summary yet, the root.
		await waitFor(() =>
			assert.equal(document.querySelector("[data-probe]")?.textContent, `unavailable ${ROOT_CONVERSATION}`),
		);
		await role(session, "none");
		await waitFor(() => assert.equal(document.querySelector("[data-probe]")?.textContent, "unavailable unavailable"));
	});

	it("answers the summary's main, never A's", async () => {
		const moved = ids.conversation("7");
		const summary = { run: "idle", busy: 0, answeredAt: ids.epochMs(0), main: moved };
		const { page, session } = await opened();
		await page.things.setFacts({ row: session, kind: SessionWorkspace.name, summary });
		page.render(<Probe session={session} />);
		await waitFor(() => assert.equal(document.querySelector("[data-probe]")?.textContent, `ready ${moved}`));
	});

	it("answers A held and the main conversation, and unavailable once the place is refused", async () => {
		const { page, session, role } = await opened();
		page.render(<Probe session={session} />);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-probe]")?.textContent, `ready ${ROOT_CONVERSATION}`),
		);
		await role(session, "none");
		await waitFor(() => assert.equal(document.querySelector("[data-probe]")?.textContent, "unavailable unavailable"));
	});
});

describe("the defaults' make form", () => {
	// Page audit round 2 (sessions-subagents-1 P3): a failed read started the form from the first defaults, which share
	// what a private place above keeps.
	it("holds Make with the failure's words while the nearest defaults failed, never the first ones", async () => {
		// A defaults thing can live in Team but not inside a session: it governs sessions below.
		const { page } = await worldPage({ as: "editor", builtIns: ["things"] }, async ({ team, thing }) => ({
			defaults: await thing(SessionDefaultsKind, "Defaults", team, { defaults: FIRST_DEFAULTS }),
		}));
		page.calls.refuseHolds(SessionDefaultsKind, "the defaults are broken");
		const states: MakeState<{ readonly defaults: SessionDefaults }>[] = [];
		page.render(
			<DefaultsMake
				blocked={false}
				onState={(state) => {
					states.push(state);
				}}
				workspace={page.team}
			/>,
		);
		assert.equal((await present("[data-error-line]")).textContent, "the defaults are broken");
		await page.loaded();
		assert.ok(states.length > 0 && states.every((state) => state.kind === "missing"), JSON.stringify(states));
	});
});
