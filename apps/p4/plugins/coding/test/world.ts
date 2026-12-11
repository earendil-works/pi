// The coding app's page tests' world: a test server with the built-in plugins (the coding plugin among them) and the
// test model provider, a page signed in as the machine's owner (Anna), a guest of Deploy fix (Kim) or a member of p3
// (Leo), and Pi (opening with the coding app, as the coding plugin's starter pass sets it) > p3 (folder /home/anna/p3)
// with the session Deploy fix, plus a session right in Pi; the ids and the paths the cases open.

import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type KindName,
	type Reference,
	type SessionId,
	type Source,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	ids,
	type OpenedPage,
	openPage,
	TEST_MODEL_PROVIDER,
	TEST_PLACES,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../../src/things/contract.server.ts";
import { NO_PARENT } from "../../../src/things/tables.ts";
import { pathTo } from "../../things/test/test-app-page.ts";
import { Project } from "../contract.ts";
import { starterOpensWith } from "./starter-coding.ts";

/** Not made yet: the world's ids before its rows are made (a session's id passes as a workspace's too). */
const NOT_MADE = ids.session("");

/** Who writes the world's rows. */
export const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** The world's ids, its page, and how to reach its screens. */
export type CodingWorld = {
	readonly page: OpenedPage;
	readonly pi: WorkspaceId;
	readonly p3: WorkspaceId;
	readonly deployFix: SessionId;
	readonly loose: SessionId;
	/** Runs `write` with the things store, as the server. */
	store<T>(write: (store: Reference<typeof ThingsStore>, ctx: Context) => Promise<T>): Promise<T>;
	/** The address of `path` (Pi down to its workspace) in the coding app. */
	at(path: readonly WorkspaceId[]): string;
	close(): Promise<void>;
};

/**
 * Opens the world at `viewport` in `colorScheme`, signed in as the machine's owner, as Kim, a guest of Deploy fix only,
 * or as Leo, a member of p3 (each by an invite), with the test plugins `plugins` (paths from `apps/p4`) besides and the
 * built-in plugins `leaveOut` left out.
 */
export async function codingWorld(
	viewport: Viewport,
	colorScheme: "light" | "dark" = "light",
	role: "owner" | "guest" | "member" = "owner",
	plugins: readonly string[] = [],
	leaveOut: readonly string[] = [],
): Promise<CodingWorld> {
	const made: { pi: WorkspaceId; p3: WorkspaceId; deployFix: SessionId; loose: SessionId } = {
		pi: NOT_MADE,
		p3: NOT_MADE,
		deployFix: NOT_MADE,
		loose: NOT_MADE,
	};
	const page = await openPage(
		{
			plugins: [TEST_MODEL_PROVIDER, TEST_PLACES, ...plugins],
			leaveOut,
			viewport,
			colorScheme,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await rctx.get(ThingsStore, {});
					made.pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, ctx)).items[0]!.workspace;
					const make = (kind: KindName, workspace: WorkspaceId, name: string, input: object) =>
						store.makeWorkspace({ kind, workspace, name, input, by: BY }, ctx);
					await starterOpensWith(store, made.pi, ctx);
					made.p3 = await make(Project.name, made.pi, "p3", { folder: "/home/anna/p3" });
					made.deployFix = sessionOf(await make(SessionWorkspace.name, made.p3, "Deploy fix", {}));
					made.loose = sessionOf(await make(SessionWorkspace.name, made.pi, "Loose ends", {}));
					const owner = (await store.machineOwner({}, ctx)).person;
					if (role === "owner") return { kind: "person", person: owner, name: "Anna" } as const;
					const invited =
						role === "guest" ? { workspace: made.deployFix, name: "Kim" } : { workspace: made.p3, name: "Leo" };
					const { link } = await store.createInvite(
						{
							workspace: invited.workspace,
							role: role === "guest" ? "viewer" : "editor",
							by: { kind: "person", person: owner },
						},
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
		...made,
		store: (write) => page.server.host.root(async (ctx) => write(await ctx.get(ThingsStore, {}), ctx), context),
		at: (path) => pathTo(path, "?app=pi.coding.app"),
		close: () => page.close(context),
	};
}
