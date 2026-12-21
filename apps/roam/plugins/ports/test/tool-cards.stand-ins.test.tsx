// The forward tools' cards (`tool-cards.tsx`) on page stand-ins (`test/coding-stand-ins.tsx`, the ports plugin's real
// page facet) at a desktop's width, in Deploy fix's transcript with a script written into its conversation as Durable
// writes a settled one (`test/conversation-stand-in.ts`), the session's machine and its forwards the case's
// (`Machines`, `ForwardsOn`): the script's open is a row of its own after the script, its forward looked up as the
// reader (the session's agents' forward of that port): its name and Open (its address); once the forward is closed the
// card shows it as closed, its name and port with no links. In a browser (`tool-cards.test.ts`): the phone's run
// through the test carrier (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	ordered,
	type Static,
	sessionOf,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, MachineRow, Machines, MachineV1 } from "@earendil-works/pi-roam/v1/environments";
import { DESKTOP, ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, type StandIn, standInRows } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor, within } from "@testing-library/dom";
import { codingStandIns, DEPLOY_FIX, P3, PI, sessionModels } from "../../../test/coding-stand-ins.tsx";
import { type ConversationStandIn, conversationStandIn } from "../../../test/conversation-stand-in.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { Forward, ForwardsOn, PortsKind } from "../contract.ts";
import { OPEN_TOOL } from "../tool-names.ts";

const ports = ids.thing("ports", PortsKind);
// A machine's id as the page reads it: any thing implementing the machine interface.
const box = ids.thing("box", MachineV1) as MachineId;

/** The session's build box. */
const BOX: Static<typeof MachineRow> = {
	machine: box,
	name: "Build box",
	sortName: "build box",
	access: "use",
	agentsWork: true,
	status: "ready",
};

/** The forward the session's agents opened on the box: port 5173, named Web, public. */
const WEB: Forward = {
	forward: "f1" as Forward["forward"],
	port: 5173,
	name: "Web",
	public: true,
	opened: { kind: "agent", session: DEPLOY_FIX, conversation: ids.conversation("1") },
	url: "https://fwd--box--f1.example",
	publicUrl: "https://public--f1.example",
};

let page: PageStandIns | undefined;
let conversations: ConversationStandIn | undefined;

afterEach(async () => {
	const previous = conversations;
	conversations = undefined;
	try {
		if (page !== undefined) assert.deepEqual(page.errors, []);
	} finally {
		try {
			await page?.close(context);
		} finally {
			page = undefined;
			await previous?.close(context);
		}
	}
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

describe("the forward tools' cards on stand-ins (desktop)", () => {
	it("a script's open shows the forward with Open, then as closed", async () => {
		const forwards = standInRows("forwards", ordered(Forward, { key: ["forward"], order: ["port"] }), [WEB]);
		const machines = standInRows(
			"machines",
			ordered(MachineRow, { key: ["machine"], order: ["sortName", "machine"] }),
			[BOX],
		);
		const carrier: StandIn = {
			serve: (host) => {
				forwards.serve(host);
				machines.serve(host);
				host.serve(
					Machines,
					(_params, _principal, _admitted, self) => ({ machines: machines.list(self, "machines").value }),
					{ admit: () => constant(allow({})) },
				);
				host.serve(
					ForwardsOn,
					(_params, _principal, _admitted, self) => ({
						status: constant({ kind: "ready" } as const),
						forwards: forwards.list(self, "forwards").value,
					}),
					{ admit: () => constant(allow({ kind: ids.kind("test.box") })) },
				);
			},
		};
		conversations = await conversationStandIn(sessionOf(DEPLOY_FIX), context);
		page = await codingStandIns(
			{
				address: pathTo([PI, P3, DEPLOY_FIX], "?app=pi.coding.app"),
				viewport: DESKTOP,
				conversations: [conversations],
				thingsInPi: [{ thing: ports, kind: PortsKind.name, name: "Port forwards", ticks: ["read"] }],
				serve: [sessionModels(), carrier],
				builtIns: ["environments", "ports"],
			},
			context,
		);
		const calls = [{ id: 1, name: OPEN_TOOL, args: '{"port":5173,"name":"Web","public":true}', status: "ok" }];
		await conversations.writes.call(
			{
				tool: "codemode",
				what: "",
				args: JSON.stringify({ code: "await tools.pi__ports__forwards__open({ port: 5173 })" }),
				result: "ok",
				details: JSON.stringify({ calls }),
			},
			context,
		);
		await conversations.writes.answer({ text: "Forwarded." }, context);
		const line = await present(`[data-ports-card-forward="${WEB.forward}"]`);
		assert.match(line.textContent ?? "", /^Web/, "its name");
		assert.equal(
			line.querySelector("[data-ports-card-open]")?.getAttribute("data-ports-card-open"),
			WEB.url,
			"Open goes to its address",
		);
		const card = within(line);
		assert.ok(card.getByRole("button", { name: "Open in new tab" }).hasAttribute("data-ports-card-open"));
		const copy = card.getByRole("button", { name: "Copy link" });
		const copyPublic = card.getByRole("button", { name: "Copy public link" });
		assert.equal(copyPublic.textContent, "Copy public link", "visible without hover");
		// Stand-ins have no CSS. Elanor reads this duration when it schedules the checkmark's reset.
		for (const button of [copy, copyPublic]) button.style.setProperty("--semantic-duration-confirmation", "0ms");
		await page.user.click(copy);
		assert.equal(await navigator.clipboard.readText(), WEB.url);
		await page.user.click(copyPublic);
		assert.equal(await navigator.clipboard.readText(), WEB.publicUrl);
		forwards.set([{ ...WEB, public: false, publicUrl: null }]);
		await waitFor(() => assert.ok(card.queryByRole("button", { name: "Copy public link" }) === null));
		assert.ok(card.getByRole("button", { name: "Copy link" }) === copy, "ordinary copy still available");
		forwards.set([{ ...WEB, public: false, publicUrl: null, url: null }]);
		await waitFor(() => assert.equal(card.queryAllByRole("button").length, 0, "nothing to open or copy yet"));
		forwards.set([]);
		const closed = await present('[data-ports-card="5173"] [data-ports-card-closed]');
		assert.ok(document.querySelector(`[data-ports-card-forward="${WEB.forward}"]`) === null, "the forward gone");
		assert.equal(closed.textContent, "Web · Port 5173Closed", "closed, by its name and port");
		assert.ok(closed.querySelector("a, button") === null, "no links once closed");
	});
});
