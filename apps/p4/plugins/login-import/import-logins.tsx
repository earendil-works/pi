// The owner's login import card (`ImportLogins`): "Look for logins" asks the server to read every machine in Pi
// (`LoginImport.find`); it answers rows naming where each API key was, never a key. The owner ticks the ones to use
// (the most authoritative key of each provider comes ticked); "Import selected" holds the picks as the owner's finished
// sign-ins (`hold`) and makes each login with its attempt, as the add dialog does after a sign-in. A provider Pi has a
// login of says so, offered nothing. Nothing for anyone else.

import { Button, Card, Checkbox, Heading, SelectionControlAndLabel, Stack, Text } from "@earendil-works/elanor-react";
import {
	BUILT_IN_MODEL_PROVIDERS,
	BUILT_IN_PROVIDERS,
	type KindName,
	ModelProviderV1,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	useAction,
	useHeld,
	useMachines,
	useMakeIn,
	useMe,
	useMessages,
	useThings,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { memo, useCallback, useMemo, useState } from "react";
import { type Found, type FoundRow, type FoundSource, LoginImport } from "./contract.ts";
import styles from "./import-logins.module.css";
import { messages } from "./messages.ts";

/** The card, for Pi's owner; nothing for anyone else or while Pi loads. */
export function ImportLoginsCard() {
	const me = useMe();
	const held = useWorkspace();
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	const pi = info?.present === true ? info.workspace : undefined;
	if (pi === undefined || me?.kind !== "person" || !me.owner) return null;
	return <ImportCard pi={pi} />;
}

/** What the last import did: how many logins it made, and whether what `find` read had gone first. */
type Outcome = { readonly made: number; readonly gone: boolean };

/** The card's contents for the owner of Pi `pi`. */
function ImportCard({ pi }: { readonly pi: WorkspaceId }) {
	const { t } = useMessages(messages);
	const action = useAction();
	const importer = useHeld(LoginImport, {});
	const makeIn = useMakeIn();
	const machines = useMachines(pi);
	const providers = useThings(pi, { kind: ModelProviderV1 });
	const [found, setFound] = useState<Found>();
	// The owner's changes to each row's tick (`tickedFirst` before them), by row.
	const [changed, setChanged] = useState<ReadonlyMap<string, boolean>>(new Map());
	const [outcome, setOutcome] = useState<Outcome>();
	const names = useMemo(() => new Map<ThingId, string>((machines ?? []).map((m) => [m.machine, m.name])), [machines]);
	const signedIn = useMemo(
		() => new Set<KindName>(providers.kind === "ready" ? providers.rows.map(({ kind }) => kind) : []),
		[providers],
	);
	const place = useCallback(
		(source: FoundSource) => {
			const machine = names.get(source.machine) ?? t("thisDevice");
			return source.kind === "env" ? t("fromEnv", source.variable, machine) : t("fromPi", machine);
		},
		[names, t],
	);
	const onTick = useCallback((row: string, ticked: boolean) => setChanged((now) => new Map(now).set(row, ticked)), []);
	const first = useMemo(() => tickedFirst(found?.rows ?? [], signedIn), [found, signedIn]);
	const tickedOf = (row: FoundRow) => changed.get(row.row) ?? first.has(row.row);
	const picked = (found?.rows ?? []).filter((row) => tickedOf(row) && !isSignedIn(row, signedIn));
	const look = () =>
		action.run(async (ctx) => {
			if (importer === undefined || machines === undefined) return;
			setOutcome(undefined);
			setChanged(new Map());
			setFound(await importer.find({ machines: machines.map(({ machine }) => machine) }, ctx));
		});
	const importPicked = () =>
		action.run(async (ctx) => {
			if (importer === undefined) return;
			const held = await importer.hold({ rows: picked.map(({ row }) => row) }, ctx);
			let made = 0;
			for (const result of held) {
				const row = picked.find((p) => p.row === result.row);
				const provider = row === undefined ? undefined : providerOf(row);
				if (result.kind === "refused" || row === undefined || provider === undefined) continue;
				const name = loginName(row, provider.name, picked, place);
				await makeIn(pi, provider.kind, { name, input: { attempt: result.attempt } }, ctx);
				made += 1;
			}
			setFound(undefined);
			setOutcome({ made, gone: held.some((result) => result.kind === "refused") });
		});
	return (
		<Card data-login-import="">
			<Stack gap="medium">
				<Heading level={2} size={4}>
					{t("title")}
				</Heading>
				<Text>{t("why")}</Text>
				{found === undefined ? null : found.rows.length === 0 ? (
					<Text data-login-import-nothing="">{t("nothing")}</Text>
				) : (
					<Stack className={styles.rows} gap="small">
						{found.rows.map((row) => (
							<FoundRowView
								already={isSignedIn(row, signedIn)}
								key={row.row}
								onTick={onTick}
								place={place}
								row={row}
								ticked={tickedOf(row)}
							/>
						))}
						{found.unreachable.length === 0 ? null : <Text>{t("unreachable", found.unreachable.length)}</Text>}
					</Stack>
				)}
				{outcome === undefined ? null : (
					<Text data-login-import-done="">{outcome.gone ? t("gone") : t("imported", outcome.made)}</Text>
				)}
				{action.error === undefined ? null : <Text data-login-import-error="">{action.error}</Text>}
				<Stack align="start" direction="row" gap="small">
					{found === undefined || found.rows.length === 0 ? (
						<Button data-login-import-look="" disabled={action.pending || machines === undefined} onClick={look}>
							{action.pending ? t("looking") : t("look")}
						</Button>
					) : (
						<Button
							data-login-import-go=""
							disabled={action.pending || picked.length === 0}
							onClick={importPicked}
						>
							{t("import")}
						</Button>
					)}
				</Stack>
			</Stack>
		</Card>
	);
}

/**
 * The rows ticked before the owner changes anything: per provider, its most authoritative key (the rows come in that
 * order) unless Pi has a login of it.
 */
function tickedFirst(rows: readonly FoundRow[], signedIn: ReadonlySet<KindName>): ReadonlySet<string> {
	const seen = new Set<string>();
	const ticked = new Set<string>();
	for (const row of rows) {
		if (providerOf(row) === undefined || isSignedIn(row, signedIn)) continue;
		if (seen.has(row.providerType)) continue;
		seen.add(row.providerType);
		ticked.add(row.row);
	}
	return ticked;
}

/** Whether Pi has a login of row `row`'s provider (`signedIn`: the kinds of Pi's logins). */
function isSignedIn(row: FoundRow, signedIn: ReadonlySet<KindName>): boolean {
	const kind = providerOf(row)?.kind.name;
	return kind !== undefined && signedIn.has(kind);
}

/**
 * The name of the login row `row` makes: its provider's (`name`), and where its key was first when another picked row
 * is of the same provider, so the two logins tell apart ("Anthropic · ANTHROPIC_API_KEY · build-box").
 */
function loginName(
	row: FoundRow,
	name: string,
	picked: readonly FoundRow[],
	place: (source: FoundSource) => string,
): string {
	const first = row.sources[0];
	const twin = picked.some((other) => other.row !== row.row && other.providerType === row.providerType);
	return twin && first !== undefined ? `${name} · ${place(first)}` : name;
}

/** One row: a tick, the provider, where its key was and its last characters. */
const FoundRowView = memo(function FoundRowView(props: {
	readonly row: FoundRow;
	readonly ticked: boolean;
	readonly already: boolean;
	readonly place: (source: FoundSource) => string;
	readonly onTick: (row: string, ticked: boolean) => void;
}) {
	const { t } = useMessages(messages);
	const { row, ticked, already, place, onTick } = props;
	const [first, ...also] = row.sources;
	return (
		<Stack data-login-import-row={row.providerType} gap="xSmall">
			<SelectionControlAndLabel
				control={
					<Checkbox.Root
						checked={ticked && !already}
						disabled={already}
						onCheckedChange={(next: boolean) => onTick(row.row, next)}
					>
						<Checkbox.Indicator />
					</Checkbox.Root>
				}
			>
				{providerOf(row)?.name ?? row.providerType}
			</SelectionControlAndLabel>
			<div className={styles.detail}>
				{already ? (
					<Text>{t("hasLogin")}</Text>
				) : first === undefined ? null : (
					<Text>{`${place(first)} · ${t("keyEnding", row.last4)}`}</Text>
				)}
				{also.length > 0 && !already ? (
					<Text className={styles.also}>{t("alsoIn", also.map(place).join(", "))}</Text>
				) : null}
			</div>
		</Stack>
	);
});

/** Row `row`'s provider: its kind and its name ("Anthropic"); none for a provider p4 has no built-in kind of. */
function providerOf(
	row: FoundRow,
): { readonly kind: (typeof BUILT_IN_MODEL_PROVIDERS)[number]; readonly name: string } | undefined {
	const index = BUILT_IN_PROVIDERS.findIndex(({ providerType }) => providerType === row.providerType);
	const kind = BUILT_IN_MODEL_PROVIDERS[index];
	const name = BUILT_IN_PROVIDERS[index]?.name;
	return kind === undefined || name === undefined ? undefined : { kind, name };
}
