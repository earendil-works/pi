// The sign-in rows of a server by URL (`SignInRow`): Auth's form in place, its press the row Sign in or Sign in again,
// its steps under it, for an MCP server's sign-in and an `mcp.json` file's server's alike.

import type { Context, ThingId } from "@earendil-works/pi-roam/v1";
import type { AttemptId, FlowName } from "@earendil-works/pi-roam/v1/auth";
import { ErrorLine, KeyIcon, type Owned, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { SignInForm } from "@earendil-works/pi-roam/v1/web/auth";
import { useMemo } from "react";
import { messages } from "./messages.ts";
import { OAUTH } from "./own.ts";

/**
 * Which sign-in rows a server shows: Sign in (the server asks for one), Sign in again with Sign out (one is kept), or
 * none.
 */
export type SignInAsk = "ask" | "again" | "none";

/** The sign-in methods an HTTP page offers. */
const HTTP_PAGE_METHODS = [OAUTH];

/**
 * The sign-in rows of a server by URL, a block of its own (not inside a `RowList`): Auth's form for `flow` in place,
 * its press the row Sign in or Sign in again, so one press starts the sign-in and opens the server's page; its steps
 * show under it. It signs in through `thing` (`start`), its finished attempt handed to `finish`; `of` is the snapshot
 * whose methods those call (its Edit); `target`, the key of what inside the thing it signs in for (an `mcp.json`
 * server's), so the form resumes only an attempt of its own. A server that stops asking (another editor gave it a
 * program to run, a file's entry gone) takes the form with it, which cancels a running attempt. An MCP server's and an
 * `mcp.json` file's server's alike.
 */
export function SignInRow({
	of,
	flow,
	thing,
	target,
	name,
	signIn,
	start,
	finish,
}: {
	readonly of: Owned;
	readonly flow: FlowName;
	readonly thing: ThingId;
	readonly target?: string;
	readonly name: string;
	readonly signIn: Exclude<SignInAsk, "none">;
	readonly start: (method: string, context: Context) => Promise<AttemptId>;
	readonly finish: (attempt: AttemptId, context: Context) => Promise<unknown>;
}) {
	const { t } = useMessages(messages);
	const action = useAction(of);
	// A sign-in starts through the thing (Edit); the server reads the page's origin from Chord's admission of its link.
	const forThing = useMemo(
		() => (target === undefined ? { thing, start } : { thing, target, start }),
		[start, target, thing],
	);
	return (
		<div data-mcp-sign-in={signIn}>
			<SignInForm
				flow={flow}
				forThing={forThing}
				Icon={KeyIcon}
				label={t(signIn === "ask" ? "signInAction" : "signInAgainAction")}
				// A page not served over HTTPS has no HTTPS return: its browser method returns locally already.
				methods={location.protocol === "https:" ? undefined : HTTP_PAGE_METHODS}
				name={name}
				onDone={(attempt) => void action.run((ctx) => finish(attempt, ctx))}
				press="row"
			/>
			<ErrorLine text={action.error} />
		</div>
	);
}
