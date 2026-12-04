// Tests of the holders' demand of an object's followed members (`member-demand.ts`): each member reaches the attempt
// that runs once when its first holder comes and once when its last leaves; an older version's implied members count;
// a holder waits for the first outcome of its implied and declared members, the wait ending at the first outcome, at
// its instance's detach (silently), or once nothing is demanded.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { evolve, int, local, whileFollowed } from "../../src/contracts/index.ts";
import { type DemandInstance, MemberDemand, type MemberDemander } from "../../src/host/member-demand.ts";
import type { Holder } from "../../src/host/object.ts";
import { NO_SNAPSHOT, Replica } from "../../src/remote/replica.ts";
import { Batch, type DeriveSource } from "../../src/state/internal.ts";
import { delivered } from "../support.ts";

const V1 = local("test.demand", { version: 1, params: {}, members: { n: int(), m: whileFollowed(int()) } });
// v2 has `n` followed: a v1 holder implies it.
const V2 = evolve(V1, (e) => e.state("n", whileFollowed(int())));

/** A demander that logs what reaches it. */
function demander(log: string[]): MemberDemander {
	return { demand: (member, followed) => void log.push(`${followed ? "+" : "-"}${member}`) };
}

/** A holder of `version` following `members`, as the demand reads one. */
function holder(version: number, members: readonly string[]): Holder {
	return { contract: { version, fingerprint: "" }, followedMembers: () => members } as unknown as Holder;
}

/** An instance of v2 whose members `m` and `n` have no value yet, and a batch to give them one. */
function instance(): {
	readonly instance: DemandInstance;
	readonly m: Replica;
	readonly n: Replica;
	readonly batch: Batch;
} {
	const batch = new Batch(() => {}, undefined);
	const m = new Replica(batch, NO_SNAPSHOT);
	const n = new Replica(batch, NO_SNAPSHOT);
	const stateMembers = new Map<string, DeriveSource>([
		["m", m],
		["n", n],
	]);
	return { instance: { served: { contract: V2 }, stateMembers }, m, n, batch };
}

describe("member demand", () => {
	it("tells the running attempt each member once at its first holder and once at its last; implied ones too", () => {
		const log: string[] = [];
		const demand = new MemberDemand({ contract: V2, demanding: demander(log), holdersMoved: () => {} });
		const [a, b] = [holder(2, ["m"]), holder(2, ["m"])];
		demand.held(a);
		demand.held(b);
		demand.released(a);
		expect(log).toEqual(["+m"]);
		demand.released(b);
		const older = holder(1, []);
		demand.held(older);
		demand.released(older);
		expect(log).toEqual(["+m", "-m", "+n", "-n"]);
	});

	it("waits for a declared member's first outcome and tells the holders once it has one", async () => {
		let told = 0;
		const demand = new MemberDemand({ contract: V2, demanding: undefined, holdersMoved: () => void told++ });
		const declaring = holder(2, ["m"]);
		demand.held(declaring);
		const { instance: at, m, batch } = instance();
		expect(demand.hydratedFor(2, at, ["m"])).toBe(false);
		batch.commit(() => m.adopt(1, [["r", 1]], false), context);
		await delivered();
		expect([told, demand.hydratedFor(2, at, ["m"])]).toEqual([1, true]);
		demand.released(declaring);
	});

	it("ends the waits on a detached instance's members silently, and every wait once nothing is demanded", async () => {
		let told = 0;
		const demand = new MemberDemand({ contract: V2, demanding: undefined, holdersMoved: () => void told++ });
		const declaring = holder(1, ["m"]);
		demand.held(declaring);
		const first = instance();
		const second = instance();
		// A v1 holder waits for its declared `m` and its implied `n`, on two instances.
		expect(demand.hydratedFor(1, first.instance, ["m"])).toBe(false);
		expect(demand.hydratedFor(1, second.instance, ["m"])).toBe(false);
		demand.instanceDetached(first.instance);
		expect([first.m.dependents.size, first.n.dependents.size, second.m.dependents.size]).toEqual([0, 0, 1]);
		demand.released(declaring);
		expect([second.m.dependents.size, second.n.dependents.size]).toEqual([0, 0]);
		await delivered();
		expect(told).toBe(0);
	});
});
