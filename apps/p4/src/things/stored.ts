// The base's stored definitions (data.md, "The repo check"): the things store's tables, its persisted documents and
// jobs, which the repo check compares with `stored.json` beside this file. A table, document or persisted job the things
// layer adds goes here too: `test/things/stored.test.ts` fails on one the things store records (a table at its
// activation, a job or a document once its writes stored one) that is missing from it.

import type { StoredDefinitions } from "../stored-declarations.ts";
import { RetryState } from "./jobs.ts";
import { Retire } from "./lifecycle.ts";
import { MadeJob, MakingJob } from "./pending-makes.ts";
import { GroupMembers, Groups, Invites, OwnerMark, Persons } from "./people.ts";
import { PersonsRemovedJob } from "./persons-removed.ts";
import { Gone, Remove } from "./removal.ts";
import {
	ArchiveClock,
	HomeMark,
	KindForms,
	Marks,
	PendingSecretsV1,
	Places,
	Roles,
	Switches,
	ThingRecords,
	Things,
	Workspaces,
} from "./tables.ts";

/** Every stored definition of the base, a table by its newest version (its history follows from it). */
export const BASE_STORED: StoredDefinitions = {
	tables: [
		Things,
		Workspaces,
		Places,
		ThingRecords,
		PendingSecretsV1,
		Roles,
		Marks,
		KindForms,
		ArchiveClock,
		Switches,
		HomeMark,
		Persons,
		Groups,
		GroupMembers,
		OwnerMark,
		Invites,
	],
	documents: [RetryState],
	values: [],
	jobs: [Retire, Remove, Gone, PersonsRemovedJob, MakingJob, MadeJob],
};
