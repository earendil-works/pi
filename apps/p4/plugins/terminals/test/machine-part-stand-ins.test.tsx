// A machine's terminals in its Settings on page stand-ins (`machine-terminals-part.tsx`), the machine's
// `MachineTerminals` served by the test: Kill's question names the row as the list has it now, and goes once the row
// does (killed elsewhere, its session gone).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, type EpochMs } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn, standInRows } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { MachineTerminalsPart } from "../machine-terminals-part.tsx";
import { MachineTerminalOrder, type MachineTerminalRow, MachineTerminals } from "../own.ts";

const pi = ids.workspace("pi");
const machine = "m1" as MachineId;

/** A lost kept terminal `kept`, numbered `number`. */
const row = (kept: string, number: number): MachineTerminalRow => ({
	kept,
	owner: { kind: "lost" },
	number,
	name: "",
	startedAt: (1000 + number) as EpochMs,
	exitCode: null,
});

describe("a machine's terminals in its Settings", () => {
	let page: PageStandIns;
	const rows = standInRows("kept", MachineTerminalOrder, []);

	beforeEach(async () => {
		rows.set([row("k1", 1), row("k2", 2)]);
		const served: StandIn = {
			serve: (host) =>
				host.serve(
					MachineTerminals,
					(_params, _principal, _admitted, self) => ({
						terminals: rows.list(self, "terminals").value,
						kill: async () => null,
					}),
					{ admit: () => constant(allow({})) },
				),
		};
		page = await pageStandIns(
			{
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
				builtIns: ["things"],
				serve: [rows, served],
			},
			context,
		);
	});

	afterEach(async () => {
		await page.close(context);
	});

	// Page audit (round 2): the question kept a copy of the row it was opened for, so it stayed (with its old name)
	// after the row was gone.
	it("closes Kill's question once its row is gone from the list", async () => {
		page.render(<MachineTerminalsPart machine={machine} readOnly={false} workspace={pi} />);
		const kill = await waitFor(() => {
			const found = document.querySelector<HTMLElement>('[data-terminals-kept-kill="k1"]');
			assert.ok(found !== null);
			return found;
		});
		await page.user.click(kill);
		await waitFor(() => assert.ok(document.querySelector('[data-terminals-kept-confirm="k1"]') !== null));
		rows.set([row("k2", 2)]);
		await waitFor(() => assert.ok(document.querySelector("[data-terminals-kept-confirm]") === null));
		assert.deepEqual(page.errors, []);
	});
});
