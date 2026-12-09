// Test connection's steps as they run (`SshDraft.run`, the person's last test): each step's state, what it says (a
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
import { useMessages, useMessageText } from "@earendil-works/p4/v1/web";
import type { TestRun } from "./contract.ts";
import { messages } from "./messages.ts";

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

/** The panel: see the file's head. `onTrust` trusts the presented keys and tests again. */
export function TestPanel({
	run,
	onTrust,
}: {
	readonly run: TestRun;
	readonly onTrust: (keys: readonly string[]) => void;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const finding = run.hostKey;
	return (
		<Stack aria-live="polite" data-ssh-test={run.status} gap="small">
			{run.steps.map((step) => (
				<Stack data-ssh-step={step.step} data-ssh-step-status={step.status} gap="xxSmall" key={step.step}>
					<Text>
						{MARKS[step.status]} {t(STEP_LABELS[step.step])}
					</Text>
					{step.message === null ? null : step.status === "failed" ? (
						<Notice.Root defaultOpen live={false} semantic="negative">
							<Notice.Icon />
							<Notice.Title data-ssh-step-message>{text(step.message)}</Notice.Title>
							{step.details === "" ? null : (
								<Notice.Detail>
									<Details details={step.details} />
								</Notice.Detail>
							)}
						</Notice.Root>
					) : (
						<Text data-ssh-step-message>{text(step.message)}</Text>
					)}
					{step.facts.map(({ label, value }) => (
						<KeyValue.Inline key={text(label)}>
							<KeyValue.Key>{text(label)}</KeyValue.Key>
							<KeyValue.Value>{value}</KeyValue.Value>
						</KeyValue.Inline>
					))}
					{step.step === "hostKey" && finding !== null && finding.match !== "trusted" ? (
						<Stack align="start" gap="xxSmall">
							{finding.presented.map(({ key, type, fingerprint }) => (
								<Text data-ssh-presented={fingerprint} key={key}>
									<code>{t("keyFacts", type, fingerprint)}</code>
								</Text>
							))}
							<Button
								data-ssh-trust={finding.match}
								hierarchy={finding.match === "changed" ? "secondary" : "primary"}
								onClick={() => onTrust(finding.presented.map(({ key }) => key))}
								semantic={finding.match === "changed" ? "negative" : undefined}
							>
								{finding.match === "changed" ? t("trustNew") : t("trust")}
							</Button>
						</Stack>
					) : null}
				</Stack>
			))}
		</Stack>
	);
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
