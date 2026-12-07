// The owner's login import card (`ImportLogins`): "Look for logins" asks the server to read every machine in Pi
// (`LoginImport.find`); it answers rows naming where each key was, never a key. The owner ticks the ones to use (API
// keys ticked, subscriptions not, with their warning) and picks a row's key when several were found; "Import selected"
// holds the picks as the owner's finished sign-ins (`hold`) and makes each login with its attempt, as the add dialog
// does after a sign-in. A provider Pi has a login of says so, offered nothing. Nothing for anyone else.

import {
	Button,
	Card,
	Checkbox,
	Dropdown,
	Heading,
	SelectionControlAndLabel,
	Stack,
	Text,
} from "@earendil-works/elanor-react";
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
import { type Found, type FoundOption, type FoundRow, type FoundSource, LoginImport } from "./contract.ts";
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

/** A row's choice: whether it is ticked, and which of its options. */
type Choice = { readonly ticked: boolean; readonly option: string };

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
	// The owner's changes to each row's default choice (`defaultChoice`), by row.
	const [changed, setChanged] = useState<ReadonlyMap<string, Choice>>(new Map());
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
	const onChange = useCallback(
		(row: string, choice: Choice) => setChanged((now) => new Map(now).set(row, choice)),
		[],
	);
	const choiceOf = (row: FoundRow) => changed.get(row.row) ?? defaultChoice(row, signedIn);
	const picked = (found?.rows ?? []).filter((row) => choiceOf(row).ticked && !isSignedIn(row, signedIn));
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
			const held = await importer.hold(
				{ picks: picked.map((row) => ({ row: row.row, option: choiceOf(row).option })) },
				ctx,
			);
			let made = 0;
			for (const result of held) {
				const row = picked.find((p) => p.row === result.row);
				const provider = row === undefined ? undefined : providerOf(row);
				if (result.kind === "refused" || provider === undefined) continue;
				await makeIn(pi, provider.kind, { name: provider.name, input: { attempt: result.attempt } }, ctx);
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
								choice={choiceOf(row)}
								key={row.row}
								onChange={onChange}
								place={place}
								row={row}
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

/** A row's choice before the owner changes it: an API key ticked unless Pi has a login of it, its first option. */
function defaultChoice(row: FoundRow, signedIn: ReadonlySet<KindName>): Choice {
	return {
		ticked: row.method === "api_key" && providerOf(row) !== undefined && !isSignedIn(row, signedIn),
		option: row.options[0]?.option ?? "",
	};
}

/** Whether Pi has a login of row `row`'s provider (`signedIn`: the kinds of Pi's logins). */
function isSignedIn(row: FoundRow, signedIn: ReadonlySet<KindName>): boolean {
	const kind = providerOf(row)?.kind.name;
	return kind !== undefined && signedIn.has(kind);
}

/** One row: a tick, the provider and the kind of credential, where it was (or a choice), and its warning. */
const FoundRowView = memo(function FoundRowView(props: {
	readonly row: FoundRow;
	readonly choice: Choice;
	readonly already: boolean;
	readonly place: (source: FoundSource) => string;
	readonly onChange: (row: string, choice: Choice) => void;
}) {
	const { t } = useMessages(messages);
	const { row, choice, already, place, onChange } = props;
	const option = row.options.find((o) => o.option === choice.option) ?? row.options[0];
	const first = option?.sources[0];
	return (
		<Stack data-login-import-row={row.providerType} gap="xSmall">
			<SelectionControlAndLabel
				control={
					<Checkbox.Root
						checked={choice.ticked && !already}
						disabled={already}
						onCheckedChange={(ticked: boolean) => onChange(row.row, { ...choice, ticked })}
					>
						<Checkbox.Indicator />
					</Checkbox.Root>
				}
			>
				{`${providerOf(row)?.name ?? row.providerType} · ${row.method === "api_key" ? t("apiKey") : t("subscription")}`}
			</SelectionControlAndLabel>
			<div className={styles.detail}>
				{already ? (
					<Text>{t("hasLogin")}</Text>
				) : row.options.length > 1 ? (
					<OptionPicker
						onPick={(picked) => onChange(row.row, { ...choice, option: picked })}
						options={row.options}
						place={place}
						value={choice.option}
					/>
				) : option === undefined || first === undefined ? null : (
					<Text>{`${place(first)} · ${t("keyEnding", option.last4)}`}</Text>
				)}
				{option !== undefined && option.sources.length > 1 && !already ? (
					<Text className={styles.also}>{t("alsoIn", option.sources.slice(1).map(place).join(", "))}</Text>
				) : null}
				{row.method === "oauth" && !already ? (
					<Text className={styles.warning}>{t("subscriptionWarning")}</Text>
				) : null}
			</div>
		</Stack>
	);
});

/** A row's choice among the distinct keys found for it, each named by where it was first and its last characters. */
function OptionPicker(props: {
	readonly options: readonly FoundOption[];
	readonly value: string;
	readonly place: (source: FoundSource) => string;
	readonly onPick: (option: string) => void;
}) {
	const { t } = useMessages(messages);
	const items = props.options.flatMap(({ option, sources, last4 }) =>
		sources[0] === undefined
			? []
			: [{ value: option, label: `${props.place(sources[0])} · ${t("keyEnding", last4)}` }],
	);
	return (
		<Dropdown.Root
			items={items}
			onValueChange={(next: string | null) => next !== null && props.onPick(next)}
			value={props.value}
		>
			<Dropdown.Label>{t("source")}</Dropdown.Label>
			<Dropdown.Trigger data-login-import-option="">
				<Dropdown.Value />
				<Dropdown.Icon />
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Positioner>
					<Dropdown.Popup>
						<Dropdown.List>
							{items.map((item) => (
								<Dropdown.Item key={item.value} value={item.value}>
									<Dropdown.ItemText>{item.label}</Dropdown.ItemText>
								</Dropdown.Item>
							))}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}

/** Row `row`'s provider: its kind and its name ("Anthropic"); none for a provider p4 has no built-in kind of. */
function providerOf(
	row: FoundRow,
): { readonly kind: (typeof BUILT_IN_MODEL_PROVIDERS)[number]; readonly name: string } | undefined {
	const index = BUILT_IN_PROVIDERS.findIndex(({ providerType }) => providerType === row.providerType);
	const kind = BUILT_IN_MODEL_PROVIDERS[index];
	const name = BUILT_IN_PROVIDERS[index]?.name;
	return kind === undefined || name === undefined ? undefined : { kind, name };
}
