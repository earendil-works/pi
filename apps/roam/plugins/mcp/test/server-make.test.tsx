// The MCP server's make form (`server-make.tsx`) on page stand-ins: the name it proposes to the make step's frame
// (`MakeState.name`) follows the address's host, none while the fields give no transport. Sign-in app starts at
// Automatic, which hands over the address alone; Your own app asks for the client ID, shows the return address for the
// port typed, and hands over the client with its secret's handle once the secret is staged, never the secret. Another
// service picked takes nothing of the app named before; Slack brings its walkthrough. The form in a browser on the
// real server: `web.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn } from "@earendil-works/pi-roam/v1/testing/page";
import type { MakeState } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import type { McpServerInput } from "../contract.ts";
import { McpSecretStaging } from "../own.ts";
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

	/** The field `selector` names, once it shows. */
	const field = (selector: string) =>
		waitFor(() => {
			const found = document.querySelector<HTMLInputElement>(selector);
			assert.ok(found !== null, `${selector} shows`);
			return found;
		});

	/** Picks Sign-in app's `app`. */
	async function pickApp(app: "automatic" | "own") {
		await page!.user.click(await field('[data-mcp-app] [role="combobox"]'));
		await page!.user.click(await field(`[data-open] [data-pick-option="${app}"]`));
	}

	/** The staging object as the server serves it, answering as the case's `answers`. */
	const STAGING: StandIn = {
		serve: (host, calls) =>
			host.serve(
				McpSecretStaging,
				(params) => ({
					// The case answers a handle.
					stage: async (args, ctx) =>
						(await calls.answer(
							{ contract: McpSecretStaging.name, params, method: "stage", args },
							ctx,
						)) as string,
				}),
				{ admit: () => constant(allow({})) },
			),
	};

	/** The form on a page whose stagings `stage` answers; what it told the frame. */
	async function form(stage: (secret: string) => unknown = () => assert.fail("nothing to stage")) {
		page = await pageStandIns(
			{
				builtIns: ["things"],
				serve: [STAGING],
				answers: ({ method, args }) =>
					method === "stage" ? stage((args as { readonly secret: string }).secret) : undefined,
			},
			context,
		);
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
		await page.user.type(await field("[data-mcp-url]"), "https://mcp.acme.dev/mcp");
		return states;
	}

	const url = "https://mcp.acme.dev/mcp";

	it("starts at Automatic: no field of an own app, the address alone handed over", async () => {
		const states = await form();
		assert.match((await field("[data-mcp-app]")).textContent ?? "", /Automatic/);
		for (const absent of ["client-id", "client-secret", "port", "return-address"])
			assert.ok(document.querySelector(`[data-mcp-${absent}]`) === null, absent);
		assert.deepEqual(states.at(-1), { kind: "ready", input: { transport: { kind: "http", url } }, name: "acme" });
		assert.deepEqual(page!.errors, []);
	});

	it("asks for the own app's client ID, and shows the return address for the port typed", async () => {
		const states = await form();
		await pickApp("own");
		const id = await field("input[data-mcp-client-id]");
		assert.deepEqual(states.at(-1), { kind: "missing", line: "Enter the client ID of your app." });
		assert.equal((await field("input[data-mcp-client-secret]")).type, "password");
		assert.ok((await field('[data-mcp-return-address="http://127.0.0.1/callback"]')) !== null);
		await page!.user.type(id, "app-1");
		await waitFor(() => assert.equal(states.at(-1)?.kind, "ready"));
		await page!.user.type(await field("input[data-mcp-port]"), "3118");
		const note = await field('[data-mcp-return-address="http://127.0.0.1:3118/callback"]');
		assert.match(note.textContent ?? "", /Add this return address to your app: http:\/\/127\.0\.0\.1:3118\/callback/);
		const oauth = { clientId: "app-1", callbackPort: 3118 };
		assert.deepEqual(states.at(-1), {
			kind: "ready",
			input: { transport: { kind: "http", url, oauth } },
			name: "acme",
		});
		await pickApp("automatic");
		await waitFor(() => assert.ok(document.querySelector("[data-mcp-client-id]") === null));
		assert.deepEqual(states.at(-1), { kind: "ready", input: { transport: { kind: "http", url } }, name: "acme" });
		assert.deepEqual(page!.errors, []);
	});

	it("waits for the secret to be staged, then hands over its handle, never the secret", async () => {
		const answer = Promise.withResolvers<string>();
		const states = await form((secret) => (secret === "s3cret" ? answer.promise : `earlier ${secret.length}`));
		await pickApp("own");
		await page!.user.type(await field("input[data-mcp-client-id]"), "app-1");
		await page!.user.type(await field("input[data-mcp-client-secret]"), "s3cret");
		await waitFor(() => assert.equal(states.at(-1)?.kind, "waiting"));
		answer.resolve("h1");
		await waitFor(() => assert.equal(states.at(-1)?.kind, "ready"));
		assert.deepEqual(states.at(-1), {
			kind: "ready",
			input: { transport: { kind: "http", url, oauth: { clientId: "app-1" } }, clientSecretHandle: "h1" },
			name: "acme",
		});
		assert.doesNotMatch(JSON.stringify(states), /s3cret/);
		assert.deepEqual(page!.errors, []);
	});

	it("stages a secret again once cleared and typed again: an earlier handle never comes back", async () => {
		let handles = 0;
		const states = await form(() => `h${++handles}`);
		await pickApp("own");
		await page!.user.type(await field("input[data-mcp-client-id]"), "app-1");
		const secret = await field("input[data-mcp-client-secret]");
		const paste = async () => {
			await page!.user.click(secret);
			await page!.user.paste("s3cret");
		};
		const handle = () => {
			const state = states.at(-1);
			return state?.kind === "ready" ? state.input.clientSecretHandle : undefined;
		};
		await paste();
		await waitFor(() => assert.equal(handle(), "h1"));
		await page!.user.clear(secret);
		await waitFor(() => assert.equal(states.at(-1)?.kind === "ready" && handle() === undefined, true));
		const before = states.length;
		await paste();
		await waitFor(() => assert.equal(handle(), "h2"));
		assert.ok(
			states.slice(before).every((state) => state.kind !== "ready" || state.input.clientSecretHandle === "h2"),
			"never ready with the first one",
		);
		assert.deepEqual(page!.errors, []);
	});

	it("stages the secret again when a make ended with the form open: the handle it sent is spent", async () => {
		let handles = 0;
		const states: MakeState<McpServerInput>[] = [];
		page = await pageStandIns(
			{
				builtIns: ["things"],
				serve: [STAGING],
				answers: ({ method }) => (method === "stage" ? `h${++handles}` : undefined),
			},
			context,
		);
		const push = (state: MakeState<McpServerInput>) => {
			states.push(state);
		};
		const transport = { kind: "http", url, oauth: { clientId: "app-1" } } as const;
		/** The frame around the form: its button is a make going out, then ended. */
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
						prefill={{ transport }}
						workspace={ids.workspace("pi")}
					/>
				</>
			);
		}
		page.render(<Frame />);
		await page.user.click(await field("input[data-mcp-client-secret]"));
		await page.user.paste("s3cret");
		const ready = (clientSecretHandle: string) =>
			waitFor(() =>
				assert.deepEqual(states.at(-1), { kind: "ready", input: { transport, clientSecretHandle }, name: "acme" }),
			);
		await ready(`h${handles || 1}`);
		const sent = handles;
		const make = await field("[data-frame-make]");
		await page.user.click(make);
		await waitFor(() => assert.equal(states.at(-1)?.kind, "waiting"));
		assert.equal(handles, sent, "nothing staged while the make is out: it may still take the one it sent");
		await page.user.click(make);
		await ready(`h${sent + 1}`);
		assert.deepEqual(page.errors, []);
	});

	it("says why a secret wasn't taken", async () => {
		const states = await form(() => Promise.reject(new Error("refused")));
		await pickApp("own");
		await page!.user.type(await field("input[data-mcp-client-id]"), "app-1");
		await page!.user.type(await field("input[data-mcp-client-secret]"), "a b");
		await waitFor(() =>
			assert.partialDeepStrictEqual(states.at(-1), {
				kind: "missing",
				line: "The client secret can't contain spaces.",
			}),
		);
		await page!.user.clear(await field("input[data-mcp-client-secret]"));
		await page!.user.type(await field("input[data-mcp-client-secret]"), "x");
		await waitFor(() => assert.equal(states.at(-1)?.kind, "missing"));
		assert.notEqual(states.at(-1)?.kind === "missing" && (states.at(-1) as { line: string }).line, "");
	});

	/** The walkthrough, all of it. */
	const setup = () => field('[data-mcp-setup="make"]');

	/** Picks how the server is reached. */
	async function pickKind(kind: "http" | "slack" | "stdio") {
		await page!.user.click(await field('[data-mcp-kind] [role="combobox"]'));
		await page!.user.click(await field(`[data-open] [data-pick-option="${kind}"]`));
	}

	it("walks through Slack's app, picked by name: create it, then make the server with its client ID", async () => {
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
		assert.ok(document.querySelector("[data-mcp-setup]") === null, "nothing before a service is named");
		await pickKind("slack");
		assert.equal((await field("input[data-mcp-url]")).value, "https://mcp.slack.com/mcp");
		const app = await setup();
		const link = await field("a[data-mcp-setup-create]");
		assert.match(link.getAttribute("href") ?? "", /^https:\/\/api\.slack\.com\/apps\?new_app=1&manifest_json=/);
		assert.deepEqual([link.getAttribute("target"), link.getAttribute("rel")], ["_blank", "noreferrer noopener"]);
		await field("[data-mcp-setup-copy]");
		assert.equal(app.querySelectorAll("li").length, 3);
		assert.match(app.textContent ?? "", /The secret isn't needed\./);
		assert.match(app.textContent ?? "", /reads Slack as you, private channels and direct messages included/);
		assert.match((await field("[data-mcp-app]")).textContent ?? "", /Your own app/);
		assert.ok(document.querySelector('[data-mcp-app] [role="combobox"]') === null, "Automatic can't be picked");
		assert.ok(document.querySelector("[data-mcp-return-address]") === null, "the link registers it");
		assert.deepEqual(states.at(-1), { kind: "missing", line: "Enter the client ID of your app.", name: "Slack" });
		const id = await field("[data-mcp-setup] input[data-mcp-client-id]");
		assert.equal(document.querySelectorAll("input[data-mcp-client-id]").length, 1, "one field for it, in its step");
		const said = app.textContent;
		assert.match(said ?? "", /Press Make, then go to the server's Settings\. Sign in,/, "Make before the sign-in");
		await page.user.type(id, "1.2");
		assert.ok(document.activeElement === id, "the field stays");
		assert.equal((await setup()).textContent, said, "nothing of it moves");
		assert.deepEqual(states.at(-1), {
			kind: "ready",
			input: { transport: { kind: "http", url: "https://mcp.slack.com/mcp", oauth: { clientId: "1.2" } } },
			name: "Slack",
		});
		assert.deepEqual(page.errors, []);
	});

	it("knows Slack by an address typed, and takes its walkthrough away with it", async () => {
		await form();
		const address = await field("input[data-mcp-url]");
		await page!.user.clear(address);
		await page!.user.type(address, "https://mcp.slack.com/mcp");
		await setup();
		assert.match((await field("[data-mcp-kind]")).textContent ?? "", /Slack/);
		await pickKind("http");
		await waitFor(() => assert.ok(document.querySelector("[data-mcp-setup]") === null));
		assert.equal(address.value, "", "Slack's address went with the choice");
		assert.match((await field("[data-mcp-app]")).textContent ?? "", /Automatic/);
		assert.deepEqual(page!.errors, []);
	});

	it("another service takes nothing of the one before: its client ID, port and secret; a program in between keeps them", async () => {
		const transport = (state: MakeState<McpServerInput> | undefined) =>
			state?.kind === "ready" ? state.input : undefined;
		const states = await form(() => "h1");
		await pickApp("own");
		await page!.user.type(await field("input[data-mcp-client-id]"), "app-1");
		await page!.user.type(await field("input[data-mcp-port]"), "3118");
		await page!.user.type(await field("input[data-mcp-client-secret]"), "x");
		await waitFor(() => assert.equal(transport(states.at(-1))?.clientSecretHandle, "h1"));
		await pickKind("stdio");
		await pickKind("http");
		assert.equal((await field("input[data-mcp-client-id]")).value, "app-1");
		await pickKind("slack");
		for (const name of ["client-id", "port", "client-secret"])
			assert.equal((await field(`input[data-mcp-${name}]`)).value, "", name);
		await page!.user.type(await field("input[data-mcp-client-id]"), "1.2");
		await waitFor(() =>
			assert.deepEqual(transport(states.at(-1)), {
				transport: { kind: "http", url: "https://mcp.slack.com/mcp", oauth: { clientId: "1.2" } },
			}),
		);
		await pickKind("http");
		assert.match((await field("[data-mcp-app]")).textContent ?? "", /Automatic/);
		assert.deepEqual(page!.errors, []);
	});

	it("says at once that Slack's address needs https://", async () => {
		const states = await form();
		const address = await field("input[data-mcp-url]");
		await page!.user.clear(address);
		await page!.user.type(address, "http://mcp.slack.com/mcp");
		assert.deepEqual(states.at(-1), {
			kind: "missing",
			line: "This service only answers at an https:// address.",
			name: "Slack",
		});
	});
});
