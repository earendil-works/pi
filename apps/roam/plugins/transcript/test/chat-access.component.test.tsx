// A saved chat, opened before the other person's access is known. Gate the actual hold the session composer takes:
// even a replacement Composer asking to send to Pi must not get a message through during that time.

// roam-test: plugins test/plugins/transcript-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type GroupId,
	type PersonId,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { heldProbe } from "../../../test/held-probe.ts";
import { BY } from "../../../test/world-page.tsx";
import { ChatMember } from "../chat-member.ts";
import { Composer, type ComposerProps } from "../contract.web.ts";
import { transcriptPage } from "./transcript-page.tsx";

function saved(person: PersonId, session: SessionId) {
	localStorage.setItem(
		`pi.page-slot:${person}:pi.transcript.chat-mode:${person}:${session}`,
		JSON.stringify({ version: 1, lastUse: 1, value: "chat" }),
	);
}

/** The real session composer, with its answer about Ben held back. */
async function opening(shared: boolean, replacement = false) {
	let send: ComposerProps["send"] | undefined;
	const facet = defineFacet((_host, self) =>
		self.contribute(Components, [
			componentOf(
				Composer,
				(props) => {
					send = props.send;
					return <span data-replacement={props.chat?.on ? "chat" : "direct"} />;
				},
				{ replaces: true },
			),
		]),
	);
	const { page, show } = await transcriptPage(
		{ name: "Deploy", facets: replacement ? [{ name: "chat-replacement", facet }] : [] },
		async ({ someone, person, role }, session) => {
			saved(person, session);
			await role(session, shared ? "participant" : "viewer", { person: await someone("Ben") });
			return {};
		},
	);
	page.frames.gate(ChatMember.name);
	show();
	await waitFor(() =>
		assert.ok(
			page.frames.held().some((f) => f.kind === "hold" && f.contract === ChatMember.name),
			"Ben's access held back",
		),
	);
	return {
		page,
		ready: () => page.frames.release(),
		submit: () => send!(["for Ben"], { whenBusy: "steer", to: "agent" }, context),
	};
}

describe("a saved chat waiting for access", () => {
	for (const shared of [true, false]) {
		const to = shared ? "people" : "agent";
		it(`keeps the draft without queuing it, then a new Enter sends to ${to}`, async () => {
			const w = await opening(shared);
			const { page } = w;
			const field = await page.screen.findByRole("textbox", { name: "Message" });
			const send = page.screen.getByRole<HTMLButtonElement>("button", { name: "Send" });
			const submits = () => page.calls.log.filter((call) => call.method === "submit");
			await page.user.click(field);
			await page.user.keyboard("for Ben");
			await page.user.keyboard("{Enter}{Alt>}{Enter}{/Alt}{Control>}{Enter}{/Control}");
			assert.ok(send.disabled);
			assert.equal(field.textContent, "for Ben");
			assert.equal(submits().length, 0);
			w.ready();
			await waitFor(() => assert.ok(!send.disabled));
			await page.loaded();
			assert.equal(submits().length, 0, "not sent automatically");
			await page.user.keyboard("{Enter}");
			await waitFor(() => assert.equal(submits().length, 1));
			assert.equal((submits()[0]!.args[0] as { to: string }).to, to);
			await page.loaded();
		});
	}
	it("refuses an early send from a replacement composer", async () => {
		const w = await opening(true, true);
		await waitFor(() => assert.ok(document.querySelector('[data-replacement="direct"]') !== null));
		await assert.rejects(w.submit(), /Loading/);
		w.ready();
		await waitFor(() => assert.ok(document.querySelector('[data-replacement="chat"]') !== null));
		await w.page.loaded();
		assert.ok(!w.page.calls.log.some((call) => call.method === "submit"));
	});
});

it("checks only the members of each group and drops extra holds after the group shrinks", async () => {
	const { page, show, team, small, empty } = await transcriptPage(
		{ name: "Deploy" },
		async ({ person, things, someone }, session) => {
			saved(person, session);
			async function readers(name: string, size: number) {
				const group = await things.makeGroup({ name, managedBy: { kind: "people" } });
				await things.setRole({
					workspace: session,
					party: { kind: "group", group },
					role: "viewer",
					source: BY,
					by: BY,
				});
				const members: PersonId[] = [];
				for (let i = 0; i < size; i++) {
					const member = await someone(`${name} ${i}`);
					members.push(member);
					await things.addToGroup({ group, person: member, source: BY });
				}
				return { group, members };
			}
			return { team: await readers("Team", 5), small: await readers("Small", 2), empty: await readers("Empty", 0) };
		},
	);
	show();
	await waitFor(() =>
		assert.equal(document.querySelector("[data-message]")?.getAttribute("aria-placeholder"), "Message Pi…"),
	);
	await page.loaded();
	const sent = page.frames.holds().filter((frame) => frame.contract === ChatMember.name);
	type Check = { group: GroupId; index: number };
	const checked = sent.map(({ params }) => {
		const { group, index } = JSON.parse(params) as Check;
		return { group, index };
	});
	const order = (a: Check, b: Check) => a.group.localeCompare(b.group) || a.index - b.index;
	assert.deepEqual(
		checked.toSorted(order),
		[
			{ group: empty.group, index: 0 },
			{ group: small.group, index: 0 },
			{ group: small.group, index: 1 },
			...team.members.map((_, index) => ({ group: team.group, index })),
		].sort(order),
	);
	const probe = heldProbe(page.host);
	const holds = new Map(sent.map(({ id }, i) => [id, checked[i]!]));
	assert.equal(holds.size, 8);
	for (const person of team.members.slice(1))
		await page.things.removeFromGroup({ group: team.group, person, source: BY });
	await waitFor(() => {
		probe.drain();
		const released = page.frames
			.sent()
			.flatMap((frame) => (frame.kind === "release" && holds.has(frame.id) ? [holds.get(frame.id)!] : []));
		assert.equal(released.length, 4);
		assert.deepEqual(
			released.sort(order),
			team.members.slice(1).map((_, i) => ({ group: team.group, index: i + 1 })),
		);
	});
});
