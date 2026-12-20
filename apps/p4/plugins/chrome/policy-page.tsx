// The owner's Policy page, a piece of the chrome's Plugins app (`["policy"]`, target §4 "Device policy", §20 "This
// Pi"): what the config files' `kinds` entries do, read only, each layer naming the file to edit. Per layer (device
// policy, then the Pi's own pi.json): its file and how it was read, its problems, its entries' values and locks (each
// field pushed, being applied, waiting, failed or left out; the lock in force, being applied, held closed, released)
// and its restrictions (`make`, how many `allow` and `deny` matchers). Values only as the things store shows them
// (`PolicyValuesView`, `PolicyReportView`): never a raw file value. Owners only: anyone else holds nothing and sees
// nothing; the owner flag lost while it is open empties it. Also This Pi's "Policy" row, linking to it.

import { Heading, Text } from "@earendil-works/elanor-react";
import {
	type ConfigLayer,
	type MessageData,
	type PolicyReport,
	PolicyReportView,
	type PolicyValues,
	PolicyValuesView,
} from "@earendil-works/p4/v1";
import {
	LockIcon,
	RowHeading,
	RowList,
	RowNote,
	TextRow,
	useHeld,
	useLinkHref,
	useMessages,
	useMessageText,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { type ChromeWords, messages } from "./messages.ts";
import styles from "./plugins-page.module.css";
import { pluginsPath } from "./plugins-route.ts";

/** The page (see the file's head), once both reports are held; nothing for anyone but an owner. */
export function PolicyPage() {
	const values = usePolicyValues();
	const report = usePolicyReport();
	if (values === null || report === null) return null;
	return <Policy report={report} values={values} />;
}

// Read each answer as it arrives: the owner can leave Settings before the other one arrives.
function usePolicyValues(): PolicyValues | null {
	const hold = useHeld(PolicyValuesView, {}, VALUES);
	return hold.kind === "ready" ? hold.held.data.values : null;
}

function usePolicyReport(): PolicyReport | null {
	const hold = useHeld(PolicyReportView, {}, REPORT);
	return hold.kind === "ready" ? hold.held.data.report : null;
}

/** What the page reads of each report. */
const VALUES = ["values"] as const;
const REPORT = ["report"] as const;

/** The page's layers, strongest first: device policy, then the Pi's own file. */
const LAYERS: readonly ConfigLayer[] = ["admin", "organization", "pi"];

/** The page of `values` and `report` (see the file's head). */
function Policy({ values, report }: { readonly values: PolicyValues; readonly report: PolicyReport }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.page} data-chrome-policy="">
			<div className={styles.head}>
				<span className={styles.icon}>
					<LockIcon />
				</span>
				<div className={styles.headText}>
					<Heading className={styles.title} level={2}>
						{t("policyTitle")}
					</Heading>
					<Text aria-live="polite" className={styles.status} data-chrome-policy-status="">
						{policyStatus(values, report, t)}
					</Text>
				</div>
			</div>
			{LAYERS.map((layer) => (
				<Layer key={layer} layer={layer} report={report} values={values} />
			))}
		</div>
	);
}

/** Only a readable policy with an actual field, lock or restriction can be fully applied. */
function policyStatus(values: PolicyValues, report: PolicyReport, t: ChromeWords): string {
	if (report.layers.some(({ read }) => read === "unreadable")) return t("policyReadFailed");
	if (report.layers.some(({ read }) => read === "held")) return t("policyUsingPrevious");
	const { notApplied, pending, configured } = standingOf(values, report);
	if (notApplied > 0) return t("policyNotApplied", notApplied);
	if (pending > 0) return t("policyBeingApplied");
	return configured ? t("policyAllApplied") : t("policyEmpty");
}

/** One layer's part of the page: its file, its problems, its entries, its restrictions; nothing for a layer not read. */
function Layer({
	layer,
	values,
	report,
}: {
	readonly layer: ConfigLayer;
	readonly values: PolicyValues;
	readonly report: PolicyReport;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const read = report.layers.find((one) => one.layer === layer);
	const file = values.files.find((one) => one.layer === layer);
	if (read === undefined || file === undefined) return null;
	const entries = values.entries.filter((entry) => entry.layer === layer);
	const restricted = report.kinds.filter(({ restriction }) => restriction?.by === layer);
	const problems = [
		...report.problems.filter((problem) => problem.layer === layer),
		...report.kinds.flatMap(({ problems: own }) => own.filter((problem) => problem.layer === layer)),
	];
	return (
		<>
			<RowHeading>{t(LAYER_TITLE[layer])}</RowHeading>
			<RowList>
				<TextRow
					data={{ "data-chrome-policy-file": layer }}
					empty=""
					text={[t(READ_TEXT[read.read]), ...file.sources].join("\n")}
					whole
				/>
			</RowList>
			{problems.map((problem) => (
				<RowNote data={{ "data-chrome-policy-problem": problem.at }} key={`${problem.at} ${problem.why.key}`}>
					{text(problem.why)}
				</RowNote>
			))}
			{entries.length === 0 && restricted.length === 0 ? null : (
				<RowList data={{ "data-chrome-policy-layer": layer }}>
					{entries.flatMap((entry) => [
						...entry.fields.map((row) => {
							const field = row.known ? row.field : t("policyUnknownField");
							const value = row.effective === undefined ? "" : `: ${JSON.stringify(row.effective)}`;
							return (
								<TextRow
									data={{ "data-chrome-policy-field": `${entry.key}/${row.field}` }}
									empty=""
									key={`${entry.key}/${row.field}`}
									text={`${entry.key} › ${field}${value}\n${fieldText(row.state, t, text)}`}
									whole
								/>
							);
						}),
						...(entry.lock === null
							? []
							: [
									<TextRow
										data={{ "data-chrome-policy-lock": entry.key }}
										empty=""
										key={`${entry.key} lock`}
										text={`${entry.key} › ${t("policyLock")}\n${lockText(entry.lock, t, text)}`}
										whole
									/>,
								]),
					])}
					{restricted.map(({ name, restriction }) =>
						restriction === undefined ? null : (
							<TextRow
								data={{ "data-chrome-policy-restriction": name }}
								empty=""
								key={`${name} restriction`}
								text={`${name}\n${t("policyRestriction", restriction.make, restriction.allow, restriction.deny)}`}
								whole
							/>
						),
					)}
				</RowList>
			)}
		</>
	);
}

/** Each layer's heading. */
const LAYER_TITLE = {
	admin: "policyDevice",
	organization: "policyOrganization",
	pi: "policyPiJson",
} as const satisfies Readonly<Record<ConfigLayer, string>>;

/** How a layer was read, in the page's words. */
const READ_TEXT = {
	read: "policyRead",
	absent: "policyAbsent",
	held: "policyHeld",
	unreadable: "policyUnreadable",
} as const satisfies Readonly<Record<PolicyReport["layers"][number]["read"], string>>;

/** The page's text of a message. */
type Texts = (message: MessageData) => string;

/** A field's state in the page's words. */
function fieldText(
	state: PolicyValues["entries"][number]["fields"][number]["state"],
	t: ChromeWords,
	text: Texts,
): string {
	switch (state.kind) {
		case "pushed":
			return t("policyPushed");
		case "due":
			return t("policyBeingApplied");
		case "waiting":
			return t("policyWaitingFor", state.for);
		case "failed":
			return t("policyFailed", text(state.why));
		case "leftOut":
			return text(state.why);
	}
}

/** A lock's state in the page's words. */
function lockText(lock: NonNullable<PolicyValues["entries"][number]["lock"]>, t: ChromeWords, text: Texts): string {
	switch (lock.kind) {
		case "inForce":
			return t("policyLocked", lock.fields.join(", "));
		case "applying":
			return t("policyBeingApplied");
		case "waiting":
			return t("policyWaitingFor", lock.for);
		case "heldClosed":
			return t("policyHeldClosed", text(lock.why));
		case "released":
			return t("policyReleased", text(lock.why));
		case "leftOut":
			return text(lock.why);
	}
}

/**
 * How the files' entries stand: how many aren't applied (fields failed or left out, locks not in force, problems), each
 * counted once (a left-out field or lock both reports name counts once), and how many are still being applied.
 */
function standingOf(
	values: PolicyValues,
	report: PolicyReport,
): { readonly notApplied: number; readonly pending: number; readonly configured: boolean } {
	let notApplied = 0;
	let pending = 0;
	// The values report's own entries, each counted there: the restrictions report names a left-out field or lock too.
	const counted = new Set<string>();
	for (const { layer, key, fields, lock } of values.entries) {
		for (const { field, state } of fields) {
			counted.add(`${layer} ${pointerOf(["kinds", key, "value", field])}`);
			if (state.kind === "failed" || state.kind === "leftOut") notApplied++;
			else if (state.kind === "due" || state.kind === "waiting") pending++;
		}
		if (lock === null) continue;
		counted.add(`${layer} ${pointerOf(["kinds", key, "lock"])}`);
		if (lock.kind === "heldClosed" || lock.kind === "released" || lock.kind === "leftOut") notApplied++;
		else if (lock.kind === "applying" || lock.kind === "waiting") pending++;
	}
	const problems = [...report.problems, ...report.kinds.flatMap(({ problems }) => problems)];
	for (const { layer, at } of problems) if (!counted.has(`${layer} ${at}`)) notApplied++;
	// An empty value object still produces an entry, and a reported kind need not restrict anything.
	const configured = counted.size > 0 || report.kinds.some(({ restriction }) => restriction !== undefined);
	return { notApplied, pending, configured };
}

/** A JSON pointer of `segments`, each escaped (`~` as `~0`, `/` as `~1`), as the reports write theirs. */
function pointerOf(segments: readonly string[]): string {
	return segments.map((segment) => `/${segment.replaceAll("~", "~0").replaceAll("/", "~1")}`).join("");
}

/** The Policy page's address. */
export const POLICY_PAGE = pluginsPath({ kind: "policy" });

/**
 * Pi's "This Pi → Policy" row (`PiSettings`, the owners' group of Pi's Settings face): how many of the files' entries
 * aren't applied, opening the Policy page; nothing for anyone but an owner.
 */
export function PolicySettingRow() {
	const { t } = useMessages(messages);
	const href = useLinkHref();
	const values = usePolicyValues();
	const report = usePolicyReport();
	if (values === null || report === null) return null;
	const { notApplied } = standingOf(values, report);
	return (
		<ValueRow
			data={{ "data-chrome-policy-row": "" }}
			href={href(POLICY_PAGE)}
			Icon={LockIcon}
			label={t("policyTitle")}
			value={notApplied === 0 ? undefined : t("policyNotApplied", notApplied)}
		/>
	);
}
