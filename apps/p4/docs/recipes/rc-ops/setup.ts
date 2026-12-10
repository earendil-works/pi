// Server code that sets a place up: a team (the team recipe's workspace kind) below Pi for a person, with a notebook,
// and a session in a workspace with a model chosen. Trusted: it checks no caller (the things layer checks the makes).
import {
	type Context,
	type PersonId,
	type Reference,
	type SessionId,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { ModelChoice } from "@earendil-works/p4/v1/harness";
import { type NotebookId, NotesKind } from "@earendil-works/p4/v1/notes";
import { makeThing, makeWorkspace, type Things } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { Team } from "../rc-team/contract.ts";

/** Makes "Home" below Pi for person `owner`, with the notebook "Groceries"; their ids. */
export async function setUpHome(
	things: Reference<typeof Things>,
	owner: PersonId,
	ctx: Context,
): Promise<{ readonly home: WorkspaceId; readonly notebook: NotebookId }> {
	const pi = await things.pi({}, ctx);
	const by = { kind: "person", person: owner } as const; // made for them: their maker's row makes them its Admin
	const { workspace: home } = await makeWorkspace(things, Team, { workspace: pi, name: "Home", input: {}, by }, ctx);
	const { thing: notebook } = await makeThing(
		things,
		NotesKind,
		{ workspace: home, name: "Groceries", input: {}, by },
		ctx,
	);
	return { home, notebook };
}

/** Makes session `name` in `workspace` for person `owner`, its agents on `model`; its id. */
export async function startSession(
	things: Reference<typeof Things>,
	{ workspace, name, owner, model }: { workspace: WorkspaceId; name: string; owner: PersonId; model: ModelChoice },
	ctx: Context,
): Promise<SessionId> {
	const by = { kind: "person", person: owner } as const;
	const { workspace: session } = await makeWorkspace(
		things,
		SessionWorkspace,
		{ workspace, name, input: { model }, by },
		ctx,
	);
	return sessionOf(session); // a session's workspace is the session
}
