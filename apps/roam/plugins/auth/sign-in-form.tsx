// The sign-in form (`SignInForm` from `/v1/web/auth`): one flow's sign-in on the person's own page, as rows.
// It starts nothing until the person presses Sign in (as a row among rows, with several methods the press first shows
// them, each a press of its own), or, with `choices`, a method's row (one method that needs no browser starts as the
// form shows: a press the person would make only to see its question, a key's field). "Doesn't work?" unfolds its ways in place, under the steps. The server reads the
// page's origin from Chord's admission of the link, so a browser sign-in comes back to Pi itself. The flow's choice of way is answered on the server by the start's
// way (`SignInWay`), so no page answers it however many show the attempt. It resumes only the person's matching
// attempt, and for creation only one it started. Leaving the form while its attempt runs cancels it. The
// credential is never in the page. The attempt itself is `useSignInAttempt`'s, which the sign-in press shares.

import { Button, Text } from "@earendil-works/elanor-react";
import {
	ActionRow,
	CheckIcon,
	ChevronRightIcon,
	ChoiceRow,
	ErrorLine,
	NotAvailable,
	RowList,
	useMessages,
	useMessageText,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { attemptNeeds } from "./attempt-needs.ts";
import { AttemptSteps, FormActions } from "./attempt-steps.tsx";
import type { SignInFormProps } from "./contract.web.ts";
import { DoesntWork, DoesntWorkButton, useDoesntWork } from "./doesnt-work.tsx";
import { messages } from "./messages.ts";
import { MethodRows } from "./method-rows.tsx";
import { useSignInAttempt } from "./sign-in-attempt.ts";
import styles from "./sign-in-form.module.css";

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
	const attempt = useSignInAttempt({ flow, methods: only, onDone, onUndone, forThing });
	const { hold, methods, chosen, shown, action, cancelling, choose, signIn, retry, cancel, answer } = attempt;
	const flows = hold.kind === "ready" ? hold.held.data.flows : undefined;
	// The row press's methods shown, to pick one (a row press with several methods).
	const [picking, setPicking] = useState(false);
	const { asking, unreachable, paste, others, offersHelp } = attemptNeeds(shown, location.origin);
	const help = useDoesntWork(attempt, offersHelp);
	// `choices` with one method needing no browser starts it as the form shows, once (a start refused leaves Sign in);
	// leaving the form is its cancel.
	const single = methods?.length === 1 ? methods[0] : undefined;
	const atOnce = press === "choices" && single !== undefined && single.browser !== true ? single.method : undefined;
	const started = useRef(false);
	useEffect(() => {
		if (atOnce === undefined || started.current || shown !== undefined || action.pending) return;
		started.current = true;
		signIn(atOnce);
	});
	// The person's sign-ins can't be held (refused, failed): said so, never "Signing in…" for good.
	if (hold.kind === "unavailable") return <NotAvailable />;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (methods === undefined) return <Text>{flows === undefined ? t("working") : t("noSignIn")}</Text>;
	const words = label ?? t("signIn");
	// Keep Cancel beside the key's Continue action unless the flow needs a separate help row.
	const keyActions = asking?.type === "secret" && !offersHelp;
	const cancelButton =
		shown?.status === "working" && atOnce === undefined ? (
			<Button
				data-providers-cancel=""
				className={styles.quiet}
				density={keyActions ? "default" : "compact"}
				hierarchy="tertiary"
				onClick={() => cancel(shown.attempt)}
				type="button"
			>
				{t("cancel")}
			</Button>
		) : null;
	// `choices`' rows start their method; the one shown marked, pressed again it starts nothing while it runs.
	const choices = press === "choices" && atOnce === undefined;
	const picked = (id: string) => (choices ? id === chosen && shown !== undefined : id === chosen);
	return (
		<div className={styles.form} data-providers-sign-in={flow}>
			{(press === "button" && methods.length > 1) || choices ? (
				<RowList>
					{methods.map(({ method: id, label: name }) => (
						<ChoiceRow
							current={picked(id)}
							disabled={action.pending}
							data={{ "data-providers-method-item": id }}
							end={picked(id) ? <CheckIcon /> : choices ? <ChevronRightIcon /> : undefined}
							Icon={undefined}
							key={id}
							name={text(name)}
							onChoose={() => {
								if (choices) {
									if (!picked(id) || shown?.status !== "working") signIn(id);
									return;
								}
								if (id === chosen) return;
								if (shown?.status === "working") cancel(shown.attempt);
								choose(id);
							}}
						/>
					))}
				</RowList>
			) : null}
			{shown === undefined || chosen === undefined ? null : (
				<AttemptSteps
					asking={asking}
					attempt={shown}
					onAnswer={answer}
					onRetry={(again) => retry(shown.method, again)}
					pending={action.pending}
					providerName={providerName}
					repeatable={shown.chose !== null}
					unreachable={unreachable}
					cancel={keyActions ? cancelButton : undefined}
				/>
			)}
			{shown !== undefined ||
			chosen === undefined ||
			choices ||
			(atOnce !== undefined && action.error === undefined) ? null : press === "row" ? (
				<>
					<RowList>
						<ActionRow
							data={{ "data-providers-start": picking ? "open" : "" }}
							disabled={action.pending}
							Icon={Icon}
							label={words}
							onChoose={() => (methods.length > 1 ? setPicking(!picking) : signIn(chosen))}
						/>
						{picking ? (
							<MethodRows
								methods={methods}
								onPick={(id) => {
									setPicking(false);
									signIn(id);
								}}
								pending={action.pending}
							/>
						) : null}
					</RowList>
					{secondary === undefined ? null : <div className={styles.actions}>{secondary}</div>}
				</>
			) : (
				<FormActions secondary={secondary}>
					<Button data-providers-start="" disabled={action.pending} onClick={() => signIn(chosen)}>
						{words}
					</Button>
				</FormActions>
			)}
			{help.unfolded ? (
				<DoesntWork
					onAnswer={help.onAnswer}
					onOther={help.onOther}
					others={others}
					paste={paste}
					pending={action.pending}
					providerName={providerName}
				/>
			) : null}
			{keyActions || !cancelButton ? null : (
				<div className={styles.actions}>
					{offersHelp && !help.unfolded ? <DoesntWorkButton onUnfold={help.unfold} /> : null}
					{cancelButton}
				</div>
			)}
			<ErrorLine text={action.error ?? cancelling.error} />
		</div>
	);
}
