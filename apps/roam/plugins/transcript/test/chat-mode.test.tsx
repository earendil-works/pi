// Chat mode's choice in a session's composer (`chat-mode.tsx`) on page stand-ins, the session's presence a stand-in:
// decided once, on when someone else is here then, off when the reader is alone, and not before the presence counts
// the reader (a second person would look alone); after that only the reader's switch changes it, never a join or a
// leave.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, Me, type PersonId } from "@earendil-works/pi-roam/v1";
import { type PresentPerson, SessionPresence } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useEffect } from "react";
import { DecideChatMode, useChatMode } from "../chat-mode.tsx";

const pi = ids.workspace("pi");
const session = ids.session("deploy");
const anna = ids.person("anna");
const ben = ids.person("ben");

/** Who is here, as the presence says it. */
type Here = { readonly count: number; readonly first: readonly PresentPerson[] };

let page: PageStandIns | undefined;

/**
 * Shows the reader's mode (`data-mode`) with its switch, deciding it while undecided, as the session's composer does,
 * and how many are here (`data-count`): a test waits on it to know a join or a leave reached the page.
 */
function Probe({ person }: { readonly person: PersonId }) {
	const chat = useChatMode(session, person);
	const presence = useHeld(SessionPresence, { session }, COUNT);
	return (
		<>
			{chat === undefined ? <DecideChatMode person={person} session={session} /> : null}
			<p data-count={presence.kind === "ready" ? presence.held.data.count : ""} />
			<button
				data-mode={chat === undefined ? "undecided" : chat.on ? "on" : "off"}
				onClick={chat?.toggle}
				type="button"
			/>
		</>
	);
}

/** Makes a page for Anna with `here` present; answers how to change who is here. */
async function setup(here: Here): Promise<(next: Here) => void> {
	let change = (_next: Here) => {};
	page = await pageStandIns(
		{
			tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
			as: { person: anna, name: "Anna" },
			builtIns: ["transcript", "preferences"],
			serve: [
				{
					serve: (host) =>
						host.serve(
							SessionPresence,
							(_params, _principal, _admitted, self) => {
								const value = self.writable<Here>(here);
								change = (next) => value.set(next);
								return {
									count: self.derive([value], ([at]) => at.count),
									first: self.derive([value], ([at]) => [...at.first]),
								};
							},
							{ admit: () => constant(allow({})) },
						),
				},
			],
		},
		context,
	);
	return (next) => change(next);
}

async function opened(here: Here): Promise<(next: Here) => void> {
	const change = await setup(here);
	page!.render(<Probe person={anna} />);
	return change;
}

/** What the probe reads of the presence. */
const COUNT = ["count"] as const;

/** Once the page has `count` people here. */
const counted = (count: number) =>
	waitFor(() => assert.equal(document.querySelector("[data-count]")?.getAttribute("data-count"), String(count)));

/** The probe's mode once it shows `mode`. */
const shows = (mode: string) =>
	waitFor(() => assert.equal(document.querySelector("[data-mode]")?.getAttribute("data-mode"), mode));

const ANNA = { person: anna, name: "Anna" };
const BEN = { person: ben, name: "Ben" };

describe("a reader's chat mode", () => {
	afterEach(async () => {
		const done = page;
		page = undefined;
		if (done === undefined) return;
		try {
			assert.deepEqual(done.errors, []);
		} finally {
			await done.close(context);
		}
	});

	it("keeps the saved choice when presence is counted before the slot knows its reader", async () => {
		await setup({ count: 1, first: [ANNA] });
		const key = `pi.page-slot:${anna}:pi.transcript.chat-mode:${anna}:${session}`;
		window.localStorage.setItem(key, JSON.stringify({ version: 1, lastUse: 1, value: "chat" }));
		// The frame holds presence before the composer decides the mode. Let only that hold answer first.
		function Present() {
			const presence = useHeld(SessionPresence, { session }, ["count", "first"]);
			return presence.kind === "ready" ? (
				<p data-count={presence.held.data.count}>{presence.held.data.first.length}</p>
			) : null;
		}
		page!.render(<Present />);
		await counted(1);
		page!.frames.gate(Me.name);
		// The parent's effect runs after DecideChatMode's, even if React delayed the effects after the hold.
		let mounted = false;
		function Mounted() {
			useEffect(() => {
				mounted = true;
			}, []);
			return <Probe person={anna} />;
		}
		page!.render(<Mounted />);
		await waitFor(() =>
			assert.ok(mounted && page!.frames.held().some((f) => f.kind === "hold" && f.contract === Me.name)),
		);
		page!.frames.release();
		const record = () => JSON.parse(window.localStorage.getItem(key)!);
		await waitFor(() => assert.ok(record().lastUse > 1));
		assert.equal(record().value, "chat", "deciding the default didn't overwrite the person's choice");
		await shows("on");
	});

	it("starts off for a reader alone, and stays off when someone joins", async () => {
		const set = await opened({ count: 1, first: [ANNA] });
		await shows("off");
		set({ count: 2, first: [ANNA, BEN] });
		await counted(2);
		await shows("off");
	});

	it("starts on for a reader joining someone, and stays on when they leave; the switch turns it off", async () => {
		const set = await opened({ count: 2, first: [ANNA, BEN] });
		await shows("on");
		set({ count: 1, first: [ANNA] });
		await counted(1);
		await shows("on");
		await page!.user.click(document.querySelector<HTMLElement>("[data-mode]")!);
		await shows("off");
	});

	it("waits until the presence counts the reader: someone else alone there is no reader alone", async () => {
		const set = await opened({ count: 1, first: [BEN] });
		await counted(1);
		await shows("undecided");
		set({ count: 2, first: [ANNA, BEN] });
		await shows("on");
	});
});
