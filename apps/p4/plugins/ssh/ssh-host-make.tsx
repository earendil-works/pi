// The SSH host's make form, as rows under the make step's frame (`MakeProps`): the address (Host, Port, User), the
// sign-in, then Test connection, its steps shown live; the frame's name follows `user@host` until the person edits it
// (`suggestName`). Leaving Host or Port starts the host-key check by itself; a new key waits for the person's Trust,
// which tests again with it. Of tests that overlap, only the one started last shows, and none once a field changed. The
// frame's Make is held until a test passed, or, when the test failed (a host offline now), until the person chose Save
// anyway. Secrets reach the server only as `SshDraft` stages them (at a test, or at Save anyway): the make's input
// carries their handles. One column, desktop and phone alike.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	type MakeProps,
	type MakeState,
	useAction,
	useHeld,
	useMakeState,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { type AddressDraft, AddressFields, addressOf, NO_ADDRESS } from "./address-fields.tsx";
import type { SignInChoice, SshHostInput } from "./contract.ts";
import { messages } from "./messages.ts";
import { SshDraft, type TestArgs, type TestRun } from "./own.ts";
import { freshSignIn, readySignIn, SignInFields, signInComplete } from "./sign-in-fields.tsx";
import { TestPanel } from "./test-panel.tsx";

/** The form: see the file's head. */
export function SshHostMake({ workspace, onState, suggestName }: MakeProps<SshHostInput>) {
	const { t } = useMessages(messages);
	const drafting = useHeld(SshDraft, { workspace }, RUN);
	const draft = drafting.kind === "ready" ? drafting.held : undefined;
	const run = draft?.data.run;
	// One per act, so each says its own: staging Pi's key, a test, Save anyway.
	const staging = useAction(draft);
	const testing = useAction(draft);
	const saving = useAction(draft);
	// One act at a time: a test and Save anyway stage the sign-in typed, which a staging under way is still making.
	const busy = staging.pending || testing.pending || saving.pending;
	const [address, setAddress] = useState<AddressDraft>(NO_ADDRESS);
	const [signIn, setSignIn] = useState(() => freshSignIn("managed"));
	const [trusted, setTrusted] = useState<readonly string[]>([]);
	// The run this form started, while nothing it tested has changed since (the person's last run may be another tab's),
	// and the sign-in it staged for it.
	const [current, setCurrent] = useState<{ readonly run: string; readonly signIn?: SignInChoice } | undefined>(
		undefined,
	);
	// The sign-in staged by Save anyway, while nothing changed since.
	const [anyway, setAnyway] = useState<SignInChoice | undefined>(undefined);
	// Taken by each test the form starts and by each change: only the newest test, with nothing changed since, may
	// become current. Tests overlap (the fields' own check, Test, Trust on an earlier run's panel) and their answers
	// may come in any order: an older one landing last would leave the panel on a run the server already replaced.
	const newest = useRef(0);
	const shown = run !== null && run !== undefined && run.run === current?.run ? run : undefined;
	// One object per address: the frame is told again only when it changes.
	const checked = useMemo(() => addressOf(address), [address]);
	useEffect(() => {
		const host = address.host.trim();
		const user = address.user.trim();
		suggestName(host === "" ? "" : user === "" ? host : t("nameFrom", user, host));
	}, [address.host, address.user, suggestName, t]);
	const stageManaged = () =>
		staging.run(async (ctx) => {
			if (draft === undefined) return;
			const managed = await draft.plain.stageManagedKey(ctx);
			// A key staged already stays: the person may have added it to the host.
			setSignIn((now) => (now.managed === undefined ? { ...now, managed } : now));
		});
	// Pi's key is the first choice: made once the draft is held, so its public key shows before the host exists. Once
	// per form: a draft hold that comes back (after a failure) keeps the key the person may have added to the host.
	const ready = draft !== undefined;
	const stagedFirst = useRef(false);
	const stageFirst = useEffectEvent(() => {
		if (stagedFirst.current) return;
		stagedFirst.current = true;
		stageManaged();
	});
	useEffect(() => {
		if (ready) stageFirst();
	}, [ready]);
	const test = (keys: readonly string[], withSignIn: boolean) =>
		testing.run(async (ctx) => {
			if (draft === undefined || checked === undefined) return;
			const ticket = ++newest.current;
			const prepared =
				withSignIn && signInComplete(signIn) ? await readySignIn(signIn, draft.plain, ctx) : undefined;
			// Overtaken (a newer test, a change) while its sign-in was staged: never sent, so the server's last test stays
			// the newest one's.
			if (ticket !== newest.current) return;
			if (prepared !== undefined) setSignIn(prepared.draft);
			const args: TestArgs = {
				address: checked,
				hostKeys: [...keys],
				...(prepared === undefined ? {} : { signIn: prepared.choice }),
				...(prepared?.install === undefined ? {} : { install: prepared.install }),
			};
			const started = await draft.plain.test(args, ctx);
			if (ticket !== newest.current) return;
			setCurrent(prepared === undefined ? { run: started } : { run: started, signIn: prepared.choice });
		});
	const changed = () => {
		newest.current++;
		setCurrent(undefined);
		setAnyway(undefined);
	};
	const passed = shown !== undefined && shown.status === "passed" && stepPassed(shown, "pi");
	const failed = shown !== undefined && shown.status === "failed";
	const saveAnyway = () =>
		saving.run(async (ctx) => {
			if (draft === undefined) return;
			const staged = await readySignIn(signIn, draft.plain, ctx);
			setSignIn(staged.draft);
			setAnyway(staged.choice);
		});
	const chosen = passed ? current?.signIn : anyway;
	useMakeState(
		onState,
		(): MakeState<SshHostInput> =>
			checked !== undefined && chosen !== undefined
				? { kind: "ready", input: { address: checked, hostKeys: [...trusted], signIn: chosen } }
				: busy
					? { kind: "waiting" }
					: { kind: "missing", line: t("testFirst") },
		[checked, chosen, trusted, busy, t],
	);
	return (
		<Stack data-ssh-make gap="medium">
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
			<ErrorLine text={staging.error} />
			<Stack direction="row" gap="small" wrap="wrap">
				<Button
					data-ssh-test-run
					disabled={checked === undefined || !signInComplete(signIn) || busy || draft === undefined}
					hierarchy={passed ? "secondary" : "primary"}
					onClick={() => test(trusted, true)}
				>
					{testing.pending ? t("testing") : t("test")}
				</Button>
			</Stack>
			<ErrorLine text={testing.error} />
			{shown === undefined ? null : (
				<TestPanel
					onTrust={(keys) => {
						setTrusted(keys);
						test(keys, true);
					}}
					run={shown}
				/>
			)}
			{failed && anyway === undefined ? (
				<Stack align="start" gap="xxSmall">
					<Text>{t("saveAnywayHint")}</Text>
					<Button
						data-ssh-save-anyway
						disabled={busy || !signInComplete(signIn)}
						hierarchy="secondary"
						onClick={saveAnyway}
					>
						{t("saveAnyway")}
					</Button>
				</Stack>
			) : null}
			<ErrorLine text={saving.error} />
		</Stack>
	);
}

/** What the person's test draft is read for: their last test's run. */
const RUN = ["run"] as const;

/** Whether `run`'s step `name` passed. */
export function stepPassed(run: TestRun, name: TestRun["steps"][number]["step"]): boolean {
	return run.steps.some((step) => step.step === name && step.status === "passed");
}
