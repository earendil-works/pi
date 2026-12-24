// What the MCP component tests' servers reach (`// roam-test: server plugins/mcp/test/mcp-service.ts`): one fake MCP
// server with its own sign-in for the process (`oauth-server.ts`), and the stand-in Radius as the Pi's gateway
// (`test/radius-service.ts`). What is sent to Slack's MCP server reaches the fake instead, so no case leaves the machine.
// As a case starts, the fake asks for a sign-in and lists its first tools; a case changes that through
// `mcp-case.node.ts`, whose session workers end with the case.

import type { ComponentServer } from "../../../test/component-server.ts";
import { server as radius } from "../../../test/radius-service.ts";
import { SERVICES } from "../services.ts";
import { FIRST_TOOLS } from "./fake-tools.ts";
import { type OAuthMcp, oauthMcp } from "./oauth-server.ts";

let up: { readonly started: Promise<OAuthMcp>; readonly fetch: typeof fetch; servers: number } | undefined;

/** What the case under way opened, closed at its end. */
const opened: (() => Promise<unknown>)[] = [];

/** The process's fake MCP server, while a server of it is up. */
export function fakeMcp(): Promise<OAuthMcp> {
	if (up === undefined) throw new Error("fakeMcp: no server of this file starts with mcp-service.ts");
	return up.started;
}

/** Runs `close` as the case ends. */
export function atCaseEnd(close: () => Promise<unknown>): void {
	opened.push(close);
}

async function reset(fake: OAuthMcp): Promise<void> {
	await Promise.all(opened.splice(0).map((close) => close()));
	fake.open(false);
	fake.fail(0);
	fake.list(FIRST_TOOLS);
	fake.takes(undefined);
}

/** Starts the fake, which from now on answers for every service of `services.ts` too: none is reached. */
function begin(): NonNullable<typeof up> {
	const { fetch } = globalThis;
	const started = oauthMcp();
	globalThis.fetch = async (input, init) => {
		const url = input instanceof Request ? input.url : String(input);
		return SERVICES.some(({ host }) => new URL(url).host === host)
			? fetch((await started).url, init)
			: fetch(input, init);
	};
	return { started, fetch, servers: 0 };
}

export async function server(): Promise<ComponentServer> {
	up ??= begin();
	const mine = up;
	mine.servers += 1;
	const gateway = await radius();
	const fake = await mine.started;
	return {
		...gateway,
		reset: () => reset(fake),
		close: async () => {
			await reset(fake);
			await gateway.close?.();
			mine.servers -= 1;
			if (mine.servers > 0) return;
			up = undefined;
			globalThis.fetch = mine.fetch;
			await fake.close();
		},
	};
}
