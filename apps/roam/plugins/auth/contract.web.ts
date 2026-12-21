// Auth's page contract (`@earendil-works/pi-roam/v1/web/auth`): the sign-in form and sign-in press component tokens, and
// which attempts a sign-in form can resume.

import type { Context, ThingId } from "@earendil-works/pi-roam/v1";
import { namedContext, plugin } from "@earendil-works/pi-roam/v1/web";
import type { ComponentType, ReactNode } from "react";
import type { AttemptId, FlowName } from "./contract.ts";

const authWeb = plugin("pi.auth");

/**
 * How a `SignInForm` resumes attempts: `matching` (the default) resumes the person's matching attempt;
 * `started-here` only shows and hands on an attempt explicitly started in this mounted form. Use the latter
 * for a Make request and for presses that create a provider: another operation's sign-in carries no consent.
 */
export const SignInResume = namedContext<"matching" | "started-here">(authWeb.id("sign-in-resume"), "matching");

/**
 * What the sign-in form takes: the flow, the name its address step opens (a provider's, a server's), the methods it
 * offers, its press, where a finished attempt goes (and, with `onUndone`, that the attempt shown is no longer a
 * finished one: another method picked, or one started again), and for a sign-in for a thing (an MCP server's) the
 * thing and how its attempt starts: through the thing, whose tick decides (a page starts only a sign-in for no thing
 * itself).
 */
export type SignInFormProps = {
	readonly flow: FlowName;
	readonly name: string;
	/** The methods this form offers (the Pi's Radius connection: OAuth only); omitted: every method of the flow. */
	readonly methods?: readonly string[];
	/** The press's words; omitted: "Sign in". */
	readonly label?: string;
	/**
	 * How the press is drawn: a button (omitted; a form's or a card's one call to act, the methods as choice rows above
	 * it), a row among rows (a Settings part's: with several methods, pressing it shows them, each starting its own), or
	 * no press of its own (`choices`, a make step's: the methods as rows, each starting its own, a browser method's tab
	 * opened in its press; one method asking nothing of a browser starts at once, its question, a key, shown straight
	 * away).
	 */
	readonly press?: "button" | "row" | "choices";
	/** The row press's icon. */
	readonly Icon?: ComponentType;
	/** A secondary action beside the press (below it on a phone), until the press. */
	readonly secondary?: ReactNode;
	readonly onDone: (attempt: AttemptId) => void;
	readonly onUndone?: () => void;
	readonly forThing?: SignInForThing;
};

/**
 * A sign-in for a thing: the thing, what inside it by its key (`target`, as its kind's server code starts the attempt
 * with it: an MCP files thing's server; omitted: the thing itself), and its attempt's start by `method` through it.
 */
export type SignInForThing = {
	readonly thing: ThingId;
	readonly target?: string;
	readonly start: (method: string, context: Context) => Promise<AttemptId>;
};

/**
 * The sign-in form (`sign-in-form.tsx`): one flow's sign-in on the person's own page, as rows (the method, the address
 * to open, a question, progress). Nothing starts until the person presses Sign in, which starts their attempt over the
 * page's link (the server reads the page's origin from Chord's admission of it, so a browser sign-in can come back to
 * Pi itself) and, for a browser method, opens the provider's page in a new tab. `SignInResume` controls which matching
 * attempts are shown. Leaving the form while it shows a running attempt cancels that attempt. The form hands the
 * finished attempt's id to `onDone`, for a make or a sign-in again (the credential stays on the server).
 */
export const SignInForm = authWeb.component<SignInFormProps>("sign-in-form");

/**
 * How a sign-in press stands, for the drawer of its card: loading (the person's sign-ins not in yet), none (no sign-in
 * here, `why` said), at rest (`start` begins it, in the press itself, so a browser method's tab opens; with several
 * methods it opens them instead; `pending` while a call is out), choosing (the methods open, the first focused, a pick
 * starting one; `cancel` folds them, back to rest), waiting for the person (`cancel` ends it; `asksHere` while a step
 * under the card asks them, a key, a device code or the provider's address to open, so the card need not say it
 * waits: the steps say it) or done (the finished attempt
 * handed to `onDone`). At rest and choosing, `options` is the methods to pick from (none with one method): the card
 * holds them in a part of its own, open while choosing, folded (and inert) at rest, so it can grow and fold smoothly.
 */
export type SignInPressState =
	| { readonly kind: "loading" }
	| { readonly kind: "none"; readonly why: string }
	| { readonly kind: "rest"; readonly start: () => void; readonly pending: boolean; readonly options: ReactNode }
	| { readonly kind: "choosing"; readonly options: ReactNode; readonly cancel: () => void }
	| { readonly kind: "waiting"; readonly cancel: () => void; readonly asksHere: boolean }
	| { readonly kind: "done" };

/**
 * What the sign-in press takes: the flow, the name its steps say (a provider's), the methods it offers (omitted: every
 * method of the flow; with one, its press starts it, with several the person picks one), where a finished attempt goes,
 * and the card it draws for each state.
 */
export type SignInPressProps = {
	readonly flow: FlowName;
	readonly name: string;
	readonly methods?: readonly string[];
	readonly onDone: (attempt: AttemptId) => void;
	readonly children: (press: SignInPressState) => ReactNode;
};

/**
 * The sign-in press (`sign-in-press.tsx`): one flow's sign-in whose press the caller draws (a card that is the button
 * at rest, opening to the methods inside it when there are several; its waiting state with Cancel; its done state), as
 * the sign-in form's attempt (`useSignInAttempt`): nothing starts until `start` (with several methods, until the person
 * picks one of the rows Auth draws with the methods' labels, the state's `options`; Escape among them or the card's own
 * press folds them); leaving it while the attempt runs cancels it. Under the card Auth draws the attempt's steps when
 * it needs the person there (a question such as a key, a device code, a failure with Try again, the provider's address
 * as a link once the attempt has one, the way there where the host or the browser refused the tab the press opened),
 * and the sign-in form's "Doesn't work?" where the flow leaves a way out (the address the browser ended on, pasted;
 * another way).
 */
export const SignInPress = authWeb.component<SignInPressProps>("sign-in-press");
