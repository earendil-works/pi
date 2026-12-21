// The Terminals pane's actions on page stand-ins (`pane-controls.ts`), the session's `Terminals` served by the test
// (its `open` answered when the test says), the session at a location its agent thing names, on a machine the person
// may use: New opens where the pane
// says it opens; a terminal opened shows only while the person stayed on the terminal shown when they asked for it.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	allow,
	type Context,
	constant,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	ordered,
	sessionOf,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInRows,
} from "@earendil-works/pi-roam/v1/testing/page";
import type { ViewRoute } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useMemo, useState } from "react";
import type { TerminalId } from "../contract.ts";
import { type Closed, TerminalRow, TerminalScreenOrder, Terminals } from "../own.ts";
import { TerminalsPane } from "../terminals-pane.tsx";
import { machineRow, machinesStandIn } from "./machines-stand-in.ts";

const pi = ids.workspace("pi");
const workspace = ids.workspace("session");
const session = sessionOf(workspace);
const agent = ids.thing("agent", AgentKind);
const machine = "m1" as MachineId;
const where = { machine, folder: "/home/anna/b" } as never;
const t1 = "t1" as TerminalId;
const t2 = "t2" as TerminalId;
const t3 = "t3" as TerminalId;

const TerminalOrder = ordered(TerminalRow, { key: ["terminal"], order: ["number"] });

/** Terminal `terminal`, number `number`, running. */
const row = (terminal: TerminalId, number: number): TerminalRow => ({
	terminal,
	number,
	name: "",
	location: { machine, folder: "/home/anna/a" as never },
	opener: { kind: "server" },
	openedAt: 1000 as EpochMs,
	run: { kind: "running" },
});

/**
 * A call the test answers through `asked`'s answer, or that ends with its context (the page's close): one left
 * unanswered never holds the close's drain.
 */
function answeredOrAborted<T>(ctx: Context, asked: (answer: (value: T) => void) => void): Promise<T> {
	return new Promise((answer, refuse) => {
		asked(answer);
		ctx.abortSignal?.addEventListener("abort", () => refuse(ctx.abortSignal?.reason), { once: true });
	});
}

/** A call that never answers: it ends only with its context (the page's close). */
const untilAborted = (ctx: Context): Promise<never> => answeredOrAborted(ctx, () => {});

/** Each `open` asked: its arguments and how the test answers it. */
let opens: { readonly args: unknown; answer(terminal: TerminalId): void }[] = [];

/** Each `close` asked: its terminal and how the test answers it. */
let closes: { readonly terminal: TerminalId; answer(closed: Closed): void }[] = [];

/** Each terminal the pane's route went to or replaced with, in order. */
let moves: (TerminalId | undefined)[] = [];

/** The pane at a route of its own, starting at `start`. */
function Routed({ start }: { readonly start: TerminalId | undefined }) {
	const [value, setValue] = useState(start);
	const route = useMemo(
		(): ViewRoute<TerminalId | undefined> => ({
			value,
			inner: [],
			go: (to) => {
				moves.push(to);
				setValue(to);
			},
			replace: (to) => {
				moves.push(to);
				setValue(to);
			},
		}),
		[value],
	);
	return <TerminalsPane conversation={"c1" as never} route={route} session={session} />;
}

describe("the Terminals pane's actions", () => {
	let page: PageStandIns;
	const rows = standInRows("terminals", TerminalOrder, []);
	const screens = standInRows("screens", TerminalScreenOrder, []);

	beforeEach(async () => {
		opens = [];
		closes = [];
		moves = [];
		const served: StandIn = {
			serve: (host) =>
				host.serve(
					Terminals,
					(_params, _principal, _admitted, self) => ({
						terminals: rows.list(self, "terminals").value as never,
						screens: screens.list(self, "screens").value as never,
						open: (args, ctx) =>
							answeredOrAborted(ctx, (answer) => {
								opens.push({ args, answer: (terminal) => answer({ terminal }) });
							}),
						attach: (_args, ctx) => untilAborted(ctx),
						close: ({ terminal }, ctx) =>
							answeredOrAborted(ctx, (answer) => {
								closes.push({ terminal, answer });
							}),
						rename: (_args, ctx) => untilAborted(ctx),
						resize: (_args, ctx) => untilAborted(ctx),
						theme: (_args, ctx) => untilAborted(ctx),
					}),
					{ admit: () => constant(allow({})) },
				),
		};
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					children: [
						{
							workspace,
							kind: SessionWorkspace.name,
							name: "Session",
							things: [{ thing: agent, kind: AgentKind.name, name: "Agents", ticks: ["read"] }],
						},
					],
				},
				builtIns: ["things"],
				serve: [
					rows,
					screens,
					served,
					machinesStandIn([machineRow(machine, "m1", "use")]).standIn,
					standIn(AgentKind, ({ answer }) => ({
						conversations: constant({ rows: [] }) as never,
						subagents: constant({ rows: [], moreAfter: false }),
						archivedSubagents: constant({ rows: [], moreAfter: false }),
						settings: constant({ rows: [] }) as never,
						model: constant(null),
						location: constant(where),
						main: constant(null),
						setModel: (args, ctx) => answer("setModel", args, ctx),
						moveLocation: (args, ctx) => answer("moveLocation", args, ctx),
						setCompaction: (args, ctx) => answer("setCompaction", args, ctx),
						setMain: (args, ctx) => answer("setMain", args, ctx),
						addAgent: (args, ctx) => answer("addAgent", args, ctx),
						setTools: (args, ctx) => answer("setTools", args, ctx),
						archiveAgent: (args, ctx) => answer("archiveAgent", args, ctx),
					})),
				],
			},
			context,
		);
	});

	afterEach(async () => {
		await page.close(context);
	});

	/** New, once it can be pressed (where the session works is known). */
	const pressNew = async () => {
		const button = await waitFor(() => {
			const found = document.querySelector<HTMLButtonElement>("[data-terminals-new]");
			assert.ok(found !== null && !found.disabled);
			return found;
		});
		await page.user.click(button);
	};

	// Page audit: New said the session's location but asked the server for its own choice, the main conversation's
	// reported location (the place moved from while a run goes on).
	it("opens New where the pane says it opens", async () => {
		rows.set([]);
		page.render(<Routed start={undefined} />);
		await pressNew();
		await waitFor(() => assert.equal(opens.length, 1));
		assert.deepEqual((opens[0]!.args as { readonly at?: unknown }).at, where);
		assert.deepEqual(page.errors, []);
	});

	// Page audit: New's answer moved the pane to the new terminal although the person had shown another meanwhile.
	it("shows a terminal opened only while the person stayed on the one shown when they asked", async () => {
		rows.set([row(t1, 1), row(t2, 2)]);
		page.render(<Routed start={t1} />);
		await pressNew();
		await waitFor(() => assert.equal(opens.length, 1));
		await page.user.click(document.querySelector<HTMLElement>(`[data-terminals-item="${t2}"]`)!);
		await waitFor(() => assert.deepEqual(moves, [t2]));
		rows.set([row(t1, 1), row(t2, 2), row(t3, 3)]);
		opens[0]!.answer(t3);
		await waitFor(() => assert.ok(document.querySelector(`[data-terminals-item="${t3}"]`) !== null));
		await new Promise((turn) => setTimeout(turn, 50));
		assert.deepEqual(moves, [t2]);
		// Asked again and stayed: it shows.
		await pressNew();
		await waitFor(() => assert.equal(opens.length, 2));
		opens[1]!.answer(t3);
		await waitFor(() => assert.deepEqual(moves, [t2, t3]));
		assert.deepEqual(page.errors, []);
	});

	// Page audit (round 2): a route naming a closed terminal (an earlier tool card's "Open terminal 2") showed another.
	it("says a terminal is no longer there instead of showing another as it", async () => {
		rows.set([row(t1, 1)]);
		page.render(<Routed start={t3} />);
		await page.screen.findByText("This terminal no longer exists.");
		assert.deepEqual(page.errors, []);
	});

	// Page audit (round 2): Kill on A, a switch to B while it asked, and A's late busy answer opened A's question over B.
	it("asks about a busy terminal only while the person stayed where they killed it from", async () => {
		rows.set([row(t1, 1), row(t2, 2)]);
		page.render(<Routed start={t1} />);
		const kill = await waitFor(() => {
			const found = document.querySelector<HTMLElement>(`[data-terminals-kill="${t1}"]`);
			assert.ok(found !== null);
			return found;
		});
		await page.user.click(kill);
		await waitFor(() => assert.equal(closes.length, 1));
		await page.user.click(document.querySelector<HTMLElement>(`[data-terminals-item="${t2}"]`)!);
		await waitFor(() => assert.deepEqual(moves, [t2]));
		closes[0]!.answer({ kind: "busy", program: "vim" });
		await new Promise((turn) => setTimeout(turn, 50));
		assert.ok(document.querySelector("[data-terminals-busy]") === null, "no question");
		assert.deepEqual(page.errors, []);
	});
});
