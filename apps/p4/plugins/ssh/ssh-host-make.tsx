// The SSH host's Make form, in one sheet: the name (`user@host` until the person edits it), the address (Host, Port,
// User), the sign-in, then Test connection, its steps shown live. Leaving Host or Port starts the host-key check by
// itself; a new key waits for the person's Trust, which tests again with it. The host is made after a passing test, or,
// when the test failed (a host offline now), with an explicit Save anyway. Secrets reach the server only as
// `SshDraft` stages them: the make's input carries their handles. One column, desktop and phone alike.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { type MakeProps, useAction, useHeld, useLive, useMessages, useWatch } from "@earendil-works/p4/v1/web";
import { useEffect, useState } from "react";
import { type AddressDraft, AddressFields, addressOf, NO_ADDRESS } from "./address-fields.tsx";
import { SshDraft, type SshHostInput, type TestArgs, type TestRun } from "./contract.ts";
import { messages } from "./messages.ts";
import { freshSignIn, readySignIn, SignInFields, signInComplete } from "./sign-in-fields.tsx";
import { TestPanel } from "./test-panel.tsx";

/** The form: see the file's head. */
export function SshHostMake({ workspace, name, submit, blocked, onReady, suggestName }: MakeProps<SshHostInput>) {
	const { t } = useMessages(messages);
	const draft = useLive(useHeld(SshDraft, { workspace }));
	const run = useWatch(draft?.run);
	const action = useAction();
	const [address, setAddress] = useState<AddressDraft>(NO_ADDRESS);
	const [signIn, setSignIn] = useState(() => freshSignIn("managed"));
	const [trusted, setTrusted] = useState<readonly string[]>([]);
	// The run this form started, while nothing it tested has changed since (the person's last run may be another tab's).
	const [current, setCurrent] = useState<string | undefined>(undefined);
	const shown = run !== null && run !== undefined && run.run === current ? run : undefined;
	const checked = addressOf(address);
	useEffect(() => {
		const host = address.host.trim();
		const user = address.user.trim();
		suggestName(host === "" ? "" : user === "" ? host : t("nameFrom", user, host));
	}, [address.host, address.user, suggestName, t]);
	const stageManaged = () =>
		action.run(async (ctx) => {
			if (draft === undefined) return;
			const managed = await draft.stageManagedKey(ctx);
			setSignIn((now) => ({ ...now, managed }));
		});
	// Pi's key is the first choice: made at once, so its public key shows before the host exists.
	const ready = draft !== undefined;
	// biome-ignore lint/correctness/useExhaustiveDependencies: staged once, when the person's draft is held.
	useEffect(() => {
		if (ready) stageManaged();
	}, [ready]);
	const test = (keys: readonly string[], withSignIn: boolean) =>
		action.run(async (ctx) => {
			if (draft === undefined || checked === undefined) return;
			const prepared = withSignIn && signInComplete(signIn) ? await readySignIn(signIn, draft, ctx) : undefined;
			if (prepared !== undefined) setSignIn(prepared.draft);
			const args: TestArgs = {
				address: checked,
				hostKeys: [...keys],
				...(prepared === undefined ? {} : { signIn: prepared.choice }),
				...(prepared?.install === undefined ? {} : { install: prepared.install }),
			};
			setCurrent(await draft.test(args, ctx));
		});
	const changed = () => setCurrent(undefined);
	const passed = shown !== undefined && shown.status === "passed" && stepPassed(shown, "pi");
	const failed = shown !== undefined && shown.status === "failed";
	const make = () =>
		action.run(async (ctx) => {
			if (draft === undefined || checked === undefined) return;
			const ready = await readySignIn(signIn, draft, ctx);
			setSignIn(ready.draft);
			onReady({ address: checked, hostKeys: [...trusted], signIn: ready.choice });
		});
	return (
		<Stack data-ssh-make gap="medium">
			{name}
			<AddressFields
				onChange={(next) => {
					// A new host or port has other keys: what was trusted for the old one doesn't carry over.
					if (next.host !== address.host || next.port !== address.port) setTrusted([]);
					setAddress(next);
					changed();
				}}
				onSettled={() => {
					if (checked !== undefined && trusted.length === 0) test([], false);
				}}
				value={address}
			/>
			<SignInFields
				onChange={(next) => {
					setSignIn(next);
					changed();
				}}
				onManaged={stageManaged}
				value={signIn}
			/>
			<Stack direction="row" gap="small" wrap="wrap">
				<Button
					data-ssh-test-run
					disabled={checked === undefined || !signInComplete(signIn) || action.pending || draft === undefined}
					hierarchy={passed ? "secondary" : "primary"}
					onClick={() => test(trusted, true)}
				>
					{action.pending ? t("testing") : t("test")}
				</Button>
				<Button data-ssh-make-go disabled={!passed || blocked || action.pending} onClick={make}>
					{submit}
				</Button>
			</Stack>
			{shown === undefined ? null : (
				<TestPanel
					onTrust={(keys) => {
						setTrusted(keys);
						test(keys, true);
					}}
					run={shown}
				/>
			)}
			{failed ? (
				<Stack align="start" gap="xxSmall">
					<Text>{t("saveAnywayHint")}</Text>
					<Button
						data-ssh-save-anyway
						disabled={blocked || action.pending || !signInComplete(signIn)}
						hierarchy="secondary"
						onClick={make}
					>
						{t("saveAnyway")}
					</Button>
				</Stack>
			) : null}
			{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
		</Stack>
	);
}

/** Whether `run`'s step `name` passed. */
export function stepPassed(run: TestRun, name: TestRun["steps"][number]["step"]): boolean {
	return run.steps.some((step) => step.step === name && step.status === "passed");
}
