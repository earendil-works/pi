// The sign-in form (`SignInForm` from `/v1/web/auth`): one flow's sign-in on the person's own page, as rows.
// It starts nothing until the person presses Sign in (as a row among rows, with several methods the press first shows
// them, each a press of its own). "Doesn't work?" unfolds its ways in place, under the steps. The server reads the
// page's origin from Chord's admission of the link, so a browser sign-in comes back to Pi itself. The flow's choice of way is answered on the server by the start's
// way (`SignInWay`), so no page answers it however many show the attempt. It resumes only the person's matching
// attempt, and in a Make request only one it started. Leaving the form while its attempt runs cancels it. The
// credential is never in the page. The attempt itself is `useSignInAttempt`'s, which the sign-in press shares.

import { Button, Separator, Stack, Text } from "@earendil-works/elanor-react";
import {
	ActionRow,
	CheckIcon,
	ChoiceRow,
	ErrorLine,
	NotAvailable,
	RowList,
	useMessages,
	useMessageText,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { attemptNeeds } from "./attempt-needs.ts";
import { AttemptSteps } from "./attempt-steps.tsx";
import type { SignInFormProps } from "./contract.web.ts";
import { DoesntWork, DoesntWorkButton, useDoesntWork } from "./doesnt-work.tsx";
import { messages } from "./messages.ts";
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
	// The person's sign-ins can't be held (refused, failed): said so, never "Signing in…" for good.
	if (hold.kind === "unavailable") return <NotAvailable />;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (methods === undefined) return <Text>{flows === undefined ? t("working") : t("noSignIn")}</Text>;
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
										onChoose={() => {
											setPicking(false);
											signIn(id);
										}}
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
			{shown?.status !== "working" ? null : (
				<div className={styles.actions}>
					{offersHelp && !help.unfolded ? <DoesntWorkButton onUnfold={help.unfold} /> : null}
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
