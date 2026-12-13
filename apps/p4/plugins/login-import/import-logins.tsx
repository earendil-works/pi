// The owner's login import card (`ImportLogins`): "Look for logins" asks the server to read the logins where it runs
// (`LoginImport.find`); it answers rows naming where each was, never a secret: a key in an environment variable named
// by its variable ("Anthropic · From ANTHROPIC_OAUTH_TOKEN": it may hold a long-lived token, not only an API key), its
// login following the variable of the login shell; one only in the environment Pi was started with ("From
// OPENAI_API_KEY in Pi's environment") and a key in pi's auth.json (an API key), each a copy. Every row comes ticked
// (each look the same); the owner unticks what not to use; "Import selected" holds the picks as the owner's finished
// sign-ins (`hold`) and makes each login with its attempt, as the add dialog does after a sign-in. A login imported
// before is offered again (the card can't tell a credential in Pi's vault without opening it): importing it twice makes
// a second login. Nothing for anyone else.

import { Button, Card, Checkbox, Heading, SelectionControlAndLabel, Stack, Text } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import { BUILT_IN_MODEL_PROVIDERS, BUILT_IN_PROVIDERS } from "@earendil-works/p4/v1/providers";
import { useAction, useHeld, useMakeIn, useMe, useMessages, useWorkspace } from "@earendil-works/p4/v1/web";
import { memo, useCallback, useState } from "react";
import styles from "./import-logins.module.css";
import { messages } from "./messages.ts";
import { type Found, type FoundRow, type FoundSource, LoginImport } from "./own.ts";

/** The card, for Pi's owner; nothing for anyone else or while Pi loads. */
export function ImportLoginsCard() {
	const me = useMe();
	const hold = useWorkspace(PI_WORKSPACE, INFO);
	const info = hold.kind === "ready" ? hold.held.data.info : undefined;
	const pi = info?.present === true ? info.workspace : undefined;
	if (pi === undefined || me?.kind !== "person" || !me.owner) return null;
	return <ImportCard pi={pi} />;
}

/** What the card reads of Pi: its info (its id, once present). */
const INFO = ["info"] as const;

/** What the last import did: how many logins it made, and whether what `find` read had gone first. */
type Outcome = { readonly made: number; readonly gone: boolean };

/** The card's contents for the owner of Pi `pi`. */
function ImportCard({ pi }: { readonly pi: WorkspaceId }) {
	const { t } = useMessages(messages);
	const importing = useHeld(LoginImport, {}, NO_READ);
	const importer = importing.kind === "ready" ? importing.held : undefined;
	const action = useAction(importer);
	const makeIn = useMakeIn();
	const [found, setFound] = useState<Found>();
	// The owner's changes to each row's tick, by row: every row comes ticked.
	const [changed, setChanged] = useState<ReadonlyMap<string, boolean>>(new Map());
	const [outcome, setOutcome] = useState<Outcome>();
	// Where a source is, as a row names it: a login shell's variable, one of Pi's own environment, or pi's auth.json.
	const place = useCallback(
		(source: FoundSource) =>
			source.kind === "shell"
				? source.variable
				: source.kind === "server"
					? t("inServer", source.variable)
					: t("fromPi"),
		[t],
	);
	const onTick = useCallback((row: string, ticked: boolean) => setChanged((now) => new Map(now).set(row, ticked)), []);
	const tickedOf = (row: FoundRow) => changed.get(row.row) ?? true;
	const picked = (found?.rows ?? []).filter(tickedOf);
	const look = async () => {
		if (importer === undefined) return;
		setOutcome(undefined);
		setChanged(new Map());
		const looked = await action.run((ctx) => importer.plain.find({}, ctx));
		if (looked.kind === "done") setFound(looked.value);
	};
	const importPicked = () =>
		action.run(async (ctx) => {
			if (importer === undefined || found === undefined) return;
			const held = await importer.plain.hold({ find: found.find, rows: picked.map(({ row }) => row) }, ctx);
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
				<Heading level={3} size={5}>
					{t("title")}
				</Heading>
				<Text>{t("why")}</Text>
				{found === undefined ? null : found.rows.length === 0 ? (
					<Text data-login-import-nothing="">{t("nothing")}</Text>
				) : (
					<Stack className={styles.rows} gap="small">
						{found.rows.map((row) => (
							<FoundRowView key={row.row} onTick={onTick} place={place} row={row} ticked={tickedOf(row)} />
						))}
					</Stack>
				)}
				{outcome === undefined ? null : (
					<Text data-login-import-done="">{outcome.gone ? t("gone") : t("imported", outcome.made)}</Text>
				)}
				{action.error === undefined ? null : <Text data-login-import-error="">{action.error}</Text>}
				<Stack align="start" direction="row" gap="small">
					{found === undefined || found.rows.length === 0 ? (
						<Button data-login-import-look="" disabled={action.pending} onClick={look}>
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

/** The importer is called, not read. */
const NO_READ = [] as const;

/**
 * The name of the login row `row` makes: its provider's (`name`), and where it was first when another picked row is of
 * the same provider, so the two logins tell apart ("Anthropic · ANTHROPIC_API_KEY"): two rows of one provider never
 * share their first place (one value per variable per place, one key per provider in auth.json).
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

/**
 * One row: a tick, the provider and where its login comes from (a variable, or an API key from auth.json), its last
 * characters and whether its login follows the place or is a copy, and the other places it was found.
 */
const FoundRowView = memo(function FoundRowView(props: {
	readonly row: FoundRow;
	readonly ticked: boolean;
	readonly place: (source: FoundSource) => string;
	readonly onTick: (row: string, ticked: boolean) => void;
}) {
	const { t } = useMessages(messages);
	const { row, ticked, place, onTick } = props;
	const [first, ...also] = row.sources;
	return (
		<Stack data-login-import-row={row.providerType} gap="xSmall">
			<SelectionControlAndLabel
				control={
					<Checkbox.Root checked={ticked} onCheckedChange={(next: boolean) => onTick(row.row, next)}>
						<Checkbox.Indicator />
					</Checkbox.Root>
				}
			>
				{`${providerOf(row)?.name ?? row.providerType} · ${first === undefined || first.kind === "pi" ? t("apiKey") : t("fromVariable", place(first))}`}
			</SelectionControlAndLabel>
			<div className={styles.detail}>
				{first === undefined ? null : (
					<Text data-login-import-follows={first.kind === "shell" ? "" : undefined}>
						{first.kind === "shell"
							? `${t("keyEnding", row.last4)} · ${t("follows")}`
							: first.kind === "server"
								? `${t("keyEnding", row.last4)} · ${t("serverCopy")}`
								: `${place(first)} · ${t("keyEnding", row.last4)} · ${t("copy")}`}
					</Text>
				)}
				{also.length > 0 ? <Text className={styles.also}>{t("alsoIn", also.map(place).join(", "))}</Text> : null}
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
