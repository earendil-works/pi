// A saved chat, opened before the other person's access is known. Gate the actual hold the session composer takes:
// even a replacement Composer asking to send to Pi must not get a message through during that time.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	partyKey,
	sessionOf,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { insertText } from "@earendil-works/pi-roam/v1/testing/page";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { agentOf } from "../../../test/agent-stand-in.ts";
import { heldProbe } from "../../../test/held-probe.ts";
import { ChatMember } from "../chat-member.ts";
import { Composer, type ComposerProps } from "../contract.web.ts";
import { ANNA, party, transcriptWorld } from "./transcript-stand-ins.tsx";

const session = sessionOf(ids.workspace("deploy"));
const thing = agentOf(session);
const storage = {
	[`pi.page-slot:${ANNA}:pi.transcript.chat-mode:${ANNA}:${session}`]: JSON.stringify({
		version: 1,
		lastUse: 1,
		value: "chat",
	}),
};
const ben = party(ids.person("ben"), "Ben");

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
	const w = await transcriptWorld(
		{
			sessions: [{ session, name: "Deploy" }],
			query: `?session=${session}`,
			storage,
			facets: replacement ? [{ name: "chat-replacement", facet }] : [],
			answers: ({ method }) => (method === "check" ? [] : null),
			serve: [
				{
					serve: (host) =>
						host.serve(ChatMember, () => ({ result: constant({ sends: shared, size: 1 }) }), {
							admit: () => constant(allow({ member: null, size: 1 })),
						}),
				},
			],
		},
		context,
	);
	w.page.behavior.setPeople(thing, [ben]);
	w.page.frames.gate(ChatMember.name);
	w.show();
	return {
		page: w.page,
		ready: () => w.page.frames.release(),
		submit: () => send!(["for Ben"], { whenBusy: "steer", to: "agent" }, context),
		close: async () => {
			w.page.frames.release();
			await w.close(context);
		},
	};
}

describe("a saved chat waiting for access", () => {
	for (const shared of [true, false]) {
		const to = shared ? "people" : "agent";
		it(`keeps the draft without queuing it, then a new Enter sends to ${to}`, async () => {
			const w = await opening(shared);
			try {
				const { page } = w;
				const field = await page.screen.findByRole("textbox", { name: "Message" });
				const send = page.screen.getByRole<HTMLButtonElement>("button", { name: "Send" });
				const submits = () => page.log.calls.filter((call) => call.method === "submit");
				await page.user.click(field);
				insertText(field, "for Ben");
				await page.user.keyboard("{Enter}{Alt>}{Enter}{/Alt}{Control>}{Enter}{/Control}");
				assert.ok(send.disabled);
				assert.equal(field.textContent, "for Ben");
				assert.equal(submits().length, 0);
				w.ready();
				await waitFor(() => assert.ok(!send.disabled));
				assert.equal(submits().length, 0, "not sent automatically");
				await page.user.keyboard("{Enter}");
				await waitFor(() => assert.equal(submits().length, 1));
				assert.equal((submits()[0]!.args as { to: string }).to, to);
				assert.deepEqual(page.errors, []);
			} finally {
				await w.close();
			}
		});
	}
	it("refuses an early send from a replacement composer", async () => {
		const w = await opening(true, true);
		try {
			await waitFor(() => assert.ok(document.querySelector('[data-replacement="direct"]') !== null));
			await assert.rejects(w.submit(), /Loading/);
			w.ready();
			await waitFor(() => assert.ok(document.querySelector('[data-replacement="chat"]') !== null));
			assert.ok(!w.page.log.calls.some((call) => call.method === "submit"));
			assert.deepEqual(w.page.errors, []);
		} finally {
			await w.close();
		}
	});
});

it("checks only the members of each group and drops extra holds after the group shrinks", async () => {
	const team = ids.group("team");
	const sizes = new Map([
		[team, 5],
		[ids.group("empty"), 0],
		[ids.group("small"), 2],
	]);
	let shrink = () => {};
	const checked: string[] = [];
	const w = await transcriptWorld(
		{
			sessions: [{ session, name: "Deploy" }],
			query: `?session=${session}`,
			storage,
			serve: [
				{
					serve: (host) =>
						host.serve(
							ChatMember,
							({ group, index }, _principal, _admitted, self) => {
								checked.push(`${group}:${index}`);
								const size = self.writable(sizes.get(group)!);
								if (group === team && index === 0) shrink = () => size.set(1);
								return { result: self.derive([size], ([size]) => ({ sends: false, size })) };
							},
							{ admit: () => constant(allow({ member: null, size: 1 })) },
						),
				},
			],
		},
		context,
	);
	try {
		w.page.behavior.setPeople(
			thing,
			[...sizes.keys()].map((group) => {
				const party = { kind: "group", group } as const;
				return { ...ben, name: group, party, partyKey: partyKey(party) };
			}),
		);
		w.show();
		await waitFor(() =>
			assert.equal(document.querySelector("[data-message]")?.getAttribute("aria-placeholder"), "Message Pi…"),
		);
		assert.deepEqual(checked.sort(), [
			"empty:0",
			"small:0",
			"small:1",
			"team:0",
			"team:1",
			"team:2",
			"team:3",
			"team:4",
		]);
		const probe = heldProbe(w.page.host);
		const holds = new Set(
			w.page.frames
				.holds()
				.filter((frame) => frame.contract === ChatMember.name)
				.map((frame) => frame.id),
		);
		assert.equal(holds.size, 8);
		shrink();
		await waitFor(() => {
			probe.drain();
			const released = w.page.frames.sent().filter((frame) => frame.kind === "release" && holds.has(frame.id));
			assert.equal(released.length, 4);
		});
		assert.deepEqual(w.page.errors, []);
	} finally {
		await w.close(context);
	}
});
