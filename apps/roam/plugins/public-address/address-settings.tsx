// The public address's Settings part: what its host names do, a row per host name (its ✎ opens a sheet changing it,
// its ✕ asks before removing it), a row adding one, then the host names other plugins allow (else that no other name is
// answered). Changing or removing the page's own host name warns that the page stops working. A reader sees the names
// and no controls. Last, for everyone, the sign-in plugin's "Sign in another device": a one-time link at the address
// set here, for whoever came to sign in from elsewhere (without this plugin's own offer of a host name, which leads
// here).

import { Button, Field, Form, IconButton, Input, Stack, Text } from "@earendil-works/elanor-react";
import { hostNameOf, withAbortSignal } from "@earendil-works/pi-roam/v1";
import {
	type Access,
	CloseIcon,
	ConfirmPopover,
	EditIcon,
	ErrorLine,
	InputRow,
	PublicIcon,
	RowHeading,
	RowList,
	RowNote,
	SheetFrame,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useNarrowViewport,
	useSheet,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { ManageSetting } from "@earendil-works/pi-roam/v1/web/harness";
import { SignInAnotherDevice } from "@earendil-works/pi-roam/v1/web/sign-in";
import { SettingsDetailSheet } from "@earendil-works/pi-roam/v1/web/things";
import { useEffect, useState } from "react";
import { InAddressSettings } from "./address-parts.tsx";
import type { PublicAddressKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** What the part reads: its registration's `read` (`web.tsx`). */
export const SETTINGS_READ = ["hosts", "others"] as const;

/** The public address's host names, changed in place where Edit is granted (and the part not shown read only). */
export function AddressSettings({
	held,
	readOnly,
}: ThingSettingsProps<typeof PublicAddressKind, typeof SETTINGS_READ>) {
	const { hosts, others } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const { t } = useMessages(messages);
	const [draft, setDraft] = useState("");
	const [problem, setProblem] = useState<string>();
	const sheet = useSheet();
	const [changing, setChanging] = useState<{ host: string; signal: AbortSignal }>();
	// A replacement must not become an addition if another writer removes the original.
	useEffect(() => {
		if (changing && (!edit || !hosts.includes(changing.host))) sheet.close();
	}, [changing, edit, hosts, sheet]);
	const here = window.location.host.toLowerCase();
	const add = async () => {
		if (edit === undefined || action.pending || draft.trim() === "") return;
		const host = hostNameOf(draft);
		if (host === undefined) return setProblem(t("notHost"));
		if (hosts.includes(host)) return setProblem(t("already"));
		setProblem(undefined);
		const result = await action.run((ctx) => edit.change({ add: [host] }, ctx));
		if (result.kind === "done") setDraft((typed) => (typed === draft ? "" : typed));
	};
	return (
		<Stack align="stretch" gap="small" data-public-address="">
			<RowNote>{t("help")}</RowNote>
			<RowHeading>{t("hosts")}</RowHeading>
			{hosts.length === 0 ? <RowNote>{t("none")}</RowNote> : null}
			<RowList>
				{hosts.map((host) => (
					<ValueRow
						key={host}
						data={{ "data-public-address-host": host }}
						Icon={PublicIcon}
						label={host}
						description={host === here ? t("current") : undefined}
						control={
							edit === undefined ? undefined : (
								<Stack direction="row" gap="xxSmall">
									<IconButton
										aria-label={t("change", host)}
										data-public-address-change-open={host}
										onClick={() => {
											const abort = new AbortController();
											setChanging({ host, signal: abort.signal });
											sheet.open("change", {
												ended: () => {
													abort.abort();
													setChanging(undefined);
												},
											});
										}}
									>
										<EditIcon />
									</IconButton>
									<ConfirmPopover
										data={{ "data-public-address-remove": host }}
										trigger={
											<IconButton aria-label={t("remove", host)} semantic="negative">
												<CloseIcon />
											</IconButton>
										}
										title={t("removeTitle", host)}
										text={host === here ? t("removeHere") : t("removeText")}
										act={t("removeAct")}
										onConfirm={async (ctx) => {
											await edit.change({ remove: [host] }, ctx);
										}}
									/>
								</Stack>
							)
						}
					/>
				))}
				{edit === undefined ? null : (
					<InputRow
						data={{ "data-public-address-new": "" }}
						label={t("hostName")}
						placeholder="p4.example.com"
						value={draft}
						onChange={(value) => {
							setDraft(value);
							setProblem(undefined);
						}}
						onSubmit={() => void add()}
						end={
							<Button
								hierarchy="secondary"
								disabled={draft.trim() === ""}
								pending={action.pending}
								onClick={() => void add()}
							>
								{t("add")}
							</Button>
						}
					/>
				)}
			</RowList>
			<ErrorLine text={problem ?? action.error} />
			<RowNote>{others.length === 0 ? t("onlyLocal") : t("others", others.join(", "))}</RowNote>
			<ManageSetting held={held} readOnly={readOnly} />
			<RowHeading>{t("signInElsewhere")}</RowHeading>
			{/* Its offer of a host name would lead here: these Settings leave it out. */}
			<InAddressSettings.Provider value={true}>
				<SignInAnotherDevice />
			</InAddressSettings.Provider>
			{edit && changing && sheet.isOpen("change") ? (
				<HostChange {...changing} edit={edit} hosts={hosts} here={changing.host === here} close={sheet.close} />
			) : null}
		</Stack>
	);
}

/** One confirmation form. Only Save or Enter sends the removal and addition, together. */
function HostChange({
	host,
	signal,
	edit,
	hosts,
	here,
	close,
}: {
	readonly host: string;
	readonly signal: AbortSignal;
	readonly edit: Access<typeof PublicAddressKind.contract, "edit">;
	readonly hosts: readonly string[];
	readonly here: boolean;
	readonly close: () => void;
}) {
	const { t } = useMessages(messages);
	const Frame = useNarrowViewport() ? SettingsDetailSheet : SheetFrame;
	const [draft, setDraft] = useState(host);
	const [problem, setProblem] = useState<string>();
	const action = useAction(edit);
	const next = hostNameOf(draft);
	const unchanged = draft.trim() === "" || next === host;
	const save = async () => {
		if (unchanged || action.pending || signal.aborted || !hosts.includes(host)) return;
		if (next === undefined) return setProblem(t("notHost"));
		if (hosts.includes(next)) return setProblem(t("already"));
		setProblem(undefined);
		const result = await action.run((ctx) =>
			edit.change({ remove: [host], add: [next] }, withAbortSignal(signal, ctx)),
		);
		if (signal.aborted) return;
		if (result.kind === "failed") setProblem(result.error);
		if (result.kind === "done") close();
	};
	return (
		<Frame
			title={t("editTitle")}
			onClose={() => {
				if (!action.pending) close();
			}}
		>
			<Form data-public-address-change={host} onFormSubmit={() => void save()}>
				<Stack align="stretch" gap="medium">
					<Text>{t(here ? "editHere" : "editText")}</Text>
					<Field.Root name="host">
						<Field.Label>{t("hostName")}</Field.Label>
						<Input
							autoFocus
							data-public-address-changed=""
							autoComplete="off"
							autoCapitalize="none"
							spellCheck={false}
							readOnly={action.pending}
							value={draft}
							onChange={(event) => {
								setDraft(event.currentTarget.value);
								setProblem(undefined);
							}}
						/>
						<ErrorLine text={problem} />
					</Field.Root>
					<Stack align="end">
						<Stack direction="row" gap="small">
							<Button hierarchy="secondary" disabled={action.pending} onClick={close}>
								{t("cancel")}
							</Button>
							<Button
								type="submit"
								pending={action.pending}
								disabled={unchanged}
								semantic={here ? "negative" : undefined}
							>
								{t("save")}
							</Button>
						</Stack>
					</Stack>
				</Stack>
			</Form>
		</Frame>
	);
}
