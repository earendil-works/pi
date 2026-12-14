// The port forwards' Settings part (`forwards-settings.tsx`) on page stand-ins: a machine's forwards live by port
// under its name, and a machine whose forwards can't be read keeps its section and says why (it dropped out without a
// word). The part in a browser on the real server: `web.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, ordered, type Static } from "@earendil-works/p4/v1";
import { type MachineId, MachineRow, Machines, MachineV1 } from "@earendil-works/p4/v1/environments";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInRows,
} from "@earendil-works/p4/v1/testing/page";
import { useThing } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { Forward, ForwardsOn, PortsKind } from "../contract.ts";
import { ForwardsSettings } from "../forwards-settings.tsx";

const pi = ids.workspace("pi");
const ports = ids.thing("ports", PortsKind);
// A machine's id as the page reads it: any thing implementing the machine interface.
const box = ids.thing("box", MachineV1) as MachineId;

/** The machine the reader sees at Pi. */
const BOX: Static<typeof MachineRow> = {
	machine: box,
	name: "Build box",
	sortName: "build box",
	usable: true,
	agentsWork: true,
	status: "ready",
};

/** `Machines` at Pi: the build box. */
const MACHINES: StandIn = (() => {
	const rows = standInRows("machines", ordered(MachineRow, { key: ["machine"], order: ["sortName", "machine"] }), [
		BOX,
	]);
	return {
		serve: (host) => {
			rows.serve(host);
			host.serve(
				Machines,
				(_params, _principal, _admitted, self) => ({ machines: rows.list(self, "machines").value }),
				{
					admit: () => constant(allow({})),
				},
			);
		},
	};
})();

/** A forward the box carries. */
const WEB: Forward = {
	forward: "web" as Forward["forward"],
	port: 5173,
	name: "web",
	public: false,
	opened: null,
	url: "https://web.example",
	publicUrl: null,
};

/** `ForwardsOn` of the box: its forwards (`forwards`), or a follow that fails (`undefined`). */
function forwardsOn(forwards: readonly Forward[] | undefined): StandIn {
	const rows = standInRows("forwards", ordered(Forward, { key: ["forward"], order: ["port"] }), forwards ?? []);
	return {
		serve: (host) => {
			rows.serve(host);
			host.serve(
				ForwardsOn,
				(_params, _principal, _admitted, self) => {
					if (forwards === undefined) throw new Error("the carrier can't be reached");
					return { status: constant({ kind: "ready" } as const), forwards: rows.list(self, "forwards").value };
				},
				{ admit: () => constant(allow({ kind: ids.kind("test.box") })) },
			);
		},
	};
}

/** The part at Pi, held as its host holds it. */
function Settings() {
	const hold = useThing(PortsKind, pi, ports, NO_READ);
	return hold.kind === "ready" ? (
		<ForwardsSettings held={hold.held} readOnly={false} route={NO_ROUTE} thing={ports} workspace={pi} />
	) : null;
}

const NO_READ = [] as const;

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

describe("port forwards' Settings", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/** The part for an owner with Read on port forwards, `ForwardsOn` served by `served`. */
	async function opened(served: StandIn, allowWarnings?: string): Promise<PageStandIns> {
		page = await pageStandIns(
			{
				as: { person: ids.person("olga"), name: "Olga", owner: true },
				builtIns: ["things"],
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Pi",
					things: [{ thing: ports, kind: PortsKind.name, name: "Port forwards", ticks: ["read", "manage"] }],
				},
				serve: [
					MACHINES,
					served,
					standIn(PortsKind, ({ answer }) => ({
						open: (args, ctx) => answer("open", args, ctx),
						setPublic: (args, ctx) => answer("setPublic", args, ctx),
						close: (args, ctx) => answer("close", args, ctx),
						forwardsOn: (args, ctx) => answer("forwardsOn", args, ctx),
						forwardPort: (args, ctx) => answer("forwardPort", args, ctx),
						closePort: (args, ctx) => answer("closePort", args, ctx),
					})),
				],
				...(allowWarnings === undefined ? {} : { allowWarnings }),
			},
			context,
		);
		page.render(<Settings />);
		return page;
	}

	it("lists a machine's forwards under its name", async () => {
		const on = await opened(forwardsOn([WEB]));
		await waitFor(() => assert.ok(document.querySelector(`[data-ports-forward="${WEB.forward}"]`) !== null));
		assert.ok(
			document.querySelector(`[data-ports-machine="${box}"]`)?.textContent?.includes("Build box"),
			"under the machine's name",
		);
		assert.deepEqual(on.errors, []);
	});

	// Page audit round 2 (auth-small-1 P7): a failed `ForwardsOn` dropped the machine's section, heading and all.
	it("keeps a machine's section and says why when its forwards can't be read", async () => {
		await opened(forwardsOn(undefined), "the stand-in's ForwardsOn fails on purpose");
		await waitFor(() =>
			assert.ok(document.querySelector(`[data-ports-machine="${box}"] [data-error-line]`) !== null),
		);
		assert.ok(
			document.querySelector(`[data-ports-machine="${box}"]`)?.textContent?.includes("Build box"),
			"under the machine's name",
		);
	});
});
