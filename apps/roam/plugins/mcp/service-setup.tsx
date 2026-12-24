// The walkthrough to a service's sign-in with the person's own app (`services.ts`), as numbered rows above the fields:
// create the app, enter its client ID, then make or save the server and sign in. Every step stays where it is while
// the person works through them; only the last one's words follow what is left to press. A server kept from a config
// file gets its client ID there, so its third step is what to put in the file. The app's link opens the service with
// everything filled in; it can be copied, for whoever creates apps there. `ServiceSignIn`: the last step alone, for a
// server whose app is named.

import { Button, ButtonLink, CodeSnippet, CopyButton, Input, Stack, Text } from "@earendil-works/elanor-react";
import type { KeptFrom } from "@earendil-works/pi-roam/v1";
import { RowHeading, RowList, RowNote, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import { messages } from "./messages.ts";
import styles from "./service-setup.module.css";
import type { Service } from "./services.ts";

/** A Save to press before the sign-in: the form it submits, and whether it can be pressed now. */
export type SetupSave = {
	readonly kind: "save";
	readonly form: string;
	readonly pending: boolean;
	readonly disabled: boolean;
};

/** What is left at the end (see the file's head): to make the server, to save it, to edit its file, or the sign-in alone. */
export type SetupEnd =
	| { readonly kind: "make" }
	| SetupSave
	| { readonly kind: "file"; readonly kept: KeptFrom }
	| { readonly kind: "signIn" };

/** The client ID as typed. */
export type ClientIdField = { readonly value: string; readonly onChange: (clientId: string) => void };

/** What a config file's entry gets for the person's own app. */
const FILE_ENTRY = '"oauth": {\n  "clientId": "YOUR_CLIENT_ID"\n}';

/** The whole walkthrough: see the file's head. `clientId`: its field (none for a server kept from a file). */
export function ServiceSetup({
	service,
	end,
	clientId,
}: {
	readonly service: Service;
	readonly end: SetupEnd;
	readonly clientId?: ClientIdField;
}) {
	const { t } = useMessages(messages);
	const { name, texts, createUrl } = service;
	return (
		<div data-mcp-setup={end.kind}>
			<RowHeading>{t("setupTitle", name)}</RowHeading>
			<RowNote>{t(texts.why)}</RowNote>
			<RowList>
				<Step n={1}>
					<Text>{t(texts.createStep)}</Text>
					<Stack align="center" direction="row" gap="xSmall" wrap="wrap">
						<ButtonLink
							data-mcp-setup-create=""
							hierarchy="primary"
							href={createUrl}
							rel="noreferrer noopener"
							target="_blank"
						>
							{t(texts.create)}
						</ButtonLink>
						<CopyButton copiedLabel={t("copied")} data-mcp-setup-copy="" value={createUrl}>
							{t("setupCopyLink")}
						</CopyButton>
					</Stack>
				</Step>
				<Step n={2}>
					<Text>{t(texts.clientIdStep)}</Text>
					{clientId === undefined ? null : (
						<Input
							aria-label={t("clientId")}
							autoComplete="off"
							data-mcp-client-id=""
							form={end.kind === "save" ? end.form : undefined}
							onChange={(event) => clientId.onChange(event.currentTarget.value)}
							placeholder={t("clientId")}
							value={clientId.value}
						/>
					)}
				</Step>
				{end.kind === "file" ? (
					<Step n={3}>
						<Text>{t(end.kept.layer === "admin" ? "setupFileAdmin" : "setupFile", end.kept.file)}</Text>
						<CodeSnippet data-mcp-setup-file="">{FILE_ENTRY}</CodeSnippet>
						<CopyButton copiedLabel={t("copied")} density="compact" value={FILE_ENTRY}>
							{t("setupCopyLines")}
						</CopyButton>
					</Step>
				) : null}
				<Step n={end.kind === "file" ? 4 : 3}>
					<SignInWords end={end} service={service} />
				</Step>
			</RowList>
			<RowNote data={{ "data-mcp-setup-access": "" }}>{t(texts.access)}</RowNote>
		</div>
	);
}

/** The sign-in to come for a server whose app is named (`end`: after a Save, or at once), with what it gives. */
export function ServiceSignIn({
	service,
	end,
}: {
	readonly service: Service;
	readonly end: Extract<SetupEnd, { readonly kind: "save" | "signIn" }>;
}) {
	const { t } = useMessages(messages);
	return (
		<div data-mcp-setup={end.kind}>
			<RowHeading>{t("setupSignInTitle", service.name)}</RowHeading>
			<RowNote>
				<Stack align="start" gap="xSmall">
					<SignInWords end={end} service={service} />
				</Stack>
			</RowNote>
			<RowNote data={{ "data-mcp-setup-access": "" }}>{t(service.texts.access)}</RowNote>
		</div>
	);
}

/** The last step: what to press first (`end`), and the sign-in. */
function SignInWords({ service, end }: { readonly service: Service; readonly end: SetupEnd }) {
	const { t } = useMessages(messages);
	const press = end.kind === "make" ? `${t("setupMake")} ` : end.kind === "save" ? `${t("setupSave")} ` : "";
	return (
		<>
			<Text>{`${press}${t(service.texts.signInStep)}`}</Text>
			{end.kind === "save" ? (
				<Button data-mcp-setup-save="" disabled={end.disabled} form={end.form} pending={end.pending} type="submit">
					{t("save")}
				</Button>
			) : null}
		</>
	);
}

/** Step `n`: its number, then its words with what to press under them. */
function Step({ n, children }: { readonly n: number; readonly children: ReactNode }) {
	return (
		<li className={styles.step} data-mcp-setup-step={n}>
			<span className={styles.number}>{n}</span>
			<Stack align="start" gap="xSmall">
				{children}
			</Stack>
		</li>
	);
}
