// "Forward a port" (`open-sheet.tsx`) in a page: the access choice applies on submit, and Enter in a field uses Forward's
// validation and duplicate-submit guard. The sheet in the whole page: `web.test.ts`.
// roam-test: plugins test/plugins/ports-carrier

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { Box } from "../../../test/plugins/ports-carrier/contract.ts";
import { present, worldPage } from "../../../test/world-page.tsx";
import { ForwardsOn } from "../contract.ts";
import { OpenSheet } from "../open-sheet.tsx";

/** The sheet over a machine's forwards in Pi, as its Settings part opens it for an owner. */
function Sheet({ pi, machine }: { readonly pi: WorkspaceId; readonly machine: MachineId }) {
	const hold = useHeld(ForwardsOn, { workspace: pi, machine }, NO_READ);
	return hold.kind === "ready" ? (
		<OpenSheet machine={machine} name="Build box" manage={hold.held.plain} onClose={() => {}} />
	) : null;
}

const NO_READ = [] as const;

/** The port field, once the sheet shows. */
const portField = () => present("[data-ports-port]");

describe("Forward a port", () => {
	/** The sheet on the owner's page for a box; the opens it asked for, their arguments, as they are made. */
	async function opened() {
		const { page: on, machine } = await worldPage({ as: "owner", builtIns: ["things"] }, async ({ pi, thing }) => ({
			machine: (await thing(Box, "Build box", pi)) as MachineId,
		}));
		on.render(<Sheet machine={machine} pi={on.pi} />);
		const opens = () => on.calls.log.filter((call) => call.method === "open").map(({ args }) => args[0]);
		return { on, opens };
	}

	it("sends one forward for two Enters while the first is under way", async () => {
		const { on, opens } = await opened();
		const first = on.calls.hold(ForwardsOn, "open");
		await on.user.type(await portField(), "5173");
		await on.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(opens().length, 1));
		await waitFor(() =>
			assert.equal(document.querySelector("[data-ports-submit]")?.getAttribute("aria-busy"), "true", "Forward held"),
		);
		await on.user.keyboard("{Enter}");
		await on.user.type(document.querySelector<HTMLInputElement>("[data-ports-name]")!, "web");
		await on.user.keyboard("{Enter}");
		assert.equal(opens().length, 1, "no second forward while the first is under way");
		first.release();
	});

	it("sends nothing for a port that is none", async () => {
		const { on, opens } = await opened();
		await on.user.type(await portField(), "99999");
		await on.user.keyboard("{Enter}");
		await waitFor(() =>
			assert.ok(document.querySelector("[data-ports-open-sheet]")?.textContent?.includes("A port is a number")),
		);
		assert.equal(opens().length, 0);
	});

	it("rejects a name that would be truncated and sends the corrected draft with Enter", async () => {
		const { on, opens } = await opened();
		await on.user.type(await portField(), "5173");
		const name = document.querySelector<HTMLInputElement>("[data-ports-name]")!;
		await on.user.type(name, `${"a".repeat(41)}`);
		await on.user.keyboard("{Enter}");
		await on.screen.findByText("Use at most 40 characters.");
		assert.equal(opens().length, 0);
		await on.user.clear(name);
		await on.user.type(name, "Preview");
		await on.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(opens().length, 1));
		assert.deepEqual(opens()[0], {
			port: 5173,
			name: "Preview",
			public: false,
		});
	});

	it("applies the access checkbox when the form is submitted", async () => {
		const { on, opens } = await opened();
		const access = await on.screen.findByRole("checkbox", { name: "Anyone with the link" });
		assert.equal(access.getAttribute("aria-checked"), "false");
		await on.user.type(await portField(), "5173");
		await on.user.click(access);
		assert.equal(opens().length, 0);
		await on.user.click(await on.screen.findByRole("button", { name: "Forward" }));
		await waitFor(() => assert.deepEqual(opens(), [{ port: 5173, public: true }]));
	});
});
