// Makes a prompt setting at the session with its own registered form, including copies of inherited instructions.

import { Button, Stack } from "@earendil-works/elanor-react";
import {
	type Context,
	type KindName,
	type ManagedRow,
	mayMake,
	type SessionId,
	type ThingId,
} from "@earendil-works/p4/v1";
import {
	ErrorLine,
	InputRow,
	locatedThing,
	type MakeState,
	RowList,
	RowNote,
	useAction,
	useFilePolicy,
	useLocate,
	useMessages,
	useRegistry,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { KindMake, ThingPages } from "@earendil-works/p4/v1/web/kit";
import { useLayoutEffect, useRef, useState } from "react";
import { messages } from "./messages.ts";

/** Makes the setting; for additive instructions, a successful copy replaces the inherited original here. */
export function KnowledgeMake({
	session,
	kind,
	title,
	overrides,
	copy,
	onMade,
}: {
	readonly session: SessionId;
	readonly kind: KindName;
	readonly title: string;
	readonly overrides: ThingId | undefined;
	readonly copy: boolean;
	readonly onMade: (thing: ThingId) => void;
}) {
	const { t } = useMessages(messages);
	const workspace = useWorkspace(session, ["makes"]);
	const pages = useRegistry(ThingPages);
	const sourceLocation = useLocate(
		overrides === undefined ? undefined : { kind: "thing", workspace: session, thing: overrides },
	);
	const source = locatedThing(sourceLocation);
	const policy = useFilePolicy(kind);
	const here = workspace.kind === "ready" ? workspace.held : undefined;
	const enabled = here !== undefined && mayMake(here.data.makes, { name: kind });
	const make = enabled ? here.can.make : undefined;
	const hide = here?.can.hide;
	const action = useAction(here);
	const [state, setState] = useState<MakeState<unknown>>({ kind: "waiting" });
	const [edited, setEdited] = useState<string>();
	const [made, setMade] = useState<ThingId>();
	const name = edited ?? (state.name || source?.name || title);
	const shown = useRef(false);
	useLayoutEffect(() => {
		shown.current = true;
		return () => {
			shown.current = false;
		};
	}, []);
	if (workspace.kind === "failed") return <ErrorLine text={workspace.error} />;
	if (sourceLocation.kind === "failed") return <ErrorLine text={sourceLocation.error} />;
	if (
		workspace.kind === "loading" ||
		pages === undefined ||
		(overrides !== undefined && sourceLocation.kind === "loading")
	) {
		return <RowNote>{t("loading")}</RowNote>;
	}
	const usable = source !== undefined && appliesFromAbove(source, kind);
	const locked = policy === "loading" || (policy?.seed === overrides && policy?.lock != null);
	const canCopy = copy && overrides !== undefined && usable && !locked && hide !== undefined;
	const finish = (create: (ctx: Context) => Promise<ThingId>) => {
		void action
			.run(async (ctx) => {
				const thing = made ?? (await create(ctx));
				if (canCopy) {
					// If this second write is refused, retry it with the copy already made.
					if (shown.current) setMade(thing);
					await hide.hideThing({ thing: overrides, shown: false }, ctx);
				}
				return thing;
			})
			.then((result) => {
				if (result.kind === "done" && shown.current) onMade(result.value);
			});
	};
	if (made !== undefined) {
		return (
			<>
				<ErrorLine text={action.error} />
				{canCopy ? (
					<Button disabled={action.pending} onClick={() => finish(async () => made)} pending={action.pending}>
						{t("hide")}
					</Button>
				) : null}
			</>
		);
	}
	if (
		make === undefined ||
		pages.get(kind)?.value.make === undefined ||
		(overrides !== undefined && !usable) ||
		(copy && !canCopy)
	) {
		return <RowNote>{t("notAvailable")}</RowNote>;
	}
	const ready = state.kind === "ready" && name.trim() !== "" && !action.pending;
	return (
		<form
			aria-busy={action.pending}
			data-loadout-knowledge-make=""
			onSubmit={(event) => {
				event.preventDefault();
				if (!ready) return;
				finish(async (ctx) => (await make.makeThing({ kind, name: name.trim(), input: state.input }, ctx)).thing);
			}}
		>
			<Stack align="stretch" gap="small">
				<RowList>
					<InputRow label={t("name")} onChange={setEdited} value={name} />
				</RowList>
				<KindMake
					blocked={action.pending}
					kind={kind}
					onState={setState}
					overrides={overrides}
					workspace={session}
				/>
				<ErrorLine text={action.error} />
				{state.kind === "missing" ? <RowNote>{state.line}</RowNote> : null}
				<Stack align="end">
					<Button disabled={!ready} pending={action.pending} type="submit">
						{t("make")}
					</Button>
				</Stack>
			</Stack>
		</form>
	);
}

/** Only a shown, readable inherited setting is used to initialize a local copy. */
function appliesFromAbove(row: ManagedRow, kind: KindName): boolean {
	return row.kind === kind && row.from !== null && row.available && row.letIn && !row.hidden && row.blocked === null;
}
