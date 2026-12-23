// The form of the agents' sign-in ask (`McpSignInRequest`), in the asking conversation's card and the Inbox's sheet
// alike: the server held as the person where the agents reached it, only while the person may answer (a settled
// request's card holds no live server, so no connection), its Sign in row in place while it asks for a sign-in
// (`asksSignIn`, as its Settings decide), or the way to its Settings while its service still needs the person's own app
// (`services.ts`). A sign-in here answers the request once the server connects. A server already
// connected (signed in from its Settings, or reached somewhere that needs none) offers Done. One the person may not
// sign in to (no Edit there, no web address, a sign-in source's) says so, leaving Decline. A reply that fails says so
// above the buttons. The request grants nothing: the sign-in goes through the server's own Edit, admitted as for its
// Settings. The description names the server through the target names, holding nothing live.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import type { Context, Static } from "@earendil-works/pi-roam/v1";
import type { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import {
	type Access,
	ErrorLine,
	type RequestFormProps,
	RowList,
	useLinks,
	useMessages,
	useTargetNames,
	useThing,
	useWatch,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { type McpServerId, McpServerKind, type McpStatus } from "./contract.ts";
import { messages } from "./messages.ts";
import { asksSignIn, MCP_FLOW, needsApp } from "./own.ts";
import { serviceOf } from "./services.ts";
import type { McpSignInRequest } from "./sign-in-request.ts";
import { SignInRow } from "./sign-in-row.tsx";

/** The form's props: the request's input and its empty answer. */
type Props = RequestFormProps<Static<typeof McpSignInRequest.input>, Static<typeof McpSignInRequest.answer>>;

/** What the form reads of the server: its name. */
const NAME = ["name"] as const;

/** The request's line in the card, the Inbox row and the sheet: "Sign in to <server>". */
export function McpSignInDescription({ input }: Pick<Props, "input">) {
	const { t } = useMessages(messages);
	const things = useMemo(() => [input.server], [input.server]);
	const names = useTargetNames({ things, at: input.workspace });
	return t("signInRequestTitle", names.things.get(input.server)?.name ?? "");
}

/** The form: see the file's head. */
export function McpSignInForm(form: Props) {
	const { input, canAnswer, refreshing } = form;
	const answering = canAnswer || refreshing;
	const hold = useThing(McpServerKind, input.workspace, answering ? input.server : undefined, NAME);
	// Read on every path: the hold follows the name for the Sign in row.
	const name = hold.kind === "ready" ? hold.held.data.name : "";
	// Nothing to do for someone who may not answer; a reread keeps a running sign-in mounted, hidden.
	if (!answering || hold.kind === "loading") return null;
	return (
		<div hidden={refreshing} inert={refreshing || form.pending} data-mcp-sign-in-request="">
			{hold.kind === "failed" ? (
				<Replies form={form}>
					<ErrorLine text={hold.error} />
				</Replies>
			) : hold.kind === "unavailable" || hold.held.can.edit === undefined ? (
				<Unavailable form={form} />
			) : (
				<SignInStep edit={hold.held.can.edit} form={form} name={name} server={input.server} />
			)}
		</div>
	);
}

/** The server as Edit gives it. */
type Edit = Access<typeof McpServerKind.contract, "edit">;

/** The server's Sign in row, connection status or Done, as the connection changes. */
function SignInStep({
	server,
	name,
	edit,
	form,
}: {
	readonly server: McpServerId;
	readonly name: string;
	readonly edit: Edit;
	readonly form: Props;
}) {
	const { t } = useMessages(messages);
	const status = useWatch(edit.status);
	const transport = useWatch(edit.transport);
	const source = useWatch(edit.source);
	const { answer, canAnswer, pending, refreshing } = form;
	const url = transport?.kind === "http" && source === null ? transport.url : undefined;
	const [kept, setKept] = useState<{ url: string; challenge: McpStatus }>();
	const start = useCallback((method: string, context: Context) => edit.startSignIn({ method }, context), [edit]);
	const finish = useCallback(
		async (attempt: AttemptId, context: Context) => {
			if (url === undefined || status?.kind !== "signIn") return;
			await edit.signIn({ attempt }, context);
			setKept({ url, challenge: status });
		},
		[edit, status, url],
	);
	// Keeping the credential starts a reconnect. The watch can still show the original challenge when signIn returns.
	// A new challenge, a failure or a change of address ends this attempt without answering.
	useEffect(() => {
		if (!kept) return;
		const connected = kept.url === url && status?.kind === "connected";
		if (kept.url === url && (status === kept.challenge || status?.kind === "connecting")) return;
		if (connected && refreshing) return;
		setKept(undefined);
		if (connected && canAnswer && !pending) void answer({});
	}, [kept, url, status, refreshing, canAnswer, pending, answer]);
	const links = useLinks();
	if (status === undefined || transport === undefined || source === undefined) return null;
	if (url === undefined) return <Unavailable form={form} />;
	const service = serviceOf(url);
	// No sign-in can work before the person's own app is named: its Settings walk through that.
	if (service !== undefined && transport !== null && needsApp(transport)) {
		const settings = { kind: "thing", workspace: form.input.workspace, thing: server } as const;
		return (
			<Replies form={form}>
				<Text data-mcp-setup-needed="">{t("setupNeeded", service.name)}</Text>
				<RowList>
					<ValueRow
						data={{ "data-mcp-setup-open": "" }}
						href={links.href(settings, { kind: "settings" })}
						label={t("setupOpen")}
					/>
				</RowList>
			</Replies>
		);
	}
	if (status.kind === "connected") {
		return (
			<Replies
				done={
					<Button data-mcp-sign-in-finish="" pending={form.pending} onClick={() => void answer({})}>
						{t("signInRequestFinish")}
					</Button>
				}
				form={form}
			>
				<Text data-mcp-sign-in-done="">{t("connected")}</Text>
			</Replies>
		);
	}
	if (!asksSignIn(status)) {
		return (
			<Replies form={form}>
				<Text data-mcp-status={status.kind}>{t(status.kind)}</Text>
			</Replies>
		);
	}
	return (
		<Replies form={form}>
			<SignInRow
				finish={finish}
				flow={MCP_FLOW}
				name={name}
				of={edit}
				ownApp={transport?.kind === "http" && transport.oauth !== undefined}
				signIn="ask"
				start={start}
				thing={server}
			/>
		</Replies>
	);
}

/** Why the person can't sign in here, and Decline. */
function Unavailable({ form }: { readonly form: Props }) {
	const { t } = useMessages(messages);
	return (
		<Replies form={form}>
			<Text data-mcp-sign-in-unavailable="">{t("signInRequestUnavailable")}</Text>
		</Replies>
	);
}

/** The sign-in step and any reply error, followed by the same action order as other requests. */
function Replies({
	form,
	done,
	children,
}: {
	readonly form: Props;
	readonly done?: ReactNode;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	return (
		<Stack align="stretch" gap={form.compact ? "small" : "medium"}>
			{children}
			{form.failed ? <ErrorLine text={t("signInRequestFailed")} /> : null}
			<Stack align="end">
				<Stack align="center" direction="row" gap="small" wrap="wrap">
					<Button disabled={form.pending} hierarchy="tertiary" onClick={() => void form.decline()}>
						{t("signInRequestDecline")}
					</Button>
					{done}
				</Stack>
			</Stack>
		</Stack>
	);
}
