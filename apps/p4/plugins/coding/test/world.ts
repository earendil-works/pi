// The coding app's page tests' world: a test server with the built-in plugins (the coding plugin among them) and the
// test model provider, a page signed in as the machine's owner (Anna), a guest of Deploy fix (Kim) or a member of p3
// (Leo), and Pi > Coding (the one a fresh Pi comes with) > p3 (folder /home/anna/p3) with the session Deploy fix, plus
// a session right in Coding; the ids and the paths the cases open.

import { type Context, BACKGROUND_CONTEXT as context, type Reference, type Source } from "@earendil-works/p4/v1";
import { type OpenedPage, openPage, TEST_MODEL_PROVIDER, type Viewport } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../things/contract.server.ts";
import { pathTo } from "../../things/test/test-app-page.ts";
import { Project } from "../contract.ts";
import { starterCoding } from "./starter-coding.ts";

/** Who writes the world's rows. */
export const BY: Source = { kind: "plugin", plugin: "test" };

/** The world's ids, its page, and how to reach its screens. */
export type CodingWorld = {
	readonly page: OpenedPage;
	readonly pi: string;
	readonly coding: string;
	readonly p3: string;
	readonly deployFix: string;
	readonly loose: string;
	/** Runs `write` with the things store, as the server. */
	store<T>(write: (store: Reference<typeof ThingsStore>, ctx: Context) => Promise<T>): Promise<T>;
	/** The address of `ids` in the coding app. */
	at(ids: readonly string[]): string;
	close(): Promise<void>;
};

/**
 * Opens the world at `viewport` in `colorScheme`, signed in as the machine's owner, as Kim, a guest of Deploy fix only,
 * or as Leo, a member of p3 (each by an invite), with the test plugins `plugins` (paths from `apps/p4`) besides.
 */
export async function codingWorld(
	viewport: Viewport,
	colorScheme: "light" | "dark" = "light",
	role: "owner" | "guest" | "member" = "owner",
	plugins: readonly string[] = [],
): Promise<CodingWorld> {
	const ids = { pi: "", coding: "", p3: "", deployFix: "", loose: "" };
	const page = await openPage(
		{
			plugins: [TEST_MODEL_PROVIDER, ...plugins],
			viewport,
			colorScheme,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await rctx.get(ThingsStore, {});
					ids.pi = (await store.workspaces.children.page({ parent: "" }, 1, ctx)).items[0]!.workspace;
					const make = (kind: string, workspace: string, name: string, input: object) =>
						store.makeWorkspace({ kind, workspace, name, input, by: BY }, ctx);
					ids.coding = await starterCoding(store, ids.pi, ctx);
					ids.p3 = await make(Project.name, ids.coding, "p3", { folder: "/home/anna/p3" });
					ids.deployFix = await make("sessions.session", ids.p3, "Deploy fix", {});
					ids.loose = await make("sessions.session", ids.coding, "Loose ends", {});
					const owner = (await store.machineOwner({}, ctx)).person;
					if (role === "owner") return { kind: "person", person: owner, name: "Anna" } as const;
					const invited =
						role === "guest" ? { workspace: ids.deployFix, name: "Kim" } : { workspace: ids.p3, name: "Leo" };
					const link = await store.createInvite(
						{ workspace: invited.workspace, role, by: { kind: "person", person: owner } },
						ctx,
					);
					const redeemed = await store.redeemInvite({ link, name: invited.name }, ctx);
					if (redeemed.kind !== "made") throw new Error(`an invite redeemed as ${redeemed.kind}`);
					return { kind: "person", person: redeemed.person, name: invited.name } as const;
				}, ctx),
		},
		context,
	);
	return {
		page,
		...ids,
		store: (write) => page.server.host.root(async (ctx) => write(await ctx.get(ThingsStore, {}), ctx), context),
		at: (path) => pathTo(path, "?app=coding.app"),
		close: () => page.close(context),
	};
}
