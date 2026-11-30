/**
 * The client of a remote sandbox alone, for a Worker or page that runs no VM itself (an agent's Worker whose scripts
 * run in a `CodemodeSandboxDurableObject`): nothing here reaches the djs module, so bundlers, Wrangler included, do not
 * carry it. Types come from `@earendil-works/pi-codemode/portable` as type imports, which cost nothing.
 */
export {
	type CodemodeRemote,
	type CodemodeRemoteExchange,
	type CodemodeRemoteMessage,
	type CodemodeRemoteReply,
	type CodemodeRemoteRequest,
	type CodemodeStepReply,
	type CodemodeStepRequest,
	RemoteCodemodeSandbox,
	type RemoteCodemodeSandboxOptions,
} from "./runtime/remote.ts";
