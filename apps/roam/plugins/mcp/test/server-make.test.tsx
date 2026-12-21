// The MCP server's make form (`server-make.tsx`) on page stand-ins: the name it proposes to the make step's frame
// (`MakeState.name`) follows the address's host, none while the fields give no transport. The form in a browser on the
// real server: `web.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import type { MakeState } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { McpServerInput } from "../contract.ts";
import { McpServerMake } from "../server-make.tsx";

describe("the MCP server's make form", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("starts with a suggested address and reports only the visible transport", async () => {
		page = await pageStandIns({ builtIns: ["things"] }, context);
		const transport = { kind: "http", url: "https://mcp.acme.dev/mcp" } as const;
		const states: MakeState<McpServerInput>[] = [];
		page.render(
			<McpServerMake
				blocked={false}
				onState={(state) => states.push(state)}
				prefill={{ transport, source: "internal" }}
				workspace={ids.workspace("pi")}
			/>,
		);
		await waitFor(() =>
			assert.equal(document.querySelector<HTMLInputElement>("[data-mcp-url]")?.value, transport.url),
		);
		assert.deepEqual(states.at(-1), { kind: "ready", input: { transport }, name: "acme" });
	});

	it("proposes the address's host as the name once the fields give a transport", async () => {
		page = await pageStandIns({ builtIns: ["things"] }, context);
		const states: MakeState<McpServerInput>[] = [];
		page.render(
			<McpServerMake
				blocked={false}
				onState={(state) => {
					states.push(state);
				}}
				workspace={ids.workspace("pi")}
			/>,
		);
		const url = await waitFor(() => {
			const found = document.querySelector<HTMLInputElement>("[data-mcp-url]");
			assert.ok(found !== null, "the URL field");
			return found;
		});
		assert.equal(states.at(-1)?.kind, "missing");
		assert.equal(states.at(-1)?.name, undefined);
		await page.user.type(url, "https://mcp.acme.com/v1");
		await waitFor(() => assert.equal(states.at(-1)?.kind, "ready"));
		assert.equal(states.at(-1)?.name, "acme");
		assert.deepEqual(page.errors, []);
	});
});
