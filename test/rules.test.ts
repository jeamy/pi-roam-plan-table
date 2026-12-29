// The rules alone: whose turn it is, when the table stops, and how an answer is read.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { TableKind } from "../contract.ts";
import { diffLines } from "../diff.ts";
import { splitGraph } from "../graph.ts";
import {
	costNow,
	costOf,
	type Event,
	editsFor,
	fileNameOf,
	NEW_TABLE,
	plainError,
	promptOf,
	readAnswer,
	reduce,
	roundOf,
	seatOf,
	stateOf,
	type TableState,
} from "../rules.ts";

const model = { provider: ids.thing("p", TableKind) as never, model: ids.model("m"), thinking: "off" } as const;
const START: Event = { kind: "start", brief: "Plan it", models: [model, model, model], rounds: 3, startedBy: "" };

const after = (state: TableState, event: Event): TableState => {
	const next = reduce(state, event, 1_000);
	assert.ok(next !== undefined, `${event.kind} fits ${state.phase}`);
	return next;
};
const answer = (state: TableState, plan: string | undefined): TableState => {
	const { turn, attempt } = state;
	const said = { summary: "s", findings: "f", plan };
	return after(state, { kind: "answered", turn, attempt, same: false, answer: said });
};

describe("turns", () => {
	it("go round the seats and wait for the person after the last round", () => {
		let state = after(NEW_TABLE, START);
		const seen: string[] = [];
		while (state.phase === "running") {
			seen.push(`${roundOf(state)}.${seatOf(state) + 1}`);
			state = answer(state, `v${state.turn}`);
		}
		assert.deepEqual(seen, ["1.1", "1.2", "1.3", "2.1", "2.2", "2.3", "3.1", "3.2", "3.3"]);
		assert.equal(state.phase, "waiting");
		assert.equal(state.versions, 9);
	});

	it("keep the version where nothing was changed", () => {
		const state = answer(answer(after(NEW_TABLE, START), "v1"), undefined);
		assert.equal(state.versions, 1);
		assert.equal(state.turns[1]?.outcome, "unchanged");
	});

	it("end when a person accepts, and go on from the next seat for more rounds", () => {
		const running = answer(after(NEW_TABLE, START), "v1");
		const accepted = after(running, { kind: "accept", version: 1 });
		assert.equal(accepted.phase, "accepted");
		const { turn, attempt } = running;
		const late = { summary: "", findings: "", plan: "late" };
		assert.equal(reduce(accepted, { kind: "answered", turn, attempt, same: false, answer: late }, 1), undefined);
		const more = after(accepted, { kind: "more", rounds: 1 });
		assert.deepEqual([more.phase, more.accepted, seatOf(more), more.rounds], ["running", 0, 1, 2]);
	});

	it("includes the instructions in the very first turn of a continuation and ignores blank instructions", () => {
		const running = answer(after(NEW_TABLE, START), "v1");
		const accepted = after(running, { kind: "accept", version: 1 });
		assert.equal(reduce(running, { kind: "more", rounds: 1, text: "Never store this" }, 1), undefined);
		const more = after(accepted, { kind: "more", rounds: 1, text: "  Use rail. " });
		assert.deepEqual(more.notes, [{ turn: accepted.turn, text: "Use rail." }]);
		assert.match(promptOf(more, "v1"), /<note number="1">\nUse rail\.\n<\/note>/);
		assert.equal(after(accepted, { kind: "more", rounds: 1, text: "  " }).notes.length, 0);
	});

	it("take no outcome of an attempt given again", () => {
		const first = after(NEW_TABLE, START);
		const again = after(after(first, { kind: "pause" }), { kind: "resume" });
		assert.equal(reduce(again, { kind: "failed", turn: 0, attempt: first.attempt, error: "x" }, 1), undefined);
	});

	it("refuse a version that isn't there", () => {
		assert.equal(reduce(after(NEW_TABLE, START), { kind: "accept", version: 1 }, 1), undefined);
	});
});

describe("an answer", () => {
	it("gives the whole plan, also one that shows the form's own tags", () => {
		const plan = "# Plan\n\n```\n<plan>\nx\n</plan>\n<summary>no</summary>\n```\n\nEnd";
		const read = readAnswer(
			`<summary>\nA\n</summary>\n<findings>\n- B\n</findings>\n<plan>\n${plan}\n</plan>`,
			false,
		);
		assert.deepEqual(read, { summary: "A", findings: "- B", plan });
	});

	it("may leave a plan unchanged, but not the first turn's", () => {
		const text = "<summary>ok</summary>\n<findings>-</findings>\n<plan unchanged/>";
		assert.equal(readAnswer(text, true)?.plan, undefined);
		assert.equal(readAnswer(text, true)?.summary, "ok");
		assert.equal(readAnswer(text, false), undefined);
	});

	it("without a plan can't be read", () => {
		assert.equal(readAnswer("I would do it like this.", true), undefined);
		assert.equal(readAnswer("<plan>\ncut off", true), undefined);
	});
});

it("tells an agent the brief, the person's words, and the plan it takes over", () => {
	const state = after(answer(after(NEW_TABLE, START), "THE PLAN"), { kind: "note", text: "No cloud" });
	const prompt = promptOf(state, "THE PLAN");
	for (const part of ["agent 2 of 3", "round 1 of 3", "Plan it", "No cloud", "THE PLAN", "<plan unchanged/>"])
		assert.ok(prompt.includes(part), part);
	assert.ok(!promptOf(after(NEW_TABLE, START), "").includes("<plan unchanged/>"));
});

it("shows the lines two versions differ in", () => {
	const lines = diffLines("a\nb\nc\nd", "a\nx\nc\nd\ne")?.map(({ kind, text }) => `${kind[0]}${text}`);
	assert.deepEqual(lines, ["sa", "rb", "ax", "sc", "sd", "ae"]);
});

it("finds the plan's diagram only above its first section", () => {
	const block = "```mermaid\nflowchart TD\n  A --> B\n```\n";
	assert.deepEqual(splitGraph(`# P\n\n${block}\n## One`), {
		graph: "flowchart TD\n  A --> B",
		rest: "# P\n\n\n## One",
	});
	assert.equal(splitGraph(`# P\n\n## One\n${block}`).graph, undefined);
});

it("seats another model for a failed turn, and keeps who sat there in the turns before", () => {
	const first = answer(after(NEW_TABLE, START), "v1");
	const { turn, attempt } = first;
	const failed = after(first, { kind: "failed", turn, attempt, error: "No credit" });
	const other = { ...model, model: ids.model("other") };
	const again = after(failed, { kind: "reseat", model: other });
	assert.deepEqual([again.phase, again.turn, again.seats[1]?.model.model], ["running", 1, "other"]);
	assert.equal(again.turns[0]?.model, "m");
	assert.equal(after(failed, { kind: "skip" }).turns[1]?.summary, "No credit");
	assert.equal(reduce(first, { kind: "reseat", model: other }, 1), undefined, "not while it works");
});

it("reads a provider's error out of the JSON around it", () => {
	const inner = JSON.stringify({ error: { code: 402, message: "Your credits are depleted." } });
	assert.equal(plainError(JSON.stringify({ error: { message: inner, code: 402 } })), "Your credits are depleted.");
	assert.equal(plainError("{ broken"), "{ broken");
});

describe("a plan edited by hand", () => {
	const one = answer(after(NEW_TABLE, START), "v1");
	it("becomes the next version, not while an agent works and only from the newest one", () => {
		assert.equal(reduce(one, { kind: "edit", base: 1 }, 1), undefined);
		const paused = after(one, { kind: "pause" });
		assert.equal(reduce(paused, { kind: "edit", base: 2 }, 1), undefined);
		const edited = after(paused, { kind: "edit", base: 1 });
		assert.deepEqual([edited.phase, edited.versions, edited.turn], ["paused", 2, 1]);
	});

	it("takes an acceptance back and leaves the table waiting", () => {
		const edited = after(after(one, { kind: "accept", version: 1 }), { kind: "edit", base: 1 });
		assert.deepEqual([edited.phase, edited.accepted], ["waiting", 0]);
	});

	it("is told to every agent at its next turn, once", () => {
		let state = after(after(after(one, { kind: "pause" }), { kind: "edit", base: 1 }), { kind: "resume" });
		for (let seat = 0; seat < 3; seat++) {
			assert.equal(editsFor(state).length, 1, `turn ${state.turn}`);
			state = answer(state, undefined);
		}
		assert.equal(editsFor(state).length, 0);
		assert.ok(promptOf(state, "v2", "+ mine").includes("<user-changes>\n+ mine"));
	});
});

it("shows an agent the passage a suggestion is about", () => {
	const one = answer(after(NEW_TABLE, START), "v1");
	const prompt = promptOf(after(one, { kind: "note", text: "Shorter", quote: "Step 1", version: 1 }), "v1");
	assert.ok(prompt.includes('<note number="1">\n<quote version="1">\nStep 1\n</quote>\nShorter\n</note>'));
});

it("counts what a turn cost from what its session spent, and the table's cost over replaced agents too", () => {
	const spend = (state: TableState, total: number) => {
		const session = state.seats[seatOf(state)]?.session ?? "";
		return after(state, { kind: "spent", session, total });
	};
	let state = after(after(NEW_TABLE, START), { kind: "seated", seat: 0, session: "a" });
	state = answer(spend(state, 0.5), "v1");
	assert.equal(state.turns[0]?.cost, 0.5);
	state = spend(after(state, { kind: "seated", seat: 1, session: "b" }), 0.2);
	state = after(after(state, { kind: "pause" }), { kind: "reseat", model });
	assert.equal(costNow(state), 0);
	assert.equal(costOf(state), 0.7);
});

it("reads a table stored before it had edits and costs", () => {
	const { edits: _, spent: __, ...old } = after(NEW_TABLE, START);
	assert.deepEqual([stateOf(JSON.stringify(old)).edits, stateOf(JSON.stringify(old)).spent], [[], {}]);
});

describe("where the plan is saved", () => {
	const START_AT: Event = { ...START, brief: "Plan it, and save it in docs/trip." } as Event;
	const says = (state: TableState, saveTo: string) => {
		const { turn, attempt } = state;
		const said = { summary: "", findings: "", plan: "v", saveTo };
		return after(state, { kind: "answered", turn, attempt, same: false, answer: said });
	};
	it("is read by an agent, and only from what the user wrote", () => {
		assert.equal(says(after(NEW_TABLE, START_AT), "docs/trip").saveTo.path, "docs/trip");
		assert.equal(says(after(NEW_TABLE, START_AT), "/etc/evil.md").saveTo.path, "");
		assert.equal(readAnswer("<save-to>docs/trip</save-to>\n<plan>\nx\n</plan>", false)?.saveTo, "docs/trip");
	});

	it("stays what the user chose on the page", () => {
		const chosen = after(after(NEW_TABLE, START_AT), { kind: "saveTo", path: "notes/a.md" });
		assert.equal(says(chosen, "docs/trip").saveTo.path, "notes/a.md");
		const none = after(after(NEW_TABLE, START_AT), { kind: "saveTo", path: "" });
		assert.equal(says(none, "docs/trip").saveTo.path, "");
	});

	it("is a file named after the plan in a folder", () => {
		assert.equal(fileNameOf("# Umzug: Größe & Übergabe (2)\n\ntext"), "umzug-groesse-uebergabe-2.md");
		assert.equal(fileNameOf("no title"), "plan.md");
	});
});
