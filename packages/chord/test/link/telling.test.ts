// Tests of the telling link (`telling.ts`, ERNDL-1309): it tells once who closed it first, this side (`close`) or the
// peer's (the inner link's close), runs its user's close listener either way (also one set after the close), and closes
// without telling at `end`; once closed, however, it keeps neither its events nor its listener.

import { describe, expect, it } from "vitest";
import { memoryLinkPair, TellingLink } from "../../src/link/index.ts";
import { expectCollected, flushed } from "../support.ts";

/** A telling link over one end of a memory pair, the other end, what it told and what its listener heard. */
function telling() {
	const [inner, peer] = memoryLinkPair();
	const told: string[] = [];
	const link = new TellingLink(inner, { linkLost: () => told.push("lost"), linkClosed: () => told.push("closed") });
	const heard: string[] = [];
	link.onClose(() => heard.push("closed"));
	return { link, peer, told, heard };
}

describe("a telling link", () => {
	it("tells a close by this side once, and runs its listener", async () => {
		const { link, peer, told, heard } = telling();
		link.close();
		link.close();
		peer.close();
		await flushed();
		expect(told).toEqual(["lost"]);
		expect(heard).toEqual(["closed"]);
	});

	it("tells a close by the peer's side once, and runs its listener", async () => {
		const { link, peer, told, heard } = telling();
		peer.close();
		await flushed();
		link.close();
		expect(told).toEqual(["closed"]);
		expect(heard).toEqual(["closed"]);
	});

	it("tells nothing when it ends, and nothing after", async () => {
		const { link, peer, told, heard } = telling();
		link.end();
		link.close();
		peer.close();
		await flushed();
		expect(told).toEqual([]);
		expect(heard).toEqual(["closed"]);
	});

	it("runs a listener set after the close at once", () => {
		const { link } = telling();
		link.close();
		let ran = false;
		link.onClose(() => {
			ran = true;
		});
		expect(ran).toBe(true);
	});

	it("passes messages both ways", async () => {
		const { link, peer } = telling();
		const got: number[] = [];
		link.onMessage((message) => got.push(message[0]!));
		peer.onMessage((message) => got.push(message[0]! * 10));
		peer.send(new Uint8Array([1]));
		link.send(new Uint8Array([2]));
		await flushed();
		expect(got.sort()).toEqual([1, 20]);
	});
});

describe("a closed telling link", () => {
	for (const end of ["the peer's close", "its own close", "its end"] as const) {
		it(`keeps neither its events nor its listener after ${end}`, async () => {
			const [inner, peer] = memoryLinkPair();
			let told = 0;
			// The callbacks' owners, held only by the link (a worker process, in a runner).
			const made = (): { link: TellingLink; owners: WeakRef<object>[] } => {
				const events = { linkLost: () => void told++, linkClosed: () => void told++ };
				const user = { heard: () => void told++ };
				const link = new TellingLink(inner, events);
				link.onClose(() => user.heard());
				return { link, owners: [new WeakRef(events), new WeakRef(user)] };
			};
			const { link, owners } = made();
			if (end === "the peer's close") peer.close();
			else if (end === "its own close") link.close();
			else link.end();
			await flushed();
			expect(told).toBe(end === "its end" ? 1 : 2);
			await expectCollected(...owners);
			// Still a closed link: a late listener runs at once.
			let late = false;
			link.onClose(() => {
				late = true;
			});
			expect(late).toBe(true);
		});
	}
});
