// Test connection's steps as they run (`SshDraft`'s `run`, `steps` and `presented`: the person's last test through
// this draft): each step's state, what it says (a
// failed one in plain words with what to do, ssh's own words as details to expand or copy) and the facts it found; the host-key finding with the presented fingerprints, Trust for a new key (and a note when it
// matches the server user's `~/.ssh/known_hosts`), and for a changed key a red warning naming both fingerprints with
// an explicit "Trust the new key". Shared by the Make form and Settings.

import {
	Button,
	CodeSnippet,
	Collapsible,
	CopyButton,
	KeyValue,
	Notice,
	Stack,
	Text,
} from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import { useHeld, useMessages, useMessageText } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";
import { type DraftOf, type PresentedRow, type ShownRun, SshDraft, type StepFacts, type StepRow } from "./own.ts";
import styles from "./test-panel.module.css";

/** The step labels, by step. */
const STEP_LABELS = {
	reach: "stepReach",
	hostKey: "stepHostKey",
	signIn: "stepSignIn",
	pi: "stepPi",
} as const;

/** How a step's state shows before its label. */
const MARKS = {
	waiting: "·",
	running: "…",
	passed: "✓",
	failed: "✕",
	attention: "!",
	skipped: "–",
} as const;

/**
 * The panel: see the file's head. `run` is the draft's (of `workspace` and `machine`) last run; its steps and presented
 * keys are held here, where they are drawn, so a form shows no rows (and re-renders at none) until it shows a run. A
 * row of another run, between a new run and its rows, shows nothing. `onTrust` trusts the presented keys and tests
 * again; `disabled` while another act of the form is out.
 */
export function TestPanel({
	workspace,
	machine,
	run,
	onTrust,
	disabled,
}: {
	readonly workspace: WorkspaceId;
	readonly machine: DraftOf["machine"];
	readonly run: ShownRun;
	readonly onTrust: (keys: readonly string[]) => void;
	readonly disabled: boolean;
}) {
	const hold = useHeld(SshDraft, { workspace, machine }, ROWS);
	// Loading shows the run's rows once they come; a draft refused or failed says so beside the form's Test already.
	if (hold.kind !== "ready") return null;
	const { steps, presented } = hold.held.data;
	return <Steps disabled={disabled} onTrust={onTrust} presented={presented.rows} run={run} steps={steps.rows} />;
}

/** What the panel reads of the draft: the run's rows. */
const ROWS = ["steps", "presented"] as const;

/** Run `run`'s steps (of `steps`, the draft's rows) and, for a key to trust, its presented keys and Trust. */
function Steps({
	run,
	steps,
	presented,
	onTrust,
	disabled,
}: {
	readonly run: ShownRun;
	readonly steps: readonly StepRow[];
	readonly presented: readonly PresentedRow[];
	readonly onTrust: (keys: readonly string[]) => void;
	readonly disabled: boolean;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { match } = run;
	// Trust only the keys of this run, all of them: never a list from the run before.
	const keys = presented.filter((key) => key.run === run.run);
	const trustable = match !== null && match !== "trusted" && keys.length > 0;
	return (
		<Stack aria-live="polite" data-ssh-test={run.status} gap="small">
			{steps
				.filter((step) => step.run === run.run)
				.map((step) => (
					<Stack data-ssh-step={step.step} data-ssh-step-status={step.status} gap="xxSmall" key={step.step}>
						<Text>
							{MARKS[step.status]} {t(STEP_LABELS[step.step])}
						</Text>
						{step.message === null ? null : step.status === "failed" ? (
							<Notice.Root defaultOpen live={false} semantic="negative">
								<Notice.Icon />
								<Notice.Title className={styles.content} data-ssh-step-message>
									{text(step.message)}
								</Notice.Title>
								{step.details === "" ? null : (
									<Notice.Detail>
										<Details details={step.details} />
									</Notice.Detail>
								)}
							</Notice.Root>
						) : (
							<Text className={styles.content} data-ssh-step-message>
								{text(step.message)}
							</Text>
						)}
						<Facts facts={step.facts} />
						{step.step === "hostKey" && trustable ? (
							<Stack align="start" gap="xxSmall">
								{keys.map(({ key, type, fingerprint }) => (
									<Text data-ssh-presented={fingerprint} key={key}>
										<code>{t("keyFacts", type, fingerprint)}</code>
									</Text>
								))}
								<Button
									data-ssh-trust={match}
									disabled={disabled}
									hierarchy={match === "changed" ? "secondary" : "primary"}
									onClick={() => onTrust(keys.map(({ key }) => key))}
									semantic={match === "changed" ? "negative" : undefined}
								>
									{match === "changed" ? t("trustNew") : t("trust")}
								</Button>
							</Stack>
						) : null}
					</Stack>
				))}
		</Stack>
	);
}

/** What a step found, each fact named in the catalog's words. */
function Facts({ facts }: { readonly facts: StepFacts }) {
	const { t } = useMessages(messages);
	const shown: [string, string][] = [];
	if (facts.address !== undefined && facts.port !== undefined)
		shown.push([t("factAddress"), t("addressPort", facts.address, String(facts.port))]);
	if (facts.system !== undefined) shown.push([t("factSystem"), facts.system]);
	if (facts.home !== undefined) shown.push([t("factHome"), facts.home]);
	if (facts.roundTripMs !== undefined) shown.push([t("factRoundTrip"), t("milliseconds", String(facts.roundTripMs))]);
	return shown.map(([label, value]) => (
		<KeyValue.Inline key={label}>
			<KeyValue.Key>{label}</KeyValue.Key>
			<KeyValue.Value className={styles.content}>{value}</KeyValue.Value>
		</KeyValue.Inline>
	));
}

/** ssh's own words about a failure, behind Details, with a copy button: never the main message. */
export function Details({ details }: { readonly details: string }) {
	const { t } = useMessages(messages);
	if (details === "") return null;
	return (
		<Collapsible.Root>
			<Collapsible.Trigger data-ssh-details-toggle>{t("details")}</Collapsible.Trigger>
			<Collapsible.Panel>
				<Stack align="start" gap="xxSmall">
					<CodeSnippet data-ssh-details>{details}</CodeSnippet>
					<CopyButton aria-label={t("details")} copiedLabel={t("copied")} value={details} />
				</Stack>
			</Collapsible.Panel>
		</Collapsible.Root>
	);
}
