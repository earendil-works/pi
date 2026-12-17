// The sign-in form (`SignInForm` from `/v1/web/auth`): one flow's sign-in on the person's own page, as rows.
// It starts nothing until the person presses Sign in (as a row among rows, with several methods the press first shows
// them, each a press of its own). "Doesn't work?" unfolds its ways in place, under the steps. The server reads the
// page's origin from Chord's admission of the link, so a browser sign-in comes back to Pi itself. The flow's choice of way is answered on the server by the start's
// way (`SignInWay`), so no page answers it however many show the attempt. It resumes only the person's matching
// attempt, and in a Make request only one it started. Leaving the form while its attempt runs cancels it. The
// credential is never in the page.

import { Button, Separator, Stack, Text } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/p4/v1";
import {
	ActionRow,
	CheckIcon,
	ChoiceRow,
	ErrorLine,
	NotAvailable,
	RowList,
	useAction,
	useHeld,
	useMessages,
	useMessageText,
} from "@earendil-works/p4/v1/web";
import { useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { AttemptSteps } from "./attempt-steps.tsx";
import { pastedReturn, reachesReturn } from "./browser-return.ts";
import { type AttemptId, CredentialSignIn, type PromptId, type SignInWay } from "./contract.ts";
import { type SignInFormProps, SignInResume } from "./contract.web.ts";
import { DoesntWork } from "./doesnt-work.tsx";
import { messages } from "./messages.ts";
import { useProviderTab } from "./provider-tab.ts";
import styles from "./sign-in-form.module.css";

/** The ways a start answers the flow's choice of way by: its default (a press), asking the person. */
const BY_DEFAULT: SignInWay = { kind: "default" };
const ASK: SignInWay = { kind: "ask" };

/** What the form reads of the person's sign-ins: the flows offered and their attempt. */
const SIGN_IN = ["flows", "attempt"] as const;

/** The form: see the file's head. */
export function SignInFormView({
	flow,
	name: providerName,
	methods: only,
	label,
	press = "button",
	Icon,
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
	const cancelling = useAction(held);
	const methods = flows
		?.find((offered) => offered.flow === flow)
		?.methods.filter(({ method }) => only?.includes(method) ?? true);
	const resume = useContext(SignInResume);
	const [startedHere, setStartedHere] = useState<AttemptId>();
	// Flow, thing, target and method match ordinary forms. In a Make request those alone can match a sign-in
	// the person meant for somewhere else, even a running one about to finish.
	const mine =
		attempt !== null &&
		attempt !== undefined &&
		(resume === "matching" || attempt.attempt === startedHere) &&
		attempt.flow === flow &&
		attempt.thing === (forThing?.thing ?? null) &&
		attempt.target === (forThing?.target ?? "") &&
		methods?.some(({ method }) => method === attempt.method) === true
			? attempt
			: undefined;
	const [method, setMethod] = useState<string | undefined>(undefined);
	// The row press's methods shown, to pick one (a row press with several methods).
	const [picking, setPicking] = useState(false);
	// The attempt whose "Doesn't work?" is unfolded: another attempt (Try again, another way) shows it folded.
	const [helpFor, setHelpFor] = useState<AttemptId | undefined>(undefined);
	const chosen = method ?? mine?.method ?? methods?.[0]?.method;
	const shown = mine !== undefined && mine.method === chosen ? mine : undefined;
	const tab = useProviderTab(shown);
	// Whether the form is still shown: a start that answers once it went cancels the attempt it started.
	const mounted = useRef(false);
	// A sign-in for a thing starts through the thing, one for none through the person's sign-ins.
	// (A thing's flow, the MCP server's, asks no choice of way.)
	const startBy = (by: string, way: SignInWay, context: Context): Promise<AttemptId> =>
		forThing !== undefined ? forThing.start(by, context) : sign!.start({ flow, method: by, way }, context);
	// Starts `by`'s attempt, its choice of way answered by `way`; the tab opened for it, if any, follows it.
	const begin = (by: string, way: SignInWay) => {
		setMethod(by);
		action.run(async (ctx) => {
			try {
				const started = await startBy(by, way, ctx);
				// Left between the press and its answer (Back, Escape): nothing shows the attempt, so it ends now.
				if (!mounted.current) {
					tab.drop();
					await sign!.cancel({ attempt: started }, ctx);
					return;
				}
				if (resume === "started-here") setStartedHere(started);
				tab.waitFor(started);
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
		setPicking(false);
		openTab(by);
		begin(by, BY_DEFAULT);
	};
	// Try again where the failure lets the same way work again: the ended attempt's answer to its choice repeated (a tab
	// when that was the default). Else (and Sign in another way) the person picks the way: a tab only where the ended
	// attempt asked no choice (a flow without one: the tab closes if a choice comes first).
	const retry = (by: string, again: "same" | "choose") => {
		const made = shown?.chose ?? null;
		if (again === "same" && made !== null) {
			if (made.option === made.default) openTab(by);
			return begin(by, { kind: "option", option: made.option });
		}
		if (made === null) openTab(by);
		begin(by, ASK);
	};
	// "Doesn't work?"'s other way: the attempt again, its choice answered with `other`.
	const startOther = (by: string, other: string) => begin(by, { kind: "option", option: other });
	// Cancel runs its own calls: pressed while a start or an answer is out, it still goes.
	const cancel = (id: AttemptId) => cancelling.run((ctx) => sign!.cancel({ attempt: id }, ctx));
	const asked = shown?.status === "working" ? shown.prompt : null;
	// The person's answer: a paste for an address goes as one.
	const answer = (prompt: PromptId, value: string) => {
		const returnTo = asked?.prompt === prompt && asked.type === "manual_code" ? asked.returnTo : undefined;
		const sent = returnTo === undefined ? value : pastedReturn(value, returnTo);
		return action.run((ctx) => sign!.answer({ prompt, value: sent }, ctx));
	};
	// "Doesn't work?"'s paste: taken, the ways fold while the flow finishes with it.
	const answerFolding = async (prompt: PromptId, value: string) => {
		const sent = await answer(prompt, value);
		if (sent.kind === "done") setHelpFor(undefined);
		return sent;
	};
	// A running attempt is cancelled when the form goes (Cancel, Escape, Back); a finished one stays for the make. The
	// action's call outlives the component (`run` holds its own context, and its answer sets nothing shown).
	const cancelRunning = useEffectEvent(() => {
		const running = mine?.status === "working" ? mine.attempt : undefined;
		if (running !== undefined) void cancelling.run((ctx) => sign!.cancel({ attempt: running }, ctx));
	});
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
			cancelRunning();
		};
	}, []);
	// The finished attempt handed on last: only the one shown counts (its method the chosen one).
	const handed = useRef<AttemptId | undefined>(undefined);
	const finished = shown?.status === "done" ? shown.attempt : undefined;
	useEffect(() => {
		if (handed.current === finished) return;
		handed.current = finished;
		if (finished === undefined) onUndone?.();
		else onDone(finished);
	}, [finished, onDone, onUndone]);
	// The person's sign-ins can't be held (refused, failed): said so, never "Signing in…" for good.
	if (hold.kind === "unavailable") return <NotAvailable />;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (methods === undefined) return <Text>{flows === undefined ? t("working") : t("noSignIn")}</Text>;
	const ours = shown?.chose ?? undefined;
	const waiting = shown?.status === "working" && shown.notices.some((notice) => notice.type === "auth_url");
	// Off the default way (a way the person or "Doesn't work?" picked), a pasted code is the step itself: asked in place.
	const offDefault = ours !== undefined && ours.option !== ours.default;
	const pasted = asked?.type === "manual_code" ? asked : undefined;
	// The address the browser goes back to, where this browser can't reach it: pasting it is the step itself too.
	const address = waiting ? pasted?.returnTo : undefined;
	const stranded = address !== undefined && !reachesReturn(address, location.origin) ? address : undefined;
	const paste = pasted !== undefined && !offDefault && stranded === undefined ? pasted : undefined;
	const inPlace = paste !== undefined ? null : asked;
	const others = ours?.others ?? [];
	const offersHelp = waiting && !offDefault && (paste !== undefined || others.length > 0);
	const helping = offersHelp && helpFor === shown?.attempt;
	const words = label ?? t("signIn");
	return (
		<div className={styles.form} data-providers-sign-in={flow}>
			{press === "button" && methods.length > 1 && chosen !== undefined ? (
				<RowList>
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
				</RowList>
			) : null}
			{shown === undefined || chosen === undefined ? null : (
				<AttemptSteps
					asking={inPlace}
					attempt={shown}
					onAnswer={answer}
					onRetry={(again) => retry(shown.method, again)}
					pending={action.pending}
					providerName={providerName}
					repeatable={ours !== undefined}
					unreachable={stranded === undefined ? undefined : new URL(stranded).host}
				/>
			)}
			{shown !== undefined || chosen === undefined ? null : press === "row" ? (
				<>
					<RowList>
						<ActionRow
							data={{ "data-providers-start": picking ? "open" : "" }}
							disabled={action.pending}
							Icon={Icon}
							label={words}
							onChoose={() => (methods.length > 1 ? setPicking(!picking) : signIn(chosen))}
						/>
						{picking
							? methods.map(({ method: id, label: name }) => (
									<ActionRow
										data={{ "data-providers-method-start": id }}
										disabled={action.pending}
										key={id}
										label={text(name)}
										onChoose={() => signIn(id)}
									/>
								))
							: null}
					</RowList>
					{secondary === undefined ? null : <div className={styles.actions}>{secondary}</div>}
				</>
			) : // A secondary action goes first, at the left, the press at the right (a card's button row, under a line).
			secondary === undefined ? (
				<div className={styles.actions}>
					<Button data-providers-start="" disabled={action.pending} onClick={() => signIn(chosen)}>
						{words}
					</Button>
				</div>
			) : (
				// The form's own gap is tighter than a card's: the line keeps a card's gap on both sides, as other cards do.
				<Stack align="stretch" gap="small">
					<Separator />
					<Stack align="center" direction="row" gap="auto" wrap="wrap">
						{secondary}
						<Button data-providers-start="" disabled={action.pending} onClick={() => signIn(chosen)}>
							{words}
						</Button>
					</Stack>
				</Stack>
			)}
			{helping && shown !== undefined ? (
				<DoesntWork
					onAnswer={answerFolding}
					onOther={(other) => {
						// Folded at once: the ended attempt's paste is no longer the step.
						setHelpFor(undefined);
						startOther(shown.method, other);
					}}
					others={others}
					paste={paste}
					pending={action.pending}
					providerName={providerName}
				/>
			) : null}
			{shown?.status !== "working" ? null : (
				<div className={styles.actions}>
					{offersHelp && !helping ? (
						<Button
							data-providers-doesnt-work=""
							density="compact"
							hierarchy="tertiary"
							onClick={() => setHelpFor(shown.attempt)}
							type="button"
						>
							{t("doesntWork")}
						</Button>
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
			<ErrorLine text={action.error ?? cancelling.error} />
		</div>
	);
}
