// The SSH host's make form, as rows under the make step's frame (`MakeProps`): the address (Host, Port, User), the
// sign-in, then Test connection, its steps shown live; the frame's name follows `user@host` until the person edits it
// (`MakeState.name`). Leaving Host or Port starts the host-key check by itself; a new key waits for the person's Trust,
// which tests again with it. Of tests that overlap, only the one started last shows, and none once a field changed. The
// frame's Make is held until a test passed, or, when the test failed (a host offline now), until the person chose Save
// anyway (not offered while Pi's key is to be installed with a password: only a test installs it). Secrets reach the
// server only as `SshDraft` stages them (at a test, or at Save anyway): the make's input carries their handles. A
// draft refused or failed says so, and holds Make. While the frame makes the host the fields are frozen. One column,
// desktop and phone alike.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	type Hold,
	type MakeProps,
	type MakeState,
	useAction,
	useHeld,
	useMakeState,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { type AddressDraft, AddressFields, addressOf, NO_ADDRESS } from "./address-fields.tsx";
import type { SignInChoice, SshAddress, SshHostInput } from "./contract.ts";
import { messages } from "./messages.ts";
import { SshDraft, type TestArgs } from "./own.ts";
import { freshSignIn, readySignIn, SignInFields, signInComplete } from "./sign-in-fields.tsx";
import { TestPanel } from "./test-panel.tsx";

/** The form: see the file's head. */
export function SshHostMake({ workspace, onState, blocked }: MakeProps<SshHostInput>) {
	const { t } = useMessages(messages);
	const drafting = useHeld(SshDraft, { workspace, machine: "" }, DRAFT);
	const draft = drafting.kind === "ready" ? drafting.held : undefined;
	// One per act, so each says its own: staging Pi's key, a test, Save anyway.
	const staging = useAction(draft);
	const testing = useAction(draft);
	const saving = useAction(draft);
	// One act at a time: a test and Save anyway stage the sign-in typed, which a staging under way is still making. While
	// the frame makes the host (`blocked`), nothing changes what it was handed.
	const busy = staging.pending || testing.pending || saving.pending;
	const frozen = busy || blocked;
	const [address, setAddress] = useState<AddressDraft>(NO_ADDRESS);
	const [signIn, setSignIn] = useState(() => freshSignIn("managed"));
	const [trusted, setTrusted] = useState<readonly string[]>([]);
	// The run this form started, while nothing it tested has changed since (the person's last run may be another tab's),
	// and the sign-in it staged for it.
	const [current, setCurrent] = useState<{ readonly run: string; readonly signIn?: SignInChoice } | undefined>(
		undefined,
	);
	// The sign-in staged by Save anyway, while nothing changed and no test ran since.
	const [anyway, setAnyway] = useState<SignInChoice | undefined>(undefined);
	// Taken by each test and Save anyway the form starts and by each change: only the newest, with nothing changed since,
	// may land. Tests overlap (the fields' own check, Test, Trust on an earlier run's panel) and their answers may come
	// in any order: an older one landing last would leave the panel on a run the server already replaced, or choose a
	// sign-in for an address edited since.
	const newest = useRef(0);
	// The address the fields' own check last ran for.
	const settled = useRef<SshAddress | undefined>(undefined);
	const run = draft?.data.run;
	const shown = run !== null && run !== undefined && run.run === current?.run ? run : undefined;
	// One object per address: the frame is told again only when it changes.
	const checked = useMemo(() => addressOf(address), [address]);
	const host = address.host.trim();
	const user = address.user.trim();
	// The name proposed to the frame: the host, with its user.
	const name = host === "" ? "" : user === "" ? host : t("nameFrom", user, host);
	const stageManaged = () =>
		staging.run(async (ctx) => {
			if (draft === undefined) return;
			const managed = await draft.plain.stageManagedKey(ctx);
			// A key staged already stays: the person may have added it to the host.
			setSignIn((now) => (now.managed === undefined ? { ...now, managed } : now));
		});
	// Pi's key is the first choice: made once the draft is held, so its public key shows before the host exists. The
	// draft hands out the key it staged already, so a hold that comes back (after a failure) shows the same key.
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
			// A new test replaces what the last one decided: its run and a Save anyway chosen on it.
			setCurrent(undefined);
			setAnyway(undefined);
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
	// Passed: every step through Pi on the host, with the sign-in this form staged for it.
	const passed = shown?.status === "passed";
	const failed = shown?.status === "failed";
	// Pi's key installed with a password: only a test does it, so Save anyway can't promise it.
	const installs = signIn.method === "managed" && signIn.install;
	const saveAnyway = () =>
		saving.run(async (ctx) => {
			if (draft === undefined) return;
			const ticket = ++newest.current;
			const staged = await readySignIn(signIn, draft.plain, ctx);
			// A field changed while it was staged: the choice was for what is gone.
			if (ticket !== newest.current) return;
			setSignIn(staged.draft);
			setAnyway(staged.choice);
		});
	const chosen = passed ? current?.signIn : anyway;
	useMakeState(onState, (): MakeState<SshHostInput> => {
		switch (drafting.kind) {
			case "loading":
				return { kind: "waiting", name };
			case "unavailable":
				return { kind: "missing", line: drafting.why ?? t("draftUnavailable"), name };
			case "failed":
				return { kind: "missing", line: drafting.error, name };
			case "ready":
				if (checked !== undefined && chosen !== undefined)
					return { kind: "ready", input: { address: checked, hostKeys: [...trusted], signIn: chosen }, name };
				return busy ? { kind: "waiting", name } : { kind: "missing", line: t("testFirst"), name };
		}
	}, [drafting, checked, chosen, trusted, busy, t, name]);
	return (
		<Stack data-ssh-make gap="medium">
			<AddressFields
				disabled={blocked}
				onChange={(next) => {
					// A new host or port has other keys: what was trusted for the old one doesn't carry over.
					if (next.host !== address.host || next.port !== address.port) setTrusted([]);
					setAddress(next);
					changed();
				}}
				onSettled={() => {
					// Once per address: leaving Port for a button after Host checked it starts no second check.
					if (checked === undefined || trusted.length > 0 || frozen || settled.current === checked) return;
					settled.current = checked;
					test([], false);
				}}
				value={address}
			/>
			<SignInFields
				disabled={blocked}
				onChange={(next) => {
					setSignIn(next);
					changed();
				}}
				onManaged={stageManaged}
				value={signIn}
			/>
			<ErrorLine text={staging.error} />
			<DraftLine drafting={drafting} />
			<Stack direction="row" gap="small" wrap="wrap">
				<Button
					data-ssh-test-run
					disabled={checked === undefined || !signInComplete(signIn) || frozen || draft === undefined}
					hierarchy={passed ? "secondary" : "primary"}
					onClick={() => test(trusted, true)}
				>
					{testing.pending ? t("testing") : t("test")}
				</Button>
			</Stack>
			<ErrorLine text={testing.error} />
			{shown === undefined ? null : (
				<TestPanel
					disabled={frozen}
					onTrust={(keys) => {
						setTrusted(keys);
						test(keys, true);
					}}
					machine=""
					run={shown}
					workspace={workspace}
				/>
			)}
			{failed && anyway === undefined ? (
				installs ? (
					<Text data-ssh-install-at-test>{t("installAtTest")}</Text>
				) : (
					<Stack align="start" gap="xxSmall">
						<Text>{t("saveAnywayHint")}</Text>
						<Button
							data-ssh-save-anyway
							disabled={frozen || !signInComplete(signIn)}
							hierarchy="secondary"
							onClick={saveAnyway}
						>
							{t("saveAnyway")}
						</Button>
					</Stack>
				)
			) : null}
			<ErrorLine text={saving.error} />
		</Stack>
	);
}

/** What the person's test draft is read for: their last test's run (its rows: `TestPanel`). */
export const DRAFT = ["run"] as const;

/** Why the person's draft can't serve the form: refused (the host's words, else ours) or failed; nothing otherwise. */
export function DraftLine({ drafting }: { readonly drafting: Hold<typeof SshDraft, typeof DRAFT> }) {
	const { t } = useMessages(messages);
	switch (drafting.kind) {
		case "unavailable":
			return <ErrorLine text={drafting.why ?? t("draftUnavailable")} />;
		case "failed":
			return <ErrorLine text={drafting.error} />;
		case "loading":
		case "ready":
			return null;
	}
}
