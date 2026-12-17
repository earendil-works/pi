// Where config files are read: the Pi's config folder, and the machine's device policy per system (`paths.md`, "The
// machine's device policy"). No variable moves an admin path (`XDG_*`, `ProgramData`): a person sets their own
// variables. Who may own and write what a layer reads is part of the place, so tests inject their own uid and gid.

import { readFile } from "node:fs/promises";
import { userInfo } from "node:os";

/**
 * Who may own and write the elements a layer's chain goes through (`trust.ts`): POSIX owners and groups, or nothing
 * Node can read (Windows: no owner or mode in `stat`; the profile's access list keeps the Pi's folder the user's).
 */
export type Owners =
	| {
			readonly kind: "posix";
			/** The uids an element may belong to. */
			readonly owners: readonly number[];
			/** The gids that may write a file or folder (beside its owner); any other group writing it is refused. */
			readonly groups: readonly number[];
	  }
	| { readonly kind: "unchecked" };

/** Where the managed `pi.json` of the OS's policy store is, if the system has one. */
export type OsPolicyStore =
	| { readonly kind: "none" }
	| { readonly kind: "managed-preferences"; readonly plist: string; readonly domain: string }
	| { readonly kind: "registry"; readonly key: string };

/** The machine's device policy: none (a test, `--dir` alone does not change it), or the system's places. */
export type AdminPlaces =
	| { readonly kind: "none" }
	| {
			readonly kind: "system";
			/** `/etc/pi`, `/Library/Application Support/Pi`; none on Windows (the registry only). */
			readonly folder: string | undefined;
			readonly store: OsPolicyStore;
			readonly rules: Owners;
	  };

/** Where a reader looks: the Pi's config folder (a logical path, never made real) with who may own it, and the admin's. */
export type ConfigPlaces = {
	readonly configDir: string;
	readonly pi: Owners;
	readonly admin: AdminPlaces;
	/**
	 * Who may own the Pi's config, judged again (the user's private group read again) at each full reconciliation, as
	 * the plugin roots are at each apply; none: `pi` stays (a test's).
	 */
	readonly piAgain?: () => Promise<Owners>;
};

/**
 * Where a Pi's config is read on this machine: its config folder `configDir` (owned by the user or root, group write
 * by the user's private group only; unchecked on Windows) and the device policy's places on this system (`admin`:
 * a test's own, or none).
 */
export async function configPlaces(
	configDir: string,
	admin: AdminPlaces = adminPlacesOn(process.platform),
): Promise<ConfigPlaces> {
	if (process.platform === "win32") return { configDir, pi: UNCHECKED, admin };
	const owners = async () => piOwners(process.getuid!(), await userPrivateGroup());
	return { configDir, pi: await owners(), admin, piAgain: owners };
}

/**
 * The current user's private group (`privateGroup`), from `/etc/group` and `/etc/passwd`; none on Windows, and none
 * when either can't be read: accounts this machine keeps elsewhere (a directory service) aren't known not to share it.
 */
export async function userPrivateGroup(): Promise<number | undefined> {
	if (process.platform === "win32") return undefined;
	const text = (path: string) => readFile(path, "utf8").catch(() => undefined);
	const [groups, accounts] = await Promise.all([text("/etc/group"), text("/etc/passwd")]);
	if (groups === undefined || accounts === undefined) return undefined;
	return privateGroup(userInfo().username, process.getuid!(), process.getgid!(), groups, accounts);
}

/** No device policy. */
export const NO_ADMIN: AdminPlaces = { kind: "none" };

/** The managed preferences' domain on macOS: the Mac app's bundle id family. */
export const MANAGED_DOMAIN = "com.earendil.pi";

/** The registry key Windows reads the device policy's `Policy` value from. */
export const POLICY_KEY = "HKLM\\SOFTWARE\\Policies\\Pi";

/** The device policy's places on `platform`: fixed paths, root's (macOS also the `admin` group, 80). */
export function adminPlacesOn(platform: NodeJS.Platform): AdminPlaces {
	if (platform === "win32") {
		return { kind: "system", folder: undefined, store: { kind: "registry", key: POLICY_KEY }, rules: UNCHECKED };
	}
	if (platform === "darwin") {
		return {
			kind: "system",
			folder: "/Library/Application Support/Pi",
			store: {
				kind: "managed-preferences",
				plist: `/Library/Managed Preferences/${MANAGED_DOMAIN}.plist`,
				domain: MANAGED_DOMAIN,
			},
			rules: { kind: "posix", owners: [0], groups: [0, 80] },
		};
	}
	return {
		kind: "system",
		folder: "/etc/pi",
		store: { kind: "none" },
		rules: { kind: "posix", owners: [0], groups: [0] },
	};
}

/**
 * Who may own and write the Pi's own config: the user and root; group write only by the user's private group (a
 * group of the user's alone: `privateGroup`), so a file made under umask 002 on a system with user private groups
 * passes, a folder a shared group may write does not.
 */
export function piOwners(uid: number, privateGid: number | undefined): Owners {
	return { kind: "posix", owners: [uid, 0], groups: privateGid === undefined ? [] : [privateGid] };
}

/** No owner or mode checked (Windows). */
export const UNCHECKED: Owners = { kind: "unchecked" };

/**
 * The user's primary group `gid` when it is known to be the user's alone: the files name the group and the user's own
 * account (missing or incomplete account data is no evidence: unknown, so no private group), no member listed in
 * `/etc/group` but the user, and no other account in `/etc/passwd` with it as its primary group. macOS's `staff` lists
 * root and every user has it, so it is no private group.
 */
export function privateGroup(
	user: string,
	uid: number,
	gid: number,
	groupText: string,
	passwdText: string,
): number | undefined {
	const group = recordsOf(groupText).find((fields) => Number(fields[2]) === gid);
	if (group === undefined) return undefined;
	const accounts = recordsOf(passwdText);
	if (!accounts.some((fields) => Number(fields[2]) === uid && Number(fields[3]) === gid)) return undefined;
	const members = (group[3] ?? "").split(",").filter((member) => member !== "");
	if (members.some((member) => member !== user)) return undefined;
	const others = accounts.some((fields) => Number(fields[3]) === gid && Number(fields[2]) !== uid);
	return others ? undefined : gid;
}

/** The colon-separated records of a `/etc/group` or `/etc/passwd` text, comments and blank lines aside. */
function recordsOf(text: string): string[][] {
	return text
		.split("\n")
		.filter((line) => line.trim() !== "" && !line.startsWith("#"))
		.map((line) => line.split(":"));
}
