// Consequential requests open the same full form from either the transcript or the Inbox.

import { Button, Notice, Stack, Text } from "@earendil-works/elanor-react";
import {
	checkValue,
	epochNow,
	epochPlus,
	type JsonValue,
	type KindName,
	NAME_MAX,
	NO_KIND,
	NO_TIME,
	PI_WORKSPACE,
	RUNGS,
	type Static,
	ThingKindsView,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	InputRow,
	type MakeState,
	PickRow,
	type RequestFormProps,
	RowList,
	useHeld,
	useMessages,
	useMessageText,
	useNames,
	useRegistry,
	useRolePlaces,
} from "@earendil-works/pi-roam/v1/web";
import { SignInResume } from "@earendil-works/pi-roam/v1/web/auth";
import {
	type AskElevation,
	type AskRole,
	headingOf,
	InterfaceHeadings,
	KindMake,
	ThingPages,
	type ThingRequestAnswer,
	type ThingRequestForm,
} from "@earendil-works/pi-roam/v1/web/kit";
import { type ReactNode, useState } from "react";
import type { Offer } from "./add-offers.ts";
import { OffersHold } from "./offers-hold.tsx";
import { page, RUNG_WORD } from "./page-messages.ts";
import { RequestActions, ResponseError } from "./request-card.tsx";

type RoleProps = RequestFormProps<Static<typeof AskRole.input>, Static<typeof AskRole.answer>>;
type ElevationProps = RequestFormProps<Static<typeof AskElevation.input>, Static<typeof AskElevation.answer>>;
type MakeProps = RequestFormProps<Static<typeof ThingRequestForm.input>, ThingRequestAnswer>;

function Review({
	form,
	label,
	children,
}: {
	form: RoleProps | ElevationProps | MakeProps;
	label: string;
	children: ReactNode;
}) {
	if (!form.canAnswer && !form.refreshing) return null;
	// The draft belongs to this open sheet. Keep the kind's own fields mounted while checking
	// permission again, but expose neither their contents nor their actions until the read succeeds.
	if (!form.compact) {
		return (
			<div hidden={form.refreshing} inert={form.refreshing || form.pending}>
				{children}
			</div>
		);
	}
	if (form.refreshing) return null;
	return (
		<>
			{form.failed && <ResponseError />}
			<RequestActions pending={form.pending} decline={form.decline}>
				<Button disabled={form.pending} onClick={form.openSheet}>
					{label}
				</Button>
			</RequestActions>
		</>
	);
}

export function RoleDescription({ input }: Pick<RoleProps, "input">) {
	const { t } = useMessages(page);
	return t("requestRoleTitle", t(RUNG_WORD[input.role]));
}

export function RoleForm(form: RoleProps) {
	const { t } = useMessages(page);
	return (
		<Review form={form} label={t("requestReviewRole")}>
			<RoleFields {...form} />
		</Review>
	);
}

function RoleFields({ session, workspace, input, pending, refreshing, failed, answer, decline }: RoleProps) {
	const { t } = useMessages(page);
	const [grant, setGrant] = useState({ workspace, role: input.role });
	const names = useNames();
	const places = useRolePlaces(PI_WORKSPACE, {});
	const rows = places.kind === "ready" ? places.rows : [];
	// Without transcript Read, only the requested workspace and its visible ancestors are known to be above the agent.
	const asked = rows.find((row) => row.workspace === workspace);
	const path = rows.find((row) => row.workspace === session)?.path.slice(0, -1) ?? asked?.path;
	const options = rows
		.filter((row) => row.role === "admin" && path?.some((part) => part.workspace === row.workspace))
		.sort(
			(a, b) =>
				Number(b.workspace === workspace) - Number(a.workspace === workspace) || b.path.length - a.path.length,
		)
		.map((row) => ({
			value: row.workspace,
			label: [...row.path.slice(1, -1).map((part) => part.name), names.place(row.kind, row.name)].join(" › "),
		}));
	const allowed = options.some((option) => option.value === grant.workspace);
	// PickRow's menu or phone sheet is mounted outside the hidden form.
	const blocked = pending || refreshing;
	return (
		<Stack align="stretch">
			<RowList>
				<PickRow
					label={t("requestWhere")}
					value={grant.workspace}
					options={options}
					onPick={blocked ? undefined : (workspace) => setGrant({ ...grant, workspace })}
				/>
				<PickRow
					label={t("roleLabel")}
					description={t("pickerAgentScope")}
					value={grant.role}
					options={RUNGS.map((value) => ({ value, label: t(RUNG_WORD[value]) }))}
					onPick={blocked ? undefined : (role) => setGrant({ ...grant, role })}
				/>
			</RowList>
			<Notice.Root live={false} semantic="warning">
				<Notice.Icon />
				<Notice.Title>{t("addAgentPrivate")}</Notice.Title>
			</Notice.Root>
			{places.kind !== "loading" && !allowed && <Text>{t("notAvailable")}</Text>}
			{failed && <ResponseError />}
			<RequestActions pending={pending} decline={decline}>
				<Button disabled={!allowed} pending={pending} onClick={() => void answer(grant)}>
					{t("requestGiveRole")}
				</Button>
			</RequestActions>
		</Stack>
	);
}

export function ElevationDescription() {
	const { t } = useMessages(page);
	return t("requestElevationTitle");
}

export function ElevationForm(form: ElevationProps) {
	const { t } = useMessages(page);
	return (
		<Review form={form} label={t("requestReviewElevation")}>
			<ElevationFields {...form} />
		</Review>
	);
}

/** When an elevation ends, as the form offers it: in a while (each a span), or when the approver takes it back. */
const ENDS = ["hour", "takeBack", "minutes", "hours", "day", "week"] as const;
type End = (typeof ENDS)[number];
const MINUTE = 60_000;
const SPANS: Readonly<Record<Exclude<End, "takeBack">, number>> = {
	minutes: 15 * MINUTE,
	hour: 60 * MINUTE,
	hours: 4 * 60 * MINUTE,
	day: 24 * 60 * MINUTE,
	week: 7 * 24 * 60 * MINUTE,
};
const END_WORD = {
	hour: "requestElevationHour",
	takeBack: "requestElevationTakeBack",
	minutes: "requestElevationMinutes",
	hours: "requestElevationHours",
	day: "requestElevationDay",
	week: "requestElevationWeek",
} as const;

/** The end a renewal starts from: the one nearest how long the last elevation was given for (0: until taken back). */
function endFor(lasted: number): End {
	if (lasted === 0) return "takeBack";
	let nearest: Exclude<End, "takeBack"> = "hour";
	for (const end of Object.keys(SPANS) as Exclude<End, "takeBack">[])
		if (Math.abs(SPANS[end] - lasted) < Math.abs(SPANS[nearest] - lasted)) nearest = end;
	return nearest;
}

function ElevationFields({ session, workspace, input, pending, refreshing, failed, answer, decline }: ElevationProps) {
	const { t } = useMessages(page);
	const [picked, setWhere] = useState<WorkspaceId | undefined>(undefined);
	const [end, setEnd] = useState<End>(input.renewal === undefined ? "hour" : endFor(input.renewal.lasted));
	const names = useNames();
	const places = useRolePlaces(PI_WORKSPACE, {});
	const rows = places.kind === "ready" ? places.rows : [];
	// The places from the asked one down to the asking session (without transcript Read, the asked one alone).
	const asked = rows.find((row) => row.workspace === workspace);
	const path = rows.find((row) => row.workspace === session)?.path ?? asked?.path;
	const from = path?.findIndex((part) => part.workspace === workspace) ?? -1;
	const options = rows
		.filter(
			(row) =>
				row.role === "admin" && from >= 0 && path!.slice(from).some((part) => part.workspace === row.workspace),
		)
		.sort(
			(a, b) =>
				Number(b.workspace === workspace) - Number(a.workspace === workspace) || a.path.length - b.path.length,
		)
		.map((row) => ({
			value: row.workspace,
			label: [...row.path.slice(1, -1).map((part) => part.name), names.place(row.kind, row.name)].join(" › "),
		}));
	// A renewal starts from the last approval's place where it is one of the places offered, else the asked one.
	const renewed = input.renewal?.workspace;
	const where =
		picked ?? (renewed !== undefined && options.some((option) => option.value === renewed) ? renewed : workspace);
	const allowed = options.some((option) => option.value === where);
	// PickRow's menu or phone sheet is mounted outside the hidden form.
	const blocked = pending || refreshing;
	const lasted = input.renewal?.lasted;
	const approve = () =>
		void answer({ workspace: where, until: end === "takeBack" ? NO_TIME : epochPlus(epochNow(), SPANS[end]) });
	return (
		<Stack align="stretch">
			{lasted !== undefined && (
				<Text data-elevation-renewal="">
					{t(
						"requestElevationRenewal",
						lasted === 0
							? t("requestElevationLastedTakeBack")
							: t("requestElevationLastedFor", Math.max(1, Math.round(lasted / MINUTE))),
					)}
				</Text>
			)}
			<RowList>
				<PickRow
					label={t("requestWhere")}
					value={where}
					options={options}
					onPick={blocked ? undefined : setWhere}
				/>
				<PickRow
					label={t("requestElevationEnds")}
					value={end}
					options={ENDS.map((value) => ({ value, label: t(END_WORD[value]) }))}
					onPick={blocked ? undefined : setEnd}
					data={{ "data-elevation-ends": "" }}
				/>
			</RowList>
			{/* Admin in their own session closes nothing: only a place above it makes the session Private. */}
			{where !== session && (
				<Notice.Root live={false} semantic="warning">
					<Notice.Icon />
					<Notice.Title>{t("addAgentPrivate")}</Notice.Title>
				</Notice.Root>
			)}
			{places.kind !== "loading" && !allowed && <Text>{t("notAvailable")}</Text>}
			{failed && <ResponseError />}
			<RequestActions pending={pending} decline={decline}>
				<Button disabled={!allowed} pending={pending} onClick={approve}>
					{t("requestApprove")}
				</Button>
			</RequestActions>
		</Stack>
	);
}

export function MakeDescription({ input }: Pick<MakeProps, "input">) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const pages = useRegistry(ThingPages);
	const headings = useRegistry(InterfaceHeadings);
	const interfaces = useHeld(ThingKindsView, input.category === "interface" ? {} : undefined, ["interfaces"]);
	const owner = interfaces.kind === "ready" ? interfaces.held.data.interfaces[input.kind]?.plugin : undefined;
	const title =
		input.category === "kind"
			? pages?.get(input.kind)?.value.title
			: headings && headingOf(headings, input.kind, owner)?.title;
	return t("requestMakeTitle", title === undefined ? "" : text(title).trim());
}

export function MakeForm(form: MakeProps) {
	const { t } = useMessages(page);
	return (
		<Review form={form} label={t("requestReviewMake")}>
			<MakeTarget {...form} />
		</Review>
	);
}

type MakeOffer = Pick<Offer, "kind" | "title" | "overrides"> & { readonly hasForm: boolean };

function MakeTarget(form: MakeProps) {
	const { t } = useMessages(page);
	const pages = useRegistry(ThingPages);
	const names = useNames();
	const [selected, select] = useState<KindName>();
	const { input, pending, workspace } = form;
	return (
		<OffersHold workspace={workspace} kind={undefined}>
			{(offers) => {
				const choices = offers?.flatMap((offer): MakeOffer[] => {
					const target = input.category === "kind" ? offer.kind : offer.implements;
					if (offer.makes !== "thing" || target !== input.kind) return [];
					// Only offer a name-only Make when the kind explicitly accepts an empty input.
					const kind = pages?.get(offer.kind)?.value;
					if (!kind || (!kind.make && checkValue(kind.info.input, {}) !== undefined)) return [];
					return [{ ...offer, title: names.kind(offer.kind), hasForm: kind.make !== undefined }];
				});
				const chosen = input.category === "kind" ? choices?.[0] : choices?.find((offer) => offer.kind === selected);
				return (
					<Stack align="stretch">
						{input.category === "interface" && choices && choices.length > 0 && (
							<RowList>
								<PickRow
									label={t("requestKind")}
									options={choices.map(({ kind, title }) => ({ value: kind, label: title }))}
									value={chosen?.kind ?? NO_KIND}
									onPick={pending || form.refreshing ? undefined : select}
								/>
							</RowList>
						)}
						{choices?.length === 0 && <Text>{t("notAvailable")}</Text>}
						{chosen ? (
							<MakeFields key={chosen.kind} form={form} offer={chosen} />
						) : (
							<RequestActions pending={pending} decline={form.decline}>
								<Button disabled>{t("make")}</Button>
							</RequestActions>
						)}
					</Stack>
				);
			}}
		</OffersHold>
	);
}

function MakeFields({ form, offer }: { form: MakeProps; offer: MakeOffer }) {
	const { t } = useMessages(page);
	const [state, setState] = useState<MakeState<unknown>>({ kind: "waiting" });
	const [edited, edit] = useState<string>();
	const name = edited ?? form.input.prefill?.name ?? (state.name || offer.title);
	const trimmed = name.trim();
	const nameError =
		trimmed === "" ? t("nameMissing") : trimmed.length > NAME_MAX ? t("nameTooLong", NAME_MAX) : undefined;
	const ready = nameError === undefined && (!offer.hasForm || state.kind === "ready");
	function make() {
		if (!ready || form.pending) return;
		// KindMake's input is opaque to the host. The server validates it with the chosen kind before committing.
		const input = offer.hasForm && state.kind === "ready" ? (state.input as JsonValue) : {};
		void form.answer({ kind: offer.kind, name: trimmed, input });
	}
	return (
		<>
			<RowList>
				<InputRow label={t("name")} value={name} onChange={edit} />
			</RowList>
			{offer.hasForm && (
				<SignInResume value="started-here">
					<KindMake
						blocked={form.pending || form.refreshing}
						kind={offer.kind}
						onState={setState}
						overrides={offer.overrides}
						prefill={form.input.prefill?.input}
						workspace={form.workspace}
					/>
				</SignInResume>
			)}
			{nameError ? <ErrorLine text={nameError} /> : state.kind === "missing" && <Text>{state.line}</Text>}
			{form.failed && <ResponseError />}
			<RequestActions pending={form.pending} decline={form.decline}>
				<Button disabled={!ready} pending={form.pending} onClick={make}>
					{t("make")}
				</Button>
			</RequestActions>
		</>
	);
}
