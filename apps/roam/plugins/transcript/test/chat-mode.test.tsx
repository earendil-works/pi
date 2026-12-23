// Chat mode's choice in a session's composer (`chat-mode.tsx`) in Chromium, a second client holding presence:
// decided once, on when someone else is here then, off when the reader is alone, and not before the presence counts
// the reader (a second person would look alone); after that only the reader's switch changes it, never a join or a
// leave.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Me, type PersonId, type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import { SessionPresence, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useEffect } from "react";
import { join, leave } from "../../../test/session-presence.node.ts";
import { worldPage } from "../../../test/world-page.tsx";
import { DecideChatMode, useChatMode } from "../chat-mode.tsx";

/**
 * Shows the reader's mode (`data-mode`) with its switch, deciding it while undecided, as the session's composer does,
 * and how many are here (`data-count`): a test waits on it to know a join or a leave reached the page.
 */
function Probe({ person, session }: { readonly person: PersonId; readonly session: SessionId }) {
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

/** Anna's page and Ben, who can join the same session through his own client. */
async function setup() {
	return worldPage({ builtIns: ["transcript", "preferences"] }, async ({ person, someone, place, team }) => ({
		anna: person,
		ben: await someone("Ben", "editor"),
		session: sessionOf(await place("Deploy fix", team, SessionWorkspace)),
	}));
}

/** What the probe reads of the presence. */
const COUNT = ["count"] as const;

/** Once the page has `count` people here. */
const counted = (count: number) =>
	waitFor(() => assert.equal(document.querySelector("[data-count]")?.getAttribute("data-count"), String(count)));

/** The probe's mode once it shows `mode`. */
const shows = (mode: string) =>
	waitFor(() => assert.equal(document.querySelector("[data-mode]")?.getAttribute("data-mode"), mode));

describe("a reader's chat mode", () => {
	it("keeps the saved choice when presence is counted before the slot knows its reader", async () => {
		const { page, anna, session } = await setup();
		const key = `pi.page-slot:${anna}:pi.transcript.chat-mode:${anna}:${session}`;
		window.localStorage.setItem(key, JSON.stringify({ version: 1, lastUse: 1, value: "chat" }));
		// The frame holds presence before the composer decides the mode. Let only that hold answer first.
		function Present() {
			const presence = useHeld(SessionPresence, { session }, ["count", "first"]);
			return presence.kind === "ready" ? (
				<p data-count={presence.held.data.count}>{presence.held.data.first.length}</p>
			) : null;
		}
		page.render(<Present />);
		await counted(1);
		page.frames.gate(Me.name);
		// The parent's effect runs after DecideChatMode's, even if React delayed the effects after the hold.
		let mounted = false;
		function Mounted() {
			useEffect(() => {
				mounted = true;
			}, []);
			return <Probe person={anna} session={session} />;
		}
		page.render(<Mounted />);
		await waitFor(() =>
			assert.ok(mounted && page.frames.held().some((f) => f.kind === "hold" && f.contract === Me.name)),
		);
		page.frames.release();
		const record = () => JSON.parse(window.localStorage.getItem(key)!);
		await waitFor(() => assert.ok(record().lastUse > 1));
		assert.equal(record().value, "chat", "deciding the default didn't overwrite the person's choice");
		await shows("on");
	});

	it("starts off for a reader alone, and stays off when someone joins", async () => {
		const { page, session, anna, ben } = await setup();
		page.render(<Probe person={anna} session={session} />);
		await shows("off");
		await join(session, ben);
		await counted(2);
		await shows("off");
	});

	it("starts on for a reader joining someone, and stays on when they leave; the switch turns it off", async () => {
		const { page, session, anna, ben } = await setup();
		await join(session, ben);
		page.render(<Probe person={anna} session={session} />);
		await shows("on");
		await leave();
		await counted(1);
		await shows("on");
		await page.user.click(document.querySelector<HTMLElement>("[data-mode]")!);
		await shows("off");
	});

	it("waits until the presence counts the reader: someone else alone there is no reader alone", async () => {
		const { page, session, ben } = await setup();
		// The page's hold already counts Anna. Decide for Ben so the first count has someone, but not the reader.
		page.render(<Probe person={ben} session={session} />);
		await counted(1);
		await page.loaded();
		await shows("undecided");
		await join(session, ben);
		await shows("on");
	});
});
