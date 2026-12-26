// The signed-in person's connected apps. Credentials are returned only by connect, never on a list.
import {
	type Brand,
	bool,
	EpochMs,
	listOf,
	method,
	obj,
	oneOf,
	Rung,
	Server,
	type Static,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { roamMcpPlugin } from "./plugin.ts";

/** Opaque identifier of one app authorization (not a credential). */
export type AppId = Brand<string, "pi.roam-mcp.app">;
export const AppId = str<AppId>({ min: 1, max: 100 });

/** Maximum active authorizations per person. */
export const APPS_MAX = 100;

/** Days without use before an app token expires. */
export const IDLE_DAYS = 400;

/** The limit on the name shown in personal settings and recent activity. */
export const APP_NAME_MAX = 80;

/** Grant fields shared with the store, which also needs the name and person. */
export const appGrantFields = {
	label: str({ min: 1, max: APP_NAME_MAX }),
	workspace: WorkspaceId,
	role: Rung,
	readOnly: bool(),
	descendants: bool(),
};

/** One app can be limited to exactly one workspace or include its children. */
export const AppGrant = obj(appGrantFields);
export type AppGrant = Static<typeof AppGrant>;

/** Public details of an active credential, without a secret or verifier. */
export const ConnectedApp = obj({
	...appGrantFields,
	app: AppId,
	workspaceName: str(),
	createdAt: EpochMs,
	lastUsedAt: EpochMs,
});
export type ConnectedApp = Static<typeof ConnectedApp>;

/** Unique even when two calls arrive in the same millisecond. */
export type ActionId = Brand<string, "pi.roam-mcp.action">;
export const ActionId = str<ActionId>({ min: 1, max: 100 });

/** An attributed operation. No caller-supplied arguments, credentials, or returned content. */
export const AppAction = obj({
	action: ActionId,
	app: AppId,
	label: str(),
	workspace: WorkspaceId,
	tool: str(),
	at: EpochMs,
	outcome: oneOf("started", "completed", "failed"),
});
export type AppAction = Static<typeof AppAction>;

/** Personal settings, served for signed-in people only. Only owners may change the Pi's policy. */
export const ConnectedApps = roamMcpPlugin.remote("connected-apps", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: { apps: listOf(ConnectedApp), activity: listOf(AppAction), owner: bool(), allowGuests: bool() },
	methods: {
		connect: method(AppGrant, obj({ token: str() })),
		revoke: method(obj({ app: AppId }), bool()),
		setAllowGuests: method(obj({ allow: bool() })),
		moreApps: method(),
		moreActivity: method(),
	},
});

export { messages } from "./messages.ts";
