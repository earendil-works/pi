// Documents for apps: definitions, handles and transactions.

export {
	type CommitPersistence,
	type DocumentDefinition,
	defineDocument,
	type JsonObject,
	type KeyedBy,
} from "./definition.ts";
export type { HandleOf, KeyedHandle, SingletonHandle } from "./handles.ts";
export type { Tx } from "./transaction.ts";
