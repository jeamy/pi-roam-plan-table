// A whole table on a real server, its agents' sessions running on a model with a script.
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testHarness,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type TableId, TableKind } from "../contract.ts";
import { spentBy } from "../drive.ts";
import { promptOf, stateOf, type TableState } from "../rules.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let folder: FolderPath;
let copy: string;
let owner: PagePerson;
let home: WorkspaceId;
let table: TableId;

beforeEach(async () => {
	folder = ids.folder(await mkdtemp(join(tmpdir(), "plan-table-")));
	// Without its node_modules: the Pi Roam in there, which this test runs, lies inside the plugin's own folder, and a
	// build refuses to read the API from there.
	copy = await mkdtemp(join(tmpdir(), "plan-table-plugin-"));
	await cp(ROOT, copy, { recursive: true, filter: (from) => basename(from) !== "node_modules" });
	t = await testServer({ plugins: [copy, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	const by = { kind: "person", person: owner.person } as const;
	await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		home = (await makeWorkspace(things, Project, { workspace: pi, name: "Home", input: { folder }, by }, ctx))
			.workspace;
		table = (await makeThing(things, TableKind, { workspace: home, name: "Trip", input: {}, by }, ctx)).thing;
	}, context);
});
afterEach(async () => {
	await t?.close(context);
	for (const dir of [folder, copy]) await rm(dir, { recursive: true, force: true });
});

const says = (plan: string) =>
	`<summary>\nDid it\n</summary>\n<findings>\n- one\n</findings>\n<plan>\n${plan}\n</plan>`;

/** Runs a table of an agent per script, each request taking its script's next answer. */
async function atTable(
	scripts: readonly string[][],
	rounds: number,
	fn: (
		ref: Reference<typeof TableKind.contract>,
		reaches: (what: string, is: (state: TableState) => boolean) => Promise<TableState>,
		ctx: Ctx<PiRoamPrincipal>,
	) => Promise<void>,
	brief = "Plan a trip",
) {
	const models: ModelChoice[] = [];
	for (const script of scripts) {
		const provider = await testModelProvider(t, { workspace: home, by: owner, script }, context);
		models.push({ provider, model: ids.model("faux-1"), thinking: "off" } as const);
	}
	await (await t.client(owner, context)).root(async (ctx) => {
		const ref = await ctx.get(TableKind.contract, { workspace: home, thing: table });
		await withTicks(ref, "write")!.start({ brief, models, rounds }, ctx);
		const reaches = async (what: string, is: (state: TableState) => boolean) =>
			stateOf(await until(withTicks(ref, "read")!.data, (data) => is(stateOf(data)), within(what, ctx)));
		await fn(ref, reaches, ctx);
	}, context);
}

it("passes the plan round, waits for the person after the last round, and ends when they accept", async () => {
	const second = [says("# Two"), "<summary>Fine</summary>\n<plan unchanged/>"];
	await atTable([[says("# One"), says("# Three")], second], 2, async (ref, reaches, ctx) => {
		const done = await reaches("the last turn", (state) => state.phase !== "running");
		assert.equal(done.phase, "waiting", done.error);
		assert.deepEqual(
			done.turns.map(({ seat, round, outcome }) => `${round}.${seat + 1} ${outcome}`),
			["1.1 wrote", "1.2 wrote", "2.1 wrote", "2.2 unchanged"],
		);
		assert.notEqual(done.seats[0]?.session, done.seats[1]?.session);
		assert.equal(await withTicks(ref, "read")!.plan({ version: 3 }, ctx), "# Three");
		// The test's model is free; that the server may read what a session spent is what the costs rest on.
		const asServer = <T>(fn: (root: Ctx<PiRoamPrincipal>) => Promise<T>) => t.host.root(fn, context);
		assert.equal(await spentBy(asServer, done.seats[0]?.session as SessionId), 0);
		await withTicks(ref, "decide")!.accept({ version: 3 }, ctx);
		assert.equal((await reaches("accepted", (state) => state.phase === "accepted")).accepted, 3);
	});
});

it("asks once more for an answer it can't read, then says that the turn failed; another model takes the turn over", async () => {
	await atTable([[says("# One")], ["Looks good to me."]], 1, async (ref, reaches, ctx) => {
		const failed = await reaches("the failure", (state) => state.phase === "failed");
		assert.match(failed.error, /form/);
		const taking = failed.seats[0]!.model;
		await withTicks(ref, "write")!.reseat({ model: taking }, ctx);
		const waiting = await reaches("the end", (state) => state.phase === "waiting");
		assert.equal(waiting.turns[1]?.outcome, "unchanged");
		assert.notEqual(waiting.seats[1]?.session, failed.seats[1]?.session);
	});
});

it("starts from an agent's script in its session, and seats the agents beside it", async () => {
	const h = await testHarness(t, { plugins: [copy] }, context);
	try {
		const place = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const options = { workspace: place, by: owner, script: [says("# One")] };
		const provider = await testModelProvider(t, options, context);
		const model = { provider, model: "faux-1", thinking: "off" };
		const args = JSON.stringify({ name: "Trip", brief: "Plan a trip", models: [model, model], rounds: 1 });
		const code = `return await tools.w1__plan_table__table__make(${args})`;
		h.respond([
			fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("Started.")]),
			fauxAssistantMessage([fauxText("Thanks.")]),
		]);
		assert.equal((await h.ask("Plan it together.", context)).status, "done");
		const said = h.results()[0]?.text ?? "";
		const made = JSON.parse(said.slice(said.indexOf("{"))) as { table: TableId };
		await (await t.client(owner, context)).root(async (ctx) => {
			const ref = await ctx.get(TableKind.contract, { workspace: h.workspace, thing: made.table });
			const read = withTicks(ref, "read")!;
			const over = (data: string) => stateOf(data).phase !== "running";
			const done = stateOf(await until(read.data, over, within("the round", ctx)));
			assert.equal(done.phase, "waiting", done.error);
			const seats = await ctx.get(Workspace, { workspace: done.place as WorkspaceId });
			assert.equal((await until(seats.info, () => true, ctx)).parent, place, "beside the session, not in it");
			await withTicks(ref, "decide")!.accept({ version: 1 }, ctx);
			assert.equal(
				stateOf(await until(read.data, (data) => stateOf(data).accepted === 1, ctx)).startedBy,
				h.workspace,
			);
		}, context);
	} finally {
		await h.close(context);
	}
});

it("takes a plan written by hand once no agent works, and goes on from it", async () => {
	await atTable([[says("# One"), "<plan unchanged/>"], ["<plan unchanged/>"]], 1, async (ref, reaches, ctx) => {
		await reaches("the round", (state) => state.phase === "waiting");
		const write = withTicks(ref, "write")!;
		await write.edit({ base: 1, text: "# Mine" }, ctx);
		await write.suggest({ version: 2, quote: "# Mine", text: "Keep it" }, ctx);
		assert.equal(await withTicks(ref, "read")!.plan({ version: 2 }, ctx), "# Mine");
		await write.more({ rounds: 1 }, ctx);
		const done = await reaches("the next round", (state) => state.phase === "waiting" && state.turn === 4);
		assert.deepEqual([done.versions, done.edits.length, done.notes[0]?.quote], [2, 1, "# Mine"]);
	});
});

it("saves the accepted plan where the brief says, and any version where a person says", async () => {
	const told = says("# Trip").replace("<plan>", "<save-to>docs/xyz</save-to>\n<plan>");
	const brief = "Plan a trip. Save the plan in docs/xyz";
	const run = async (
		ref: Reference<typeof TableKind.contract>,
		reaches: (what: string, is: (state: TableState) => boolean) => Promise<TableState>,
		ctx: Ctx<PiRoamPrincipal>,
	) => {
		const waiting = await reaches("the round", (state) => state.phase === "waiting");
		assert.equal(waiting.saveTo.path, "docs/xyz");
		await withTicks(ref, "decide")!.accept({ version: 1 }, ctx);
		const { saved, saveError } = await reaches("the save", (state) => state.saved !== null || state.saveError !== "");
		assert.equal(saveError, "");
		assert.equal(await readFile(join(folder, "docs/xyz.md"), "utf8"), "# Trip\n");
		assert.equal(saved?.version, 1);
		const write = withTicks(ref, "write")!;
		await writeFile(join(folder, "other.md"), "mine");
		const there = await write.save({ version: 1, path: "other.md", overwrite: false }, ctx);
		assert.equal(there.kind, "exists");
		assert.equal(await readFile(join(folder, "other.md"), "utf8"), "mine");
	};
	await atTable([[told], ["<plan unchanged/>"]], 1, run, brief);
});

it("records more-round instructions both before and after acceptance", async () => {
	await atTable([[says("# Trip"), "<plan unchanged/>"], ["<plan unchanged/>"]], 1, async (ref, reaches, ctx) => {
		await reaches("the first round", (state) => state.phase === "waiting");
		const write = withTicks(ref, "write")!;
		await write.moreWithNote({ rounds: 1, text: "  Avoid toll roads.  " }, ctx);
		const round2 = await reaches("the second round", (state) => state.phase === "waiting" && state.turn === 4);
		assert.deepEqual(round2.notes, [{ text: "Avoid toll roads.", turn: 2 }]);
		await withTicks(ref, "decide")!.accept({ version: 1 }, ctx);
		await write.moreWithNote({ rounds: 1, text: "Start after 10 am." }, ctx);
		const round3 = await reaches("the third round", (state) => state.phase === "waiting" && state.turn === 6);
		assert.deepEqual(round3.notes, [...round2.notes, { text: "Start after 10 am.", turn: 4 }]);
		assert.match(promptOf(round3, "# Trip"), /Avoid toll roads\.[\s\S]*Start after 10 am\./);
	});
});
