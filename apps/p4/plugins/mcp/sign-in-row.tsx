// The sign-in row of a server by URL (`SignInRow`): Sign in or Sign in again, and while open its sheet with Auth's
// form, for an MCP server's sign-in and an `mcp.json` file's server's alike.

import type { Context, ThingId } from "@earendil-works/p4/v1";
import type { AttemptId, FlowName } from "@earendil-works/p4/v1/auth";
import {
	ActionRow,
	ErrorLine,
	KeyIcon,
	type Owned,
	SheetFrame,
	useAction,
	useMessages,
	useSheet,
} from "@earendil-works/p4/v1/web";
import { SignInForm } from "@earendil-works/p4/v1/web/auth";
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

/** The sign-in's sheet. */
const SIGN_IN_SHEET = "sign-in";

/**
 * The sign-in row of a server by URL (Sign in, or Sign in again) and, while open, its sheet: Auth's form for `flow`,
 * signing in through `thing` (`start`), its finished attempt handed to `finish`; `of` is the snapshot whose methods
 * those call (its Edit); `target`, the key of what inside the thing it signs in for (an `mcp.json` server's), so the
 * form resumes only an attempt of its own. The sheet is this component's own, so a server that stops asking (another
 * editor gave it a program to run, a file's entry gone) takes its sheet and its history entry with it; a sign-in
 * answering after its sheet was closed closes no other. An MCP server's and an `mcp.json` file's server's alike.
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
	const sheet = useSheet();
	const action = useAction(of);
	// A sign-in starts through the thing (Edit); the server reads the page's origin from Chord's admission of its link.
	const forThing = useMemo(
		() => (target === undefined ? { thing, start } : { thing, target, start }),
		[start, target, thing],
	);
	return (
		<>
			<ActionRow
				data={{ "data-mcp-sign-in": signIn }}
				Icon={KeyIcon}
				label={t(signIn === "ask" ? "signInAction" : "signInAgainAction")}
				onChoose={() => sheet.open(SIGN_IN_SHEET)}
			/>
			{sheet.isOpen(SIGN_IN_SHEET) ? (
				<SheetFrame onClose={sheet.close} title={t("signInAction")}>
					<SignInForm
						flow={flow}
						forThing={forThing}
						// A page not served over HTTPS has no HTTPS return: its browser method returns locally already.
						methods={location.protocol === "https:" ? undefined : HTTP_PAGE_METHODS}
						name={name}
						onDone={async (attempt) => {
							const signed = await action.run((ctx) => finish(attempt, ctx));
							// Closed meanwhile (Back), the sheet isn't this one's to close: another may be open.
							if (signed.kind === "done" && sheet.isOpen(SIGN_IN_SHEET)) sheet.close();
						}}
					/>
					<ErrorLine text={action.error} />
				</SheetFrame>
			) : null}
		</>
	);
}
