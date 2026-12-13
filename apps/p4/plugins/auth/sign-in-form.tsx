// The sign-in form (its token is `SignInForm` from `/v1/web/auth`): one flow's sign-in on the person's own page, over
// `CredentialSignIn`, as rows. It picks the method (one choice row per method the form offers, the chosen one checked)
// and starts nothing until the person presses Sign in (a button, or a row among rows). The press starts the person's
// attempt (one for no thing over Auth's HTTP start, so the server learns the page's origin from the request and a
// browser sign-in comes back to Pi itself; one for a thing through the thing) and, for a browser method, opens the
// provider's page in a new tab (`provider-tab.ts`). The flow's choice of way (pi-ai's "browser or a code") is answered
// by one rule, the form's way (`Way`): by its default (the press), by an option the form was asked for ("Doesn't
// work?"'s other way, `doesnt-work.tsx`; Try again after a failure the same way may survive, an old or wrong paste or
// time running out, repeating the way this page answered), or asked of the person (Try again after any other failure,
// and Sign in another way). Where this browser comes back to the flow's address (`browser-return.ts`: Pi's page on a
// loopback origin for a loopback-only flow, or the address on the page's own origin), the return finishes it and
// "Doesn't work?" also takes the address the browser ended on; where it can't (a phone or another computer sent to its
// own `localhost`), pasting that address is a numbered step of its own from the start. Whatever is pasted for an address
// (the address, its query, `code#state`, a bare code) goes to the flow as that address. The steps (`attempt-steps.tsx`)
// show what the flow sends, pi-ai's texts in the person's words (`said.ts`); Cancel ends a running attempt. It resumes
// the person's running attempt of this flow and thing by a method it offers (after a reload or on another device; one
// by another method its press replaces), and hands the finished attempt's id on. Leaving the form while the attempt
// runs cancels it. The credential is never in the page.

import { Button, Text } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, type Context, PAGE_SIGN_IN_STORAGE } from "@earendil-works/p4/v1";
import {
	ActionRow,
	CheckIcon,
	ChoiceList,
	ChoiceRow,
	ErrorLine,
	RowList,
	useAction,
	useHeld,
	useMessages,
	useMessageText,
} from "@earendil-works/p4/v1/web";
import { useEffect, useRef, useState } from "react";
import { AttemptSteps } from "./attempt-steps.tsx";
import { pastedReturn, reachesReturn } from "./browser-return.ts";
import { type Attempt, type AttemptId, CredentialSignIn, type Prompt, type PromptId } from "./contract.ts";
import type { SignInFormProps } from "./contract.web.ts";
import { DoesntWork, type OtherOption } from "./doesnt-work.tsx";
import { messages } from "./messages.ts";
import { START_PATH } from "./own.ts";
import { useProviderTab } from "./provider-tab.ts";
import styles from "./sign-in-form.module.css";

/**
 * How the form answers the flow's choice of way in the attempts it starts next: by the choice's default (a press of
 * Sign in), by `option` when the choice offers it ("Doesn't work?"'s other way, a Try again repeating this page's
 * answer), or by asking the person (`ask`: Try again after a failure the way itself may cause, Sign in another way).
 */
type Way =
	| { readonly kind: "default" }
	| { readonly kind: "option"; readonly option: string }
	| { readonly kind: "ask" };

/**
 * The choice of way answered on this page (by the form or the person) in attempt `attempt`: the option, the choice's
 * default (if it had one), its other options.
 */
type Picked = {
	readonly attempt: AttemptId;
	readonly option: string;
	readonly default: string | undefined;
	readonly others: readonly OtherOption[];
};

const BY_DEFAULT: Way = { kind: "default" };

/** What the form reads of the person's sign-ins: the flows offered and their attempt. */
const SIGN_IN = ["flows", "attempt"] as const;

/** The form: see the file's head. */
export function SignInFormView({
	flow,
	name: providerName,
	methods: only,
	label,
	press = "button",
	secondary,
	onDone,
	onUndone,
	forThing,
}: SignInFormProps) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const hold = useHeld(CredentialSignIn, {}, SIGN_IN);
	const held = hold.kind === "ready" ? hold.held : undefined;
	// Its calls: one object per grant, so the callbacks and effects over them stay while the attempt changes.
	const sign = held?.plain;
	const flows = held?.data.flows;
	const attempt = held?.data.attempt;
	const action = useAction(held);
	const methods = flows
		?.find((offered) => offered.flow === flow)
		?.methods.filter(({ method }) => only?.includes(method) ?? true);
	// The person's attempt of this flow for this thing by a method this form offers, if any (a running one is resumed,
	// whichever of those methods it runs). One by another method is not this form's: its press replaces it.
	const mine =
		attempt !== null &&
		attempt !== undefined &&
		attempt.flow === flow &&
		attempt.thing === (forThing?.thing ?? null) &&
		methods?.some(({ method }) => method === attempt.method) === true
			? attempt
			: undefined;
	const [method, setMethod] = useState<string | undefined>(undefined);
	const chosen = method ?? mine?.method ?? methods?.[0]?.method;
	const shown = mine !== undefined && mine.method === chosen ? mine : undefined;
	const tab = useProviderTab(shown);
	const [way, setWay] = useState<Way>(BY_DEFAULT);
	const [picked, setPicked] = useState<Picked | undefined>(undefined);
	// A sign-in for a thing starts through the thing. One for none starts over Auth's HTTP start with the page's sign-in
	// (Chord admits the request, so the attempt gets the page's origin from the server, never from the page); over the
	// page's link on a page with no sign-in of its own kept.
	const startBy = async (by: string, context: Context): Promise<AttemptId> => {
		if (forThing !== undefined) return forThing.start(by, context);
		const token = sessionStorage.getItem(PAGE_SIGN_IN_STORAGE);
		if (token === null) return sign!.start({ flow, method: by }, context);
		const response = await fetch(START_PATH, {
			method: "POST",
			headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
			body: JSON.stringify({ flow, method: by }),
			signal: context.abortSignal,
		});
		if (!response.ok) throw new Error(t("startFailed"));
		// The route answers the attempt's id.
		return (await response.json()) as AttemptId;
	};
	// Starts `by`'s attempt; the tab opened for it, if any, follows it.
	const begin = (by: string) => {
		setMethod(by);
		action.run(async (ctx) => {
			try {
				tab.waitFor(await startBy(by, ctx));
			} catch (error) {
				tab.drop();
				throw error;
			}
		});
	};
	// A tab for a browser method, opened in the click itself: a popup blocker allows one only there.
	const openTab = (by: string) => {
		if (methods?.some((offered) => offered.method === by && offered.browser === true)) tab.open();
	};
	// Sign in: the default way, a tab for a browser method.
	const signIn = (by: string) => {
		setWay(BY_DEFAULT);
		openTab(by);
		begin(by);
	};
	// Try again where the failure lets the same way work again: this page's answer to the ended attempt's choice
	// repeated (a tab when that was the default). Else (and Sign in another way) the person picks the way: a tab only
	// where the ended attempt asked no choice here (a flow without one: the tab closes if a choice comes first).
	const retry = (by: string, again: "same" | "choose") => {
		const made = picked !== undefined && picked.attempt === shown?.attempt ? picked : undefined;
		if (again === "same" && made !== undefined) {
			setWay({ kind: "option", option: made.option });
			if (made.option === made.default) openTab(by);
			return begin(by);
		}
		setWay({ kind: "ask" });
		if (made === undefined) openTab(by);
		begin(by);
	};
	// "Doesn't work?"'s other way: the attempt again, its choice answered with `other`.
	const startOther = (by: string, other: string) => {
		setWay({ kind: "option", option: other });
		begin(by);
	};
	const cancel = (id: AttemptId) => action.run((ctx) => sign!.cancel({ attempt: id }, ctx));
	const asked = shown?.status === "working" ? shown.prompt : null;
	// The person's answer: a choice of way answered here is remembered for Try again; a paste for an address goes as one.
	const answer = (prompt: PromptId, value: string) => {
		if (shown !== undefined && asked?.prompt === prompt && asked.type === "select")
			setPicked(pickedOf(shown.attempt, asked, value));
		const returnTo = asked?.prompt === prompt ? returnAddressOf(asked) : undefined;
		const sent = returnTo === undefined ? value : pastedReturn(value, returnTo);
		return action.run((ctx) => sign!.answer({ prompt, value: sent }, ctx));
	};
	// The choice the form answers itself, by its way, at once.
	const own = asked?.type === "select" ? answerOf(asked, way) : undefined;
	const answered = useRef<PromptId | undefined>(undefined);
	useEffect(() => {
		if (shown === undefined || asked?.type !== "select" || own === undefined) return;
		if (answered.current === asked.prompt) return;
		answered.current = asked.prompt;
		setPicked(pickedOf(shown.attempt, asked, own));
		action.run((ctx) => sign!.answer({ prompt: asked.prompt, value: own }, ctx));
	}, [shown, asked, own, sign, action]);
	// A running attempt is cancelled when the form goes (Cancel, Escape, Back); a finished one stays for the make.
	const running = useRef<{ readonly attempt: Attempt | undefined; readonly cancel: (id: AttemptId) => void }>(
		undefined,
	);
	running.current = {
		attempt: mine,
		// The cancel at unmount outlives the component: no context of its own.
		cancel: (id) => void sign?.cancel({ attempt: id }, BACKGROUND_CONTEXT).catch(() => undefined),
	};
	useEffect(
		() => () => {
			const now = running.current;
			if (now?.attempt?.status === "working") now.cancel(now.attempt.attempt);
		},
		[],
	);
	// The finished attempt handed on last: only the one shown counts (its method the chosen one).
	const handed = useRef<AttemptId | undefined>(undefined);
	const finished = shown?.status === "done" ? shown.attempt : undefined;
	useEffect(() => {
		if (handed.current === finished) return;
		handed.current = finished;
		if (finished === undefined) onUndone?.();
		else onDone(finished);
	}, [finished, onDone, onUndone]);
	if (methods === undefined) return <Text>{flows === undefined ? t("working") : t("noSignIn")}</Text>;
	const ours = picked !== undefined && picked.attempt === shown?.attempt ? picked : undefined;
	const waiting = shown?.status === "working" && shown.notices.some((notice) => notice.type === "auth_url");
	// Off the default way (a way the person or "Doesn't work?" picked), a pasted code is the step itself: asked in place.
	const offDefault = ours !== undefined && ours.option !== ours.default;
	const pasted = asked?.type === "manual_code" ? asked : undefined;
	// The address the browser goes back to, where this browser can't reach it: pasting it is the step itself too.
	const address = waiting ? returnAddressOf(pasted) : undefined;
	const stranded = address !== undefined && !reachesReturn(address, location.origin) ? address : undefined;
	const paste = pasted !== undefined && !offDefault && stranded === undefined ? pasted : undefined;
	const inPlace = own !== undefined || paste !== undefined ? null : asked;
	const others = ours?.others ?? [];
	const words = label ?? t("signIn");
	return (
		<div className={styles.form} data-providers-sign-in={flow}>
			{methods.length > 1 && chosen !== undefined ? (
				<ChoiceList>
					{methods.map(({ method: id, label: name }) => (
						<ChoiceRow
							current={id === chosen}
							data={{ "data-providers-method-item": id }}
							end={id === chosen ? <CheckIcon /> : undefined}
							Icon={undefined}
							key={id}
							name={text(name)}
							onChoose={() => {
								if (id === chosen) return;
								if (shown?.status === "working") cancel(shown.attempt);
								setMethod(id);
							}}
						/>
					))}
				</ChoiceList>
			) : null}
			{shown === undefined || chosen === undefined ? null : (
				<AttemptSteps
					asking={inPlace}
					attempt={shown}
					onAnswer={answer}
					onRetry={(again) => retry(shown.method, again)}
					providerName={providerName}
					repeatable={ours !== undefined}
					unreachable={stranded === undefined ? undefined : new URL(stranded).host}
				/>
			)}
			{shown !== undefined || chosen === undefined ? null : press === "row" ? (
				<>
					<RowList>
						<ActionRow
							data={{ "data-providers-start": "" }}
							disabled={action.pending}
							label={words}
							onChoose={() => signIn(chosen)}
						/>
					</RowList>
					{secondary === undefined ? null : <div className={styles.actions}>{secondary}</div>}
				</>
			) : (
				<div className={styles.actions}>
					<Button data-providers-start="" disabled={action.pending} onClick={() => signIn(chosen)}>
						{words}
					</Button>
					{secondary}
				</div>
			)}
			{shown?.status !== "working" ? null : (
				<div className={styles.actions}>
					{waiting && !offDefault && (paste !== undefined || others.length > 0) ? (
						<DoesntWork
							onAnswer={answer}
							onOther={(other) => startOther(shown.method, other)}
							others={others}
							paste={paste}
							providerName={providerName}
						/>
					) : null}
					<Button
						data-providers-cancel=""
						density="compact"
						hierarchy="tertiary"
						onClick={() => cancel(shown.attempt)}
						type="button"
					>
						{t("cancel")}
					</Button>
				</div>
			)}
			<ErrorLine text={action.error} />
		</div>
	);
}

/**
 * The address the browser goes back to that pasted-code question `prompt` asks for: its placeholder where that is an
 * address (pi-ai's and the MCP server's flows put the redirect address their return waits on there); none for any other
 * question, or one asking a code alone (`code#state`).
 */
function returnAddressOf(prompt: Prompt | null | undefined): string | undefined {
	if (prompt?.type !== "manual_code" || prompt.placeholder === undefined) return undefined;
	return URL.canParse(prompt.placeholder) ? prompt.placeholder : undefined;
}

/** What the form answers `choice` with by `way`: its default, the option asked for when it offers it; none to ask. */
function answerOf(choice: Extract<Prompt, { readonly type: "select" }>, way: Way): string | undefined {
	if (way.kind === "ask") return undefined;
	if (way.kind === "option" && choice.options.some(({ option }) => option === way.option)) return way.option;
	return choice.default;
}

/** Choice `choice` of attempt `attempt` answered with `option`. */
function pickedOf(attempt: AttemptId, choice: Extract<Prompt, { readonly type: "select" }>, option: string): Picked {
	return {
		attempt,
		option,
		default: choice.default,
		others: choice.options.filter((offered) => offered.option !== option),
	};
}
