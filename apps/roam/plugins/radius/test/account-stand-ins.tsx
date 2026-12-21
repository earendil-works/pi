// The Radius thing on page stand-ins, for its Settings parts' tests: Pi with the Radius thing (Manage) and Team below
// it; the thing's object a stand-in whose sign-in, machines, remote access and This device's agent a case sets and
// changes live, every act recorded (`log.calls`) and answered by the case's `answers`; the plugin's page facet loaded,
// so the things plugin's Settings face draws the thing's part (`Settings`, `target`), or a case draws the part alone
// (`AccountPart`).

import { constant, BACKGROUND_CONTEXT as context, ordered } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	pageStandIns,
	type StandInAnswers,
	type StandInList,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { RadiusAccountSettings } from "../account-settings.tsx";
import {
	type AccountState,
	type DeviceAgent,
	type Listing,
	RadiusAccount,
	RadiusMachineRow,
	type RemoteName,
	type RemoteStatus,
} from "../contract.ts";
import radiusWeb from "../web.tsx";

export const pi = ids.workspace("pi");
export const team = ids.workspace("team");
export const account = ids.thing("radius", RadiusAccount);

/** Whom the Pi is signed in as at Radius, signed in. */
export const SIGNED_IN: AccountState = {
	status: "signedIn",
	user: "owner@example.com",
	organization: "Example",
	gateway: "https://radius.example",
};

/** The machines' order on the Radius thing: by name, then id. */
export const Rows = ordered(RadiusMachineRow, { key: ["server"], order: ["name", "server"] });

/** The Pi's name at Radius before an owner names it: the device's. */
export const UNNAMED: RemoteName = { chosen: null, device: "studio" };

/** Remote access as a case sets it: the switch, its status and the Pi's name at Radius. */
export const remote = standInValue<boolean>(false);
export const remoteStatus = standInValue<RemoteStatus>({ status: "off" });
export const remoteName = standInValue<RemoteName>(UNNAMED);

/** This device's Radius agent as a case sets it: off at first. */
export const device = standInValue<DeviceAgent>({ kind: "off" });

/** How a case's page stands: who reads it, the sign-in, the machines listed, how the page's acts are answered. */
export type AccountOptions = {
	/** Anna, Pi's owner, or Kim, an Admin who is no owner (Manage on the thing either way). */
	readonly owner: boolean;
	readonly account?: AccountState;
	readonly machines?: StandInList<typeof RadiusMachineRow>;
	readonly answers?: StandInAnswers;
	/** The account's fields a lock from the config files fixes, by device policy (none by default). */
	readonly locked?: readonly string[];
};

/** The page over the Radius thing (see the file's head); remote access starts off. */
export function accountPage({ owner, account: state = SIGNED_IN, machines, answers, locked }: AccountOptions) {
	remote.set(false);
	remoteStatus.set({ status: "off" });
	remoteName.set(UNNAMED);
	device.set({ kind: "off" });
	const listed = machines ?? standInRows("machines", Rows, []);
	return pageStandIns(
		{
			builtIns: ["things", "preferences", "environments"],
			as: owner
				? { person: ids.person("anna"), name: "Anna", owner: true }
				: { person: ids.person("kim"), name: "Kim" },
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [{ thing: account, kind: RadiusAccount.name, name: "Radius", ticks: ["manage"] }],
				children: [{ workspace: team, kind: ids.kind("pi.things.folder"), name: "Team" }],
			},
			facets: [{ name: "radius", facet: radiusWeb }],
			// Its kind as the server views it: the face from above names where it lives.
			kinds: [RadiusAccount],
			...(locked === undefined
				? {}
				: {
						filePolicy: [
							{
								kind: RadiusAccount.name,
								seed: account,
								lock: { by: "admin", fields: [...locked], state: "inForce" },
								defaults: [],
							},
						],
					}),
			...(answers === undefined ? {} : { answers }),
			serve: [
				listed,
				standIn(RadiusAccount, ({ self, answer }) => ({
					account: () => constant(state),
					sync: () => constant(true),
					listing: () => constant<Listing>({ kind: "listed" }),
					machines: () => listed.list(self, "machines").value,
					models: () => constant(true),
					tools: () => constant(false),
					remote: () => remote.watch(self),
					remoteStatus: () => remoteStatus.watch(self),
					remoteName: () => remoteName.watch(self),
					device: () => device.watch(self),
					signIn: (args, ctx) => answer("signIn", args, ctx),
					signOut: (args, ctx) => answer("signOut", args, ctx),
					setSync: (args, ctx) => answer("setSync", args, ctx),
					addMachine: (args, ctx) => answer("addMachine", args, ctx),
					enroll: (args, ctx) => answer("enroll", args, ctx),
					setModels: (args, ctx) => answer("setModels", args, ctx),
					setTools: (args, ctx) => answer("setTools", args, ctx),
					setRemote: (args, ctx) => answer("setRemote", args, ctx),
					setRemoteName: (args, ctx) => answer("setRemoteName", args, ctx),
					setDevice: (args, ctx) => answer("setDevice", args, ctx),
					replaceDevice: (args, ctx) => answer("replaceDevice", args, ctx),
					manageDevice: (args, ctx) => answer("manageDevice", args, ctx),
				})),
			],
		},
		context,
	);
}

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The Radius thing's Settings part in Pi, held as its host holds it, editable. */
export function AccountPart() {
	const hold = useThing(RadiusAccount, pi, account, []);
	return hold.kind === "ready" ? (
		<RadiusAccountSettings
			held={hold.held}
			readOnly={false}
			kept={null}
			route={NO_ROUTE}
			thing={account}
			workspace={pi}
		/>
	) : null;
}

/** Whether the switch `selector` finds is drawn read only. */
export function readOnly(selector: string): boolean {
	return document.querySelector(selector)?.hasAttribute("data-disabled") === true;
}
