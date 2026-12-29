// The table: agents who develop one plan in turns. Its state is one JSON text (`TableState`); the plan's versions are
// read one at a time, as the state goes to every open page at each change.
import {
	arr,
	bool,
	editor,
	type IdOf,
	int,
	method,
	nul,
	obj,
	oneOf,
	opt,
	participant,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { planTablePlugin } from "./plugin.ts";

export const TableView = planTablePlugin.view("table");

export const BRIEF_MAX = 20_000;
export const NOTE_MAX = 8_000;
export const QUOTE_MAX = 2_000;
export const PLAN_MAX = 400_000;
export const PATH_MAX = 1_000;
export const SEATS_MIN = 2;
export const SEATS_MAX = 6;
export const SEATS_DEFAULT = 3;
export const ROUNDS_MAX = 10;
export const ROUNDS_DEFAULT = 3;

export const Rounds = int({ min: 1, max: ROUNDS_MAX });
export const Brief = str({ min: 1, max: BRIEF_MAX });
export const Models = arr(ModelChoice, { min: SEATS_MIN, max: SEATS_MAX });

const NoteText = str({ min: 1, max: NOTE_MAX });
const Quote = str({ min: 1, max: QUOTE_MAX });

const TableKindV1 = planTablePlugin.thing("table", {
	version: 1,
	make: { atLeast: editor },
	state: { data: str() },
	methods: {
		/** Seats the agents, in this order, and gives the first one the turn. */
		start: method(obj({ brief: Brief, models: Models, rounds: Rounds }), nul()),
		/** The plan's text in one version. */
		plan: method(obj({ version: int({ min: 1 }) }), str()),
		/** Tells the table something: every later turn reads it. */
		note: method(obj({ text: str({ min: 1, max: NOTE_MAX }) }), nul()),
		/** Stops the agent whose turn it is; `resume` gives the same agent the turn again. */
		pause: method(nul()),
		resume: method(nul()),
		/** Passes the turn of an agent that failed on to the next one. */
		skip: method(nul()),
		/** Goes on for more rounds, once the rounds are used up or a plan was accepted. */
		more: method(obj({ rounds: Rounds }), nul()),
		/** Takes a version as the result and ends the work. */
		accept: method(obj({ version: int({ min: 1 }) }), nul()),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["data", "plan"], atLeast: viewer },
		write: {
			label: messages.message("tickWrite"),
			gives: ["read", "start", "note", "pause", "resume", "skip", "more"],
			atLeast: editor,
		},
		// The plan is accepted by a person, never by the agents.
		decide: { label: messages.message("tickDecide"), for: "people", gives: ["read", "accept"], atLeast: participant },
	},
});

/** Version 2: another model for the agent whose turn failed or was paused. */
const TableKindV2 = TableKindV1.evolve((edit) =>
	edit.addMethod("reseat", obj({ model: ModelChoice }), nul()).changeTick("write", {
		gives: ["read", "start", "note", "pause", "resume", "skip", "more", "reseat"],
	}),
);

/** Version 3: a person's word on one passage of the plan, and the plan written by a person. */
const TableKindV3 = TableKindV2.evolve((edit) =>
	edit
		.addMethod("suggest", obj({ version: int({ min: 1 }), quote: Quote, text: NoteText }), nul())
		.addMethod("edit", obj({ base: int({ min: 1 }), text: str({ min: 1, max: PLAN_MAX }) }), nul())
		.changeTick("write", {
			gives: ["read", "start", "note", "pause", "resume", "skip", "more", "reseat", "suggest", "edit"],
		}),
);

const Path = str({ min: 1, max: PATH_MAX });

/** Version 4: the plan saved into a file, at once and when it is accepted. */
const TableKindV4 = TableKindV3.evolve((edit) =>
	edit
		/** Writes a version into a Markdown file, and remembers the path for the version accepted later. */
		.addMethod(
			"save",
			obj({ version: int({ min: 1 }), path: Path, overwrite: bool() }),
			obj({ kind: oneOf("saved", "exists"), path: str() }),
		)
		/** Where the accepted version is saved; empty: nowhere. */
		.addMethod("saveTo", obj({ path: str({ max: PATH_MAX }) }), nul())
		.changeTick("write", {
			gives: [
				...(["read", "start", "note", "pause", "resume", "skip", "more", "reseat", "suggest", "edit"] as const),
				...(["save", "saveTo"] as const),
			],
		}),
);
/** Version 5: starts more rounds and records the person's instructions in the same change. */
export const TableKind = TableKindV4.evolve((edit) =>
	edit.addMethod("moreWithNote", obj({ rounds: Rounds, text: str({ max: NOTE_MAX }) }), nul()).changeTick("write", {
		gives: [
			"read",
			"start",
			"note",
			"pause",
			"resume",
			"skip",
			"more",
			"reseat",
			"suggest",
			"edit",
			"save",
			"saveTo",
			"moreWithNote",
		],
	}),
);
export type TableId = IdOf<typeof TableKind>;
export const TableId = str<TableId>();

/** The place the agents of one table have their sessions in; only the server makes one. */
export const SeatsPlace = planTablePlugin.workspace("seats", {
	leaf: false,
	input: obj({ private: opt(bool()) }),
});
