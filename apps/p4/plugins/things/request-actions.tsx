// Consequential requests open the same full form from either the transcript or the Inbox.

import { Button, Notice, Stack, Text } from "@earendil-works/elanor-react";
import {
	type JsonValue,
	type KindName,
	NAME_MAX,
	NO_KIND,
	PI_WORKSPACE,
	RUNGS,
	type Static,
	ThingKindsView,
} from "@earendil-works/p4/v1";
import {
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
} from "@earendil-works/p4/v1/web";
import {
	type AskRole,
	headingOf,
	InterfaceHeadings,
	KindMake,
	ThingPages,
	type ThingRequestAnswer,
	type ThingRequestForm,
} from "@earendil-works/p4/v1/web/kit";
import { useState } from "react";
import type { Offer } from "./add-offers.ts";
import { OffersHold } from "./offers-hold.tsx";
import { page, RUNG_WORD } from "./page-messages.ts";
import { RequestActions, ResponseError } from "./request-card.tsx";

type RoleProps = RequestFormProps<Static<typeof AskRole.input>, Static<typeof AskRole.answer>>;
type MakeProps = RequestFormProps<Static<typeof ThingRequestForm.input>, ThingRequestAnswer>;

function Review({ form, label }: { form: RoleProps | MakeProps; label: string }) {
	return (
		<>
			{form.failed && <ResponseError />}
			{form.canAnswer && (
				<RequestActions pending={form.pending} decline={form.decline}>
					<Button disabled={form.pending} onClick={form.openSheet}>
						{label}
					</Button>
				</RequestActions>
			)}
		</>
	);
}

export function RoleForm(form: RoleProps) {
	const { t } = useMessages(page);
	if (form.compact) return <Review form={form} label={t("requestReviewRole")} />;
	return form.canAnswer ? <RoleFields {...form} /> : null;
}

function RoleFields({ session, workspace, input, pending, draft, setDraft, failed, answer, decline }: RoleProps) {
	const { t } = useMessages(page);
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
	const grant = draft ?? { workspace, role: input.role };
	const allowed = options.some((option) => option.value === grant.workspace);
	return (
		<Stack align="stretch">
			<RowList>
				<PickRow
					label={t("requestWhere")}
					value={grant.workspace}
					options={options}
					onPick={pending ? undefined : (workspace) => setDraft({ ...grant, workspace })}
				/>
				<PickRow
					label={t("roleLabel")}
					value={grant.role}
					options={RUNGS.map((value) => ({ value, label: t(RUNG_WORD[value]) }))}
					onPick={pending ? undefined : (role) => setDraft({ ...grant, role })}
				/>
			</RowList>
			<Text>{t("pickerAgentScope")}</Text>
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
	const [selected, select] = useState<KindName>();
	if (form.compact) return <Review form={form} label={t("requestReviewMake")} />;
	if (!form.canAnswer) return null;
	const { input, pending, workspace } = form;
	return (
		<OffersHold workspace={workspace} kind={undefined}>
			{(offers) => {
				const choices = offers?.filter(
					(offer) =>
						offer.makes === "thing" &&
						(input.category === "kind" ? offer.kind === input.kind : offer.implements === input.kind),
				);
				const chosen = input.category === "kind" ? choices?.[0] : choices?.find((offer) => offer.kind === selected);
				return (
					<Stack align="stretch">
						{input.category === "interface" && choices && choices.length > 0 && (
							<RowList>
								<PickRow
									label={t("requestKind")}
									options={choices.map((offer) => ({ value: offer.kind, label: offer.title }))}
									value={chosen?.kind ?? NO_KIND}
									onPick={pending ? undefined : select}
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

function MakeFields({ form, offer }: { form: MakeProps; offer: Offer }) {
	const { t } = useMessages(page);
	const pages = useRegistry(ThingPages);
	const hasForm = pages?.get(offer.kind)?.value.make !== undefined;
	const [state, setState] = useState<MakeState<unknown>>({ kind: "waiting" });
	const [edited, edit] = useState<string>();
	const name = edited ?? (state.name || offer.title);
	const ready =
		pages !== undefined &&
		name.trim() !== "" &&
		name.trim().length <= NAME_MAX &&
		(!hasForm || state.kind === "ready");
	function make() {
		if (!ready || form.pending) return;
		// KindMake's input is opaque to the host. The server validates it with the chosen kind before committing.
		const input = state.kind === "ready" ? (state.input as JsonValue) : {};
		void form.answer({ kind: offer.kind, name: name.trim(), input });
	}
	return (
		<>
			<RowList>
				<InputRow label={t("name")} value={name} onChange={edit} />
			</RowList>
			{hasForm && (
				<KindMake
					blocked={form.pending}
					kind={offer.kind}
					onState={setState}
					overrides={offer.overrides}
					workspace={form.workspace}
				/>
			)}
			{state.kind === "missing" && <Text>{state.line}</Text>}
			{form.failed && <ResponseError />}
			<RequestActions pending={form.pending} decline={form.decline}>
				<Button disabled={!ready} pending={form.pending} onClick={make}>
					{t("make")}
				</Button>
			</RequestActions>
		</>
	);
}
