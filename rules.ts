// The table's rules without any I/O: its state, what each event makes of it, what an agent is told and how its answer
// is read. A turn is counted from 0 over all rounds; a round is one turn of every seat.
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";

export type Phase = "setup" | "running" | "paused" | "failed" | "waiting" | "accepted";
export type Seat = {
	readonly model: ModelChoice;
	/** Its session, empty until its first turn. */
	readonly session: string;
};
export type Turn = {
	readonly turn: number;
	readonly seat: number;
	readonly round: number;
	/** The plan's version after the turn. */
	readonly version: number;
	readonly outcome: "wrote" | "unchanged" | "skipped";
	readonly summary: string;
	readonly findings: string;
	readonly startedAt: number;
	readonly endedAt: number;
	/** Who sat there then, as a seat may get another model; absent on turns from before that could happen. */
	readonly model?: string;
	readonly session?: string;
	/** Dollars by the providers' list prices, as far as known. */
	readonly cost?: number;
};
export type Note = {
	readonly text: string;
	readonly turn: number;
	/** The passage it is about, and the version it stands in. */
	readonly quote?: string;
	readonly version?: number;
};
/** A version a person wrote, before turn `turn`. */
export type Edit = { readonly version: number; readonly turn: number };
export type TableState = {
	readonly phase: Phase;
	readonly brief: string;
	readonly seats: readonly Seat[];
	readonly rounds: number;
	readonly turn: number;
	/** Counts the times a turn was given: a repeated one is a new message to the agent. */
	readonly attempt: number;
	readonly startedAt: number;
	readonly error: string;
	readonly versions: number;
	/** The accepted version, 0 for none. */
	readonly accepted: number;
	readonly turns: readonly Turn[];
	readonly notes: readonly Note[];
	readonly edits: readonly Edit[];
	/** Where the accepted plan is to be saved, as the user wrote it; `byHand`: set on the page, so no agent changes it. */
	readonly saveTo: { readonly path: string; readonly byHand: boolean };
	/** The last save, and why the one at accepting failed (`exists`: another file is there). */
	readonly saved: { readonly path: string; readonly version: number } | null;
	readonly saveError: string;
	/** Dollars spent by session, those of replaced agents too. */
	readonly spent: Readonly<Record<string, number>>;
	/** The place the seats' sessions are in, empty until the first turn. */
	readonly place: string;
	/** The session whose agent started the table and hears of the result; empty when a person started it. */
	readonly startedBy: string;
};

export const NEW_TABLE: TableState = {
	phase: "setup",
	brief: "",
	seats: [],
	rounds: 0,
	turn: 0,
	attempt: 0,
	startedAt: 0,
	error: "",
	versions: 0,
	accepted: 0,
	turns: [],
	notes: [],
	edits: [],
	saveTo: { path: "", byHand: false },
	saved: null,
	saveError: "",
	spent: {},
	place: "",
	startedBy: "",
};

export const NEW_DATA = JSON.stringify(NEW_TABLE);
/** A table's state; one stored before a field was there has it empty. */
export const stateOf = (data: string): TableState => ({ ...NEW_TABLE, ...(JSON.parse(data) as TableState) });

export type Answer = {
	readonly summary: string;
	readonly findings: string;
	/** The whole new text; `undefined`: the plan stays as it is. */
	readonly plan: string | undefined;
	/** Where the agent read that the user wants the plan saved. */
	readonly saveTo?: string | undefined;
};

/** `turn` and `attempt` name the turn an outcome belongs to: one that comes late changes nothing. */
type OfTurn = { readonly turn: number; readonly attempt: number };
export type Event =
	| {
			readonly kind: "start";
			readonly brief: string;
			readonly models: readonly ModelChoice[];
			readonly rounds: number;
			readonly startedBy: string;
	  }
	| { readonly kind: "place"; readonly place: string }
	| { readonly kind: "seated"; readonly seat: number; readonly session: string }
	| ({ readonly kind: "answered"; readonly answer: Answer; readonly same: boolean } & OfTurn)
	| ({ readonly kind: "failed"; readonly error: string } & OfTurn)
	| { readonly kind: "note"; readonly text: string; readonly quote?: string; readonly version?: number }
	| { readonly kind: "edit"; readonly base: number }
	| { readonly kind: "spent"; readonly session: string; readonly total: number }
	| { readonly kind: "saveTo"; readonly path: string }
	| { readonly kind: "saved"; readonly path: string; readonly version: number }
	| { readonly kind: "saveFailed"; readonly error: string }
	| { readonly kind: "pause" }
	| { readonly kind: "resume" }
	| { readonly kind: "skip" }
	| { readonly kind: "reseat"; readonly model: ModelChoice }
	| { readonly kind: "more"; readonly rounds: number; readonly text?: string }
	| { readonly kind: "accept"; readonly version: number };

export const seatOf = (state: TableState, turn = state.turn) => turn % Math.max(1, state.seats.length);
export const roundOf = (state: TableState, turn = state.turn) => Math.floor(turn / Math.max(1, state.seats.length)) + 1;

/** The state after `event` at time `now`; `undefined` where the event doesn't fit the state. */
export function reduce(state: TableState, event: Event, now: number): TableState | undefined {
	const given = { phase: "running", attempt: state.attempt + 1, startedAt: now, error: "" } as const;
	const passOn = (turn: Turn, versions: number): TableState => {
		const next = { ...state, turn: state.turn + 1, versions, turns: [...state.turns, turn] };
		return next.turn < state.rounds * state.seats.length
			? { ...next, ...given }
			: { ...next, phase: "waiting", error: "" };
	};
	const ended = (outcome: Turn["outcome"], version: number, answer?: Answer): Turn => ({
		turn: state.turn,
		seat: seatOf(state),
		round: roundOf(state),
		version,
		outcome,
		summary: answer?.summary ?? "",
		findings: answer?.findings ?? "",
		startedAt: state.startedAt,
		endedAt: now,
		model: state.seats[seatOf(state)]?.model.model ?? "",
		session: state.seats[seatOf(state)]?.session ?? "",
		cost: costNow(state),
	});
	switch (event.kind) {
		case "start":
			if (state.phase !== "setup") return undefined;
			return {
				...state,
				...given,
				brief: event.brief,
				seats: event.models.map((model) => ({ model, session: "" })),
				rounds: event.rounds,
				startedBy: event.startedBy,
			};
		case "place":
			return { ...state, place: event.place };
		case "seated":
			return {
				...state,
				seats: state.seats.map((seat, at) => (at === event.seat ? { ...seat, session: event.session } : seat)),
			};
		case "answered": {
			if (!isCurrent(state, event)) return undefined;
			const wrote = event.answer.plan !== undefined && !event.same;
			const version = state.versions + (wrote ? 1 : 0);
			const next = passOn(ended(wrote ? "wrote" : "unchanged", version, event.answer), version);
			const path = event.answer.saveTo ?? "";
			return !state.saveTo.byHand && isUsersPath(state, path) ? { ...next, saveTo: { path, byHand: false } } : next;
		}
		case "failed":
			return isCurrent(state, event) ? { ...state, phase: "failed", error: event.error } : undefined;
		case "note":
			if (state.phase === "setup") return undefined;
			return { ...state, notes: [...state.notes, { ...noteOf(event), turn: state.turn }] };
		case "edit":
			// Not while an agent works: its answer would build on the version before.
			if (!mayEdit(state) || event.base !== state.versions) return undefined;
			return {
				...state,
				phase: state.phase === "accepted" ? "waiting" : state.phase,
				accepted: 0,
				versions: state.versions + 1,
				edits: [...state.edits, { version: state.versions + 1, turn: state.turn }],
			};
		case "spent":
			return { ...state, spent: { ...state.spent, [event.session]: event.total } };
		case "saveTo":
			return { ...state, saveTo: { path: event.path, byHand: true }, saveError: "" };
		case "saved":
			return { ...state, saved: { path: event.path, version: event.version }, saveError: "" };
		case "saveFailed":
			return { ...state, saveError: event.error };
		case "pause":
			return state.phase === "running" ? { ...state, phase: "paused" } : undefined;
		case "resume":
			return state.phase === "paused" || state.phase === "failed" ? { ...state, ...given } : undefined;
		case "skip":
			return state.phase === "failed" || state.phase === "paused"
				? passOn(
						// Why it was skipped stays to be read.
						ended("skipped", state.versions, { summary: state.error, findings: "", plan: undefined }),
						state.versions,
					)
				: undefined;
		case "reseat":
			if (state.phase !== "paused" && state.phase !== "failed") return undefined;
			return {
				...state,
				...given,
				seats: state.seats.map((seat, at) => (at === seatOf(state) ? { model: event.model, session: "" } : seat)),
			};
		case "more": {
			if (state.phase !== "waiting" && state.phase !== "accepted") return undefined;
			const text = event.text?.trim() ?? "";
			// A table accepted before its rounds were used up counts on from where it stopped.
			return {
				...state,
				...given,
				accepted: 0,
				rounds: Math.ceil(state.turn / state.seats.length) + event.rounds,
				notes: text === "" ? state.notes : [...state.notes, { text, turn: state.turn }],
			};
		}
		case "accept":
			if (state.phase === "setup" || event.version < 1 || event.version > state.versions) return undefined;
			return { ...state, phase: "accepted", accepted: event.version, error: "" };
	}
}

/**
 * Whether the user themself wrote `path`, in the brief or a note: agents read files and pages of others, whose words must
 * never choose where something is written.
 */
export const isUsersPath = ({ brief, notes }: TableState, path: string) =>
	path !== "" && path.length <= 1_000 && [brief, ...notes.map(({ text }) => text)].some((text) => text.includes(path));

/** A file's name for `plan`, from its title. */
export function fileNameOf(plan: string): string {
	const title = /^#\s+(.+)$/m.exec(plan)?.[1] ?? "";
	const plain = title
		.toLowerCase()
		.replace(/ß/g, "ss")
		.replace(/[äöü]/g, (letter) => `${{ ä: "a", ö: "o", ü: "u" }[letter]}e`)
		.normalize("NFKD")
		.replace(/[^a-z0-9]+/g, "-")
		.slice(0, 60)
		.replace(/^-+|-+$/g, "");
	return `${plain || "plan"}.md`;
}

/** Whether a person may write the plan now: there is one, and no agent works on it. */
export const mayEdit = ({ phase, versions }: TableState) => versions > 0 && phase !== "running" && phase !== "setup";

const noteOf = ({ text, quote, version }: Pick<Note, "text" | "quote" | "version">) =>
	quote === undefined || version === undefined ? { text } : { text, quote, version };

/** What the turn under way has cost so far: what its session spent beyond the turns it had before. */
export function costNow(state: TableState): number {
	const session = state.seats[seatOf(state)]?.session ?? "";
	const before = state.turns.reduce((sum, turn) => sum + (turn.session === session ? (turn.cost ?? 0) : 0), 0);
	return Math.max(0, (state.spent[session] ?? 0) - before);
}
export const costOf = (state: TableState) => Object.values(state.spent).reduce((sum, each) => sum + each, 0);

const isCurrent = (state: TableState, { turn, attempt }: OfTurn) =>
	state.phase === "running" && state.turn === turn && state.attempt === attempt;

const UNCHANGED = /^\s*<plan\s+unchanged\s*\/>\s*$/m;

/** An agent's answer read; `undefined` when it isn't in the form asked for. */
export function readAnswer(text: string, hasPlan: boolean): Answer | undefined {
	const open = /^\s*<plan>/m.exec(text);
	const close = text.lastIndexOf("</plan>");
	// What an agent says about its turn stands before the plan: the plan itself may show such tags.
	const head = open === null ? text : text.slice(0, open.index);
	const part = (name: string) => new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(head)?.[1]?.trim() ?? "";
	const saveTo = part("save-to");
	const said = { summary: part("summary"), findings: part("findings"), ...(saveTo === "" ? {} : { saveTo }) };
	if (open !== null) {
		const from = open.index + open[0].length;
		const plan = close < from ? "" : text.slice(from, close).trim();
		return plan === "" ? undefined : { ...said, plan };
	}
	return hasPlan && UNCHANGED.test(text) ? { ...said, plan: undefined } : undefined;
}

const FORM = (hasPlan: boolean) => `Answer in exactly this form, with nothing before or after it:

<summary>
One to three sentences: what you did in this turn.
</summary>
<findings>
${
	hasPlan
		? "A list: each defect you found and how you corrected it; what of the others you deliberately left as it is and why; open questions to the user."
		: "A list: the assumptions you made and the open questions to the user."
}
</findings>
<save-to>
Only if the brief or a note of the user says where the finished plan is to be saved: that file or folder, spelled exactly as there. Otherwise leave this part out. The table saves it; don't write the file yourself.
</save-to>
<plan>
The complete plan as Markdown: always the whole text, never a part and never a reference to an earlier version.
Right under its title, before the first section, stands the plan as one diagram:
\`\`\`mermaid
flowchart TD
  subgraph P1["Phase 1: Backup"]
    A["1.1 Dump the database"] --> B["1.2 Check the dump"]
  end
  B --> C["2.1 Switch over"]
\`\`\`
</plan>${
	hasPlan
		? `

If you find nothing to correct after a real check, write this line in place of <plan>…</plan>:
<plan unchanged/>`
		: ""
}`;

const CRITERIA = `The plan is good when:
- it answers the brief and names what it leaves out;
- every step says what changes, where, and in which order, and no step needs a later one;
- every phase ends in a working state and has a check that can fail;
- risks and the way back are named for steps that change stored data or shared systems;
- open decisions are listed with a recommendation each, not hidden in the text;
- its diagram shows the text's phases (a subgraph each), steps and dependencies, and nothing the text doesn't say: a
  \`flowchart\`, at most 25 nodes, every label short and in double quotes, no colors or styles;
- statements about existing code, files or systems were checked there, not assumed.`;

/** The versions a person wrote since the seat whose turn it is had its last one. */
export function editsFor(state: TableState): readonly Edit[] {
	const last = state.turns.findLast(({ seat, outcome }) => seat === seatOf(state) && outcome !== "skipped");
	return state.edits.filter(({ turn }) => turn > (last?.turn ?? -1));
}

/** The most of a person's changes an agent is shown; the plan itself holds them all. */
const CHANGES_MAX = 12_000;

/**
 * What the agent whose turn it is gets; `plan`: the newest version's text, empty before the first; `changes`: what the
 * person changed in the plan since the agent's last turn, as lines of a comparison.
 */
export function promptOf(state: TableState, plan: string, changes = ""): string {
	const seat = seatOf(state);
	const agents = state.seats.length;
	const last = state.turns.at(-1);
	const hasPlan = plan !== "";
	const task = !hasPlan
		? "It is your turn to propose version 1. Look into the sources the brief speaks of first, then write the plan."
		: `It is your turn to take over version ${state.versions}. Check it critically against the brief, the criteria and the ` +
			"sources. Work every correction into the plan yourself; don't only name it. Keep what is right: change nothing " +
			"for the sake of style, and don't undo another agent's correction without a reason that you name.";
	const closing =
		hasPlan && seat === agents - 1
			? "\n\nYou are the last of this round: also check that the round's corrections are right and fit together, and " +
				"that the plan as a whole is complete and free of contradictions."
			: "";
	const parts = [
		`You are agent ${seat + 1} of ${agents} at a table that develops one plan together, in turns. This is round ` +
			`${roundOf(state)} of ${state.rounds}. The user accepts the plan or lets the table go on.\n\n${task}${closing}`,
		"Only plan: read files, run commands that change nothing, search in the folders the brief names (never the whole disk: network drives hang there). Don't change files or systems, and don't carry " +
			"out any part of the plan. Ask nothing and wait for nobody: note a question under findings and go on with a " +
			"stated assumption. Write in the language of the brief.",
		CRITERIA,
		`<brief>\n${state.brief}\n</brief>`,
	];
	if (state.notes.length > 0)
		parts.push(
			"What the user told the table, oldest first. It is binding and outranks the agents. A quote is the passage it " +
				"is about, as it stood in that version. Under findings, say for each note not settled before what you did " +
				`about it, by its number:\n${state.notes.map(noteText).join("\n")}`,
		);
	if (changes !== "")
		parts.push(
			"The user edited the plan since your last turn (+ added, - removed). Keep what the user wrote, in meaning and " +
				"as far as possible in words; if you see a contradiction or a mistake in it, say so under findings instead of " +
				`changing it:\n<user-changes>\n${changes.slice(0, CHANGES_MAX)}\n</user-changes>`,
		);
	if (last !== undefined && last.outcome !== "skipped")
		parts.push(
			`Agent ${last.seat + 1} said about the turn before yours:\n<previous>\n${last.summary}\n\n${last.findings}\n</previous>`,
		);
	if (hasPlan) parts.push(`<current-plan version="${state.versions}">\n${plan}\n</current-plan>`);
	parts.push(FORM(hasPlan));
	return parts.join("\n\n");
}

const noteText = ({ text, quote, version }: Note, at: number) =>
	`<note number="${at + 1}">\n${
		quote === undefined ? "" : `<quote version="${version}">\n${quote}\n</quote>\n`
	}${text}\n</note>`;

/** Sent once when an answer could not be read. */
export const nudgeOf = (hasPlan: boolean) =>
	`Your answer could not be read: it is not in the form the table needs. Give your result again. ${FORM(hasPlan)}`;

/** A provider's error in words: its text is often JSON in JSON, with the message innermost. */
export function plainError(text: string): string {
	let words = text.trim();
	for (let depth = 0; depth < 6 && words.startsWith("{"); depth++) {
		try {
			const read = JSON.parse(words) as { error?: { message?: unknown }; message?: unknown };
			const inner = read.error?.message ?? read.message;
			if (typeof inner !== "string") break;
			words = inner.trim();
		} catch {
			break;
		}
	}
	return words.slice(0, 1_000);
}
