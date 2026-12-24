// The MCP server's make form (`server-make.tsx`) in a page: the name it proposes to the make step's frame
// (`MakeState.name`) follows the address's host, none while the fields give no transport. The secret of the person's
// own app goes over as the handle the server gives as it is typed: for one make, never handed over again. Slack brings
// its walkthrough and takes nothing of the app named before. The form in a browser on the real server: `web.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { MakeState } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { absent, gone, present } from "../../../test/world-page.tsx";
import { type McpServerId, type McpServerInput, McpServerKind } from "../contract.ts";
import { McpSecretStaging } from "../own.ts";
import { McpServerMake } from "../server-make.tsx";
import { kept } from "./mcp-case.node.ts";

describe("the MCP server's make form", () => {
	let page: ComponentPage | undefined;

	it("starts with a suggested address and reports only the visible transport", async () => {
		page = await componentPage({ builtIns: ["things"] });
		const transport = { kind: "http", url: "https://mcp.acme.dev/mcp" } as const;
		const states: MakeState<McpServerInput>[] = [];
		page.render(
			<McpServerMake
				blocked={false}
				onState={(state) => {
					states.push(state);
				}}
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
		page = await componentPage({ builtIns: ["things"] });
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

	/**
	 * The form in Team for an Editor, on the real server, and what it told the frame; the frame's own button is a make
	 * going out, then ended with the form still open.
	 */
	async function form(prefill?: Partial<McpServerInput>) {
		const page = await componentPage({ builtIns: ["things", "mcp"] });
		const states: MakeState<McpServerInput>[] = [];
		const push = (state: MakeState<McpServerInput>) => {
			states.push(state);
		};
		function Frame() {
			const [blocked, setBlocked] = useState(false);
			return (
				<>
					<button data-frame-make="" onClick={() => setBlocked((now) => !now)} type="button">
						Make
					</button>
					<McpServerMake
						blocked={blocked}
						onState={push}
						{...(prefill === undefined ? {} : { prefill })}
						workspace={page.team}
					/>
				</>
			);
		}
		page.render(<Frame />);
		await present("[data-mcp-url]");
		await page.loaded();
		/** The input it hands over now, once it is `kind`. */
		const input = async () => {
			await waitFor(() => assert.equal(states.at(-1)?.kind, "ready"));
			const state = states.at(-1)!;
			return state.kind === "ready" ? state.input : assert.fail("ready");
		};
		const pick = async (row: "kind" | "app", option: string) => {
			await page.user.click(await present(`[data-mcp-${row}] [role="combobox"]`));
			await page.user.click(await present(`[data-open] [data-pick-option="${option}"]`));
			await gone("[data-open]");
		};
		return { page, states, input, pick };
	}

	/** The field `name`. */
	const field = async (name: string) => (await present(`input[data-mcp-${name}]`)) as HTMLInputElement;

	const url = "https://mcp.acme.dev/mcp";
	const own = { transport: { kind: "http", url, oauth: { clientId: "app-1" } } } as const;

	it("waits for the secret to be staged, then hands over a handle a make takes it by, never the secret", async () => {
		const { page, states, input } = await form(own);
		await page.user.type(await field("client-secret"), "s3cre");
		await input();
		const staging = page.calls.hold(McpSecretStaging, "stage");
		await page.user.keyboard("t");
		await staging.made;
		assert.equal(states.at(-1)?.kind, "waiting");
		staging.release();
		const ready = await input();
		assert.doesNotMatch(JSON.stringify(states), /s3cre/);
		const by = { kind: "person", person: page.person } as const;
		const made = await page.things.make({
			kind: McpServerKind.name,
			workspace: page.team,
			name: "Acme",
			input: ready,
			by,
		});
		assert.deepEqual(await kept(made as McpServerId), { ...own, secret: "s3cret" });
	});

	it("never hands a handle over again: not once the secret changed, nor once a make went out with it", async () => {
		const { page, states, input } = await form(own);
		const secret = await field("client-secret");
		const handleNow = async () => (await input()).clientSecretHandle;
		/** The handles handed over since `from`. */
		const since = (from: number) =>
			new Set(
				states.slice(from).flatMap((state) => (state.kind === "ready" ? [state.input.clientSecretHandle] : [])),
			);
		const stagings = () => page.calls.log.filter(({ method }) => method === "stage").length;
		await page.user.type(secret, "x");
		await waitFor(async () => assert.notEqual(await handleNow(), undefined));
		const first = await handleNow();
		await page.user.clear(secret);
		await waitFor(async () => assert.equal(await handleNow(), undefined));
		await page.loaded();
		const cleared = states.length;
		await page.user.type(secret, "x");
		await waitFor(async () => assert.notEqual(await handleNow(), undefined));
		const second = await handleNow();
		assert.notEqual(second, first);
		assert.deepEqual(since(cleared), new Set([second]));

		const sent = stagings();
		await page.user.click(await present("[data-frame-make]"));
		await waitFor(() => assert.equal(states.at(-1)?.kind, "waiting"));
		await page.loaded();
		assert.equal(stagings(), sent, "nothing staged while the make is out: it may still take the one it sent");
		const ended = states.length;
		await page.user.click(await present("[data-frame-make]"));
		const third = await handleNow();
		assert.ok(third !== undefined && third !== first && third !== second);
		assert.deepEqual(since(ended), new Set([third]));
	});

	it("says why a secret wasn't taken", async () => {
		const { page, states } = await form(own);
		const secret = await field("client-secret");
		await page.user.type(secret, "a b");
		await waitFor(() =>
			assert.deepEqual(states.at(-1), {
				kind: "missing",
				line: "The client secret can't contain spaces.",
				name: "acme",
			}),
		);
		await page.user.clear(secret);
		page.calls.refuse(McpSecretStaging, "stage", new Error("refused"));
		await page.user.type(secret, "x");
		await waitFor(() => assert.equal(states.at(-1)?.kind, "missing"));
		const state = states.at(-1);
		assert.ok(state?.kind === "missing" && state.line !== "", "with words");
	});

	it("walks through Slack's app, picked by name, taking nothing of the app named before, nor leaving it any", async () => {
		const { page, states, input, pick } = await form(own);
		await page.user.type(await field("port"), "3118");
		await page.user.type(await field("client-secret"), "x");
		assert.ok(absent("[data-mcp-setup]"), "nothing before a service is named");
		await pick("kind", "stdio");
		await pick("kind", "http");
		assert.equal((await field("client-id")).value, "app-1", "a program in between keeps the app");
		await pick("kind", "slack");
		assert.equal((await field("url")).value, "https://mcp.slack.com/mcp");
		for (const name of ["client-id", "port", "client-secret"]) assert.equal((await field(name)).value, "", name);
		assert.deepEqual(states.at(-1), { kind: "missing", line: "Enter the client ID of your app.", name: "Slack" });
		const setup = await present('[data-mcp-setup="make"]');
		const link = await present("a[data-mcp-setup-create]");
		assert.match(link.getAttribute("href") ?? "", /^https:\/\/api\.slack\.com\/apps\?new_app=1&manifest_json=/);
		assert.deepEqual([link.getAttribute("target"), link.getAttribute("rel")], ["_blank", "noreferrer noopener"]);
		await present("[data-mcp-setup-copy]");
		assert.equal(setup.querySelectorAll("li").length, 3);
		const said = setup.textContent;
		assert.match(said ?? "", /The secret isn't needed\..*Press Make, then go to the server's Settings\. Sign in,/s);
		assert.match((await present("[data-mcp-app]")).textContent ?? "", /Your own app/);
		assert.ok(absent('[data-mcp-app] [role="combobox"]'), "Automatic can't be picked");
		assert.ok(absent("[data-mcp-return-address]"), "the link registers it");
		assert.equal(document.querySelectorAll("input[data-mcp-client-id]").length, 1, "one field for it, in its step");
		const id = await field("client-id");
		await page.user.type(id, "1.2");
		assert.ok(document.activeElement === id, "the field stays");
		assert.equal(setup.textContent, said, "nothing of it moves");
		assert.deepEqual(await input(), {
			transport: { kind: "http", url: "https://mcp.slack.com/mcp", oauth: { clientId: "1.2" } },
		});
		await pick("kind", "http");
		assert.ok(absent("[data-mcp-setup]"));
		assert.equal((await field("url")).value, "", "Slack's address went with the choice");
		assert.match((await present("[data-mcp-app]")).textContent ?? "", /Automatic/);
	});
});
