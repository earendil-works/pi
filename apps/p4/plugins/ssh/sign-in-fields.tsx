// The SSH host's sign-in, chosen in plain words: a Password; Pi's key (its public key with a copy button and the
// command that adds it on the host, or "Install it with the password": Pi signs in once with a password and adds it);
// Paste a private key (OpenSSH or PEM, with an optional passphrase; once staged it is never shown again, only its type
// and fingerprint and Replace key); or this machine's SSH setup (owners only). Secrets go to the server only as
// `SshDraft` stages them, each under a one-time handle (`readySignIn`), never in a make's input or a method's argument.
// Shared by the Make form and Settings' Sign-in section.

import {
	Button,
	Checkbox,
	CodeSnippet,
	CopyButton,
	Field,
	Input,
	Radio,
	SelectionControlAndLabel,
	Stack,
	Text,
	TextArea,
} from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/p4/v1";
import { type PlainAccess, useMe, useMessages } from "@earendil-works/p4/v1/web";
import type { SignInChoice } from "./contract.ts";
import { messages } from "./messages.ts";
import type { SshDraft, TestArgs } from "./own.ts";

/** A staged key: its handle, public key, type and fingerprint. */
export type StagedKey = {
	readonly handle: string;
	readonly publicKey: string;
	readonly type: string;
	readonly fingerprint: string;
};

/** The sign-in methods, in the order they are offered. */
export type SignInMethod = "password" | "managed" | "pasted" | "system";

/** The sign-in as the fields hold it: what is typed, and what is staged already (its handle). */
export type SignInDraft = {
	readonly method: SignInMethod;
	readonly password: string;
	readonly passwordHandle: string | undefined;
	readonly managed: StagedKey | undefined;
	readonly install: boolean;
	readonly installPassword: string;
	readonly installHandle: string | undefined;
	readonly pasted: string;
	readonly passphrase: string;
	readonly pastedKey: StagedKey | undefined;
	readonly identityFile: string;
};

/** A sign-in with nothing typed, the method `method`. */
export function freshSignIn(method: SignInMethod): SignInDraft {
	return {
		method,
		password: "",
		passwordHandle: undefined,
		managed: undefined,
		install: false,
		installPassword: "",
		installHandle: undefined,
		pasted: "",
		passphrase: "",
		pastedKey: undefined,
		identityFile: "",
	};
}

/** Whether `draft` has what its method needs (a password typed or staged, a key pasted or staged). */
export function signInComplete(draft: SignInDraft): boolean {
	switch (draft.method) {
		case "password":
			return draft.passwordHandle !== undefined || draft.password !== "";
		case "managed":
			return (
				draft.managed !== undefined &&
				(!draft.install || draft.installHandle !== undefined || draft.installPassword !== "")
			);
		case "pasted":
			return draft.pastedKey !== undefined || draft.pasted.trim() !== "";
		case "system":
			return true;
	}
}

/**
 * Stages what `draft` typed through the person's `SshDraft` (`staging`): the choice a make or `setSignIn` hands over
 * (handles only), Pi's key to install first, and the draft with its handles (typed secrets cleared).
 */
export async function readySignIn(
	draft: SignInDraft,
	staging: PlainAccess<typeof SshDraft>,
	ctx: Context,
): Promise<{
	readonly choice: SignInChoice;
	readonly install: TestArgs["install"];
	readonly draft: SignInDraft;
}> {
	switch (draft.method) {
		case "password": {
			const handle =
				draft.passwordHandle ?? (await staging.stagePassword({ password: draft.password, use: "signIn" }, ctx));
			return {
				choice: { kind: "password", handle },
				install: undefined,
				draft: { ...draft, password: "", passwordHandle: handle },
			};
		}
		case "managed": {
			const managed = draft.managed ?? (await staging.stageManagedKey(ctx));
			const installHandle =
				!draft.install || draft.installPassword === ""
					? draft.installHandle
					: await staging.stagePassword({ password: draft.installPassword, use: "install" }, ctx);
			const install =
				draft.install && installHandle !== undefined ? { key: managed.handle, password: installHandle } : undefined;
			return {
				choice: { kind: "managed", handle: managed.handle },
				install,
				draft: { ...draft, managed, installPassword: "", installHandle },
			};
		}
		case "pasted": {
			const pastedKey =
				draft.pastedKey ??
				(await staging.stageKey(
					{ key: draft.pasted, ...(draft.passphrase === "" ? {} : { passphrase: draft.passphrase }) },
					ctx,
				));
			return {
				choice: { kind: "pasted", handle: pastedKey.handle },
				install: undefined,
				draft: { ...draft, pasted: "", passphrase: "", pastedKey },
			};
		}
		case "system": {
			const identityFile = draft.identityFile.trim();
			return {
				choice: identityFile === "" ? { kind: "system" } : { kind: "system", identityFile },
				install: undefined,
				draft,
			};
		}
	}
}

/** The sign-in methods everyone may choose. */
const METHODS: readonly SignInMethod[] = ["password", "managed", "pasted"];

/** The sign-in methods an owner may choose: also this machine's own setup. */
const OWNER_METHODS: readonly SignInMethod[] = ["password", "managed", "pasted", "system"];

/** The sign-in methods the person may choose, in the order they are offered. */
export function useSignInMethods(): readonly SignInMethod[] {
	const me = useMe();
	return me?.kind === "person" && me.owner ? OWNER_METHODS : METHODS;
}

/**
 * The fields: see the file's head. `onManaged` stages Pi's key when that method is chosen without one. A method the
 * person may not choose (this machine's setup, for no owner) shows none of its fields.
 */
export function SignInFields({
	value,
	onChange,
	onManaged,
	disabled,
}: {
	readonly value: SignInDraft;
	readonly onChange: (next: SignInDraft) => void;
	readonly onManaged: () => void;
	readonly disabled?: boolean;
}) {
	const { t } = useMessages(messages);
	const methods = useSignInMethods();
	const label: Record<SignInMethod, string> = {
		password: t("signInPassword"),
		managed: t("signInManaged"),
		pasted: t("signInPasted"),
		system: t("signInSystem"),
	};
	const choose = (method: SignInMethod) => {
		onChange({ ...value, method });
		if (method === "managed" && value.managed === undefined) onManaged();
	};
	return (
		<Stack data-ssh-sign-in={value.method} gap="small">
			<Radio.Group
				aria-label={t("signIn")}
				data-ssh-methods
				disabled={disabled}
				onValueChange={(next: unknown) => choose(next as SignInMethod)}
				value={value.method}
			>
				<Stack gap="xxSmall">
					{methods.map((method) => (
						<SelectionControlAndLabel
							control={
								<Radio.Root data-ssh-method={method} value={method}>
									<Radio.Indicator />
								</Radio.Root>
							}
							key={method}
						>
							{label[method]}
						</SelectionControlAndLabel>
					))}
				</Stack>
			</Radio.Group>
			{methods.includes(value.method) ? (
				<MethodFields disabled={disabled} onChange={onChange} value={value} />
			) : null}
		</Stack>
	);
}

/** The chosen method's own fields. */
function MethodFields({
	value,
	onChange,
	disabled,
}: {
	readonly value: SignInDraft;
	readonly onChange: (next: SignInDraft) => void;
	readonly disabled?: boolean;
}) {
	const { t } = useMessages(messages);
	switch (value.method) {
		case "password":
			return value.passwordHandle !== undefined ? (
				<Stack align="start" gap="xxSmall">
					<Text data-ssh-password-entered>{t("passwordEntered")}</Text>
					<Button
						data-ssh-password-replace
						disabled={disabled}
						hierarchy="tertiary"
						onClick={() => onChange({ ...value, passwordHandle: undefined })}
					>
						{t("replacePassword")}
					</Button>
				</Stack>
			) : (
				<Field.Root>
					<Field.Label>{t("password")}</Field.Label>
					<Input
						autoComplete="new-password"
						data-ssh-password
						disabled={disabled}
						onValueChange={(password: string) => onChange({ ...value, password })}
						type="password"
						value={value.password}
					/>
					<Field.Description>{t("passwordHint")}</Field.Description>
				</Field.Root>
			);
		case "managed":
			return (
				<Stack gap="small">
					{value.managed === undefined ? null : <PublicKey publicKey={value.managed.publicKey} />}
					<SelectionControlAndLabel
						control={
							<Checkbox.Root
								checked={value.install}
								data-ssh-install
								disabled={disabled}
								onCheckedChange={(install: boolean) => onChange({ ...value, install })}
							>
								<Checkbox.Indicator />
							</Checkbox.Root>
						}
					>
						{t("install")}
					</SelectionControlAndLabel>
					{value.install ? (
						<Field.Root>
							<Field.Label>{t("password")}</Field.Label>
							<Input
								autoComplete="off"
								data-ssh-install-password
								disabled={disabled}
								onValueChange={(installPassword: string) =>
									onChange({ ...value, installPassword, installHandle: undefined })
								}
								type="password"
								value={value.installPassword}
							/>
							<Field.Description>{t("installHint")}</Field.Description>
						</Field.Root>
					) : null}
				</Stack>
			);
		case "pasted":
			return value.pastedKey !== undefined ? (
				<Stack align="start" gap="xxSmall">
					<Text data-ssh-pasted-facts>{t("keyFacts", value.pastedKey.type, value.pastedKey.fingerprint)}</Text>
					<Button
						data-ssh-key-replace
						disabled={disabled}
						hierarchy="tertiary"
						onClick={() => onChange({ ...value, pastedKey: undefined })}
					>
						{t("replaceKey")}
					</Button>
				</Stack>
			) : (
				<Stack gap="small">
					<Field.Root>
						<Field.Label>{t("privateKey")}</Field.Label>
						<TextArea
							autoComplete="off"
							data-ssh-private-key
							disabled={disabled}
							onValueChange={(pasted: string) => onChange({ ...value, pasted })}
							rows={6}
							spellCheck={false}
							value={value.pasted}
						/>
						<Field.Description>{t("privateKeyHint")}</Field.Description>
					</Field.Root>
					<Field.Root>
						<Field.Label>{t("passphrase")}</Field.Label>
						<Input
							autoComplete="off"
							data-ssh-passphrase
							disabled={disabled}
							onValueChange={(passphrase: string) => onChange({ ...value, passphrase })}
							type="password"
							value={value.passphrase}
						/>
					</Field.Root>
				</Stack>
			);
		case "system":
			return (
				<Field.Root>
					<Field.Label>{t("identityFile")}</Field.Label>
					<Input
						autoComplete="off"
						data-ssh-identity-file
						disabled={disabled}
						onValueChange={(identityFile: string) => onChange({ ...value, identityFile })}
						value={value.identityFile}
					/>
					<Field.Description>{t("identityFileHint")}</Field.Description>
				</Field.Root>
			);
	}
}

/** Pi's key's public key with its copy button, and the command that adds it on the host. */
export function PublicKey({ publicKey }: { readonly publicKey: string }) {
	const { t } = useMessages(messages);
	const line = publicKey.trim();
	const command = `mkdir -p ~/.ssh && chmod 700 ~/.ssh && echo '${line}' >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys`;
	return (
		<Field.Root>
			<Field.Label>{t("publicKey")}</Field.Label>
			<Stack align="center" direction="row" gap="xSmall">
				<Text data-ssh-public-key>
					<code>{line}</code>
				</Text>
				<CopyButton aria-label={t("publicKey")} copiedLabel={t("copied")} value={line} />
			</Stack>
			<Field.Description>{t("publicKeyHint")}</Field.Description>
			<CodeSnippet data-ssh-install-command>{command}</CodeSnippet>
		</Field.Root>
	);
}
