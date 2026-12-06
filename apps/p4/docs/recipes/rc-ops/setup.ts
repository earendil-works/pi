// Server code that sets a place up: a plain workspace below Pi for a person, with a notebook, and a session in a
// workspace with a model chosen. Trusted: it checks no caller (the things layer checks the makes).
import {
	type Context,
	type ModelChoice,
	type NotebookId,
	NotesKind,
	type PersonId,
	Plain,
	type Reference,
	type SessionId,
	SessionWorkspace,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { makeThing, makeWorkspace, type Things } from "@earendil-works/p4/v1/server";

/** Makes "Home" below Pi for person `owner`, with the notebook "Groceries" the agents may only read; their ids. */
export async function setUpHome(
	things: Reference<typeof Things>,
	owner: PersonId,
	ctx: Context,
): Promise<{ readonly home: WorkspaceId; readonly notebook: NotebookId }> {
	const pi = await things.pi({}, ctx);
	const by = { kind: "person", person: owner } as const; // made for them: put in, with every workspace tick
	const { workspace: home } = await makeWorkspace(things, Plain, { workspace: pi, name: "Home", input: {}, by }, ctx);
	// The agents read it until someone gives them Write: their default Write left out of this link.
	const without = { agents: ["write"] };
	const { thing: notebook } = await makeThing(
		things,
		NotesKind,
		{ workspace: home, name: "Groceries", input: {}, by, without },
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
