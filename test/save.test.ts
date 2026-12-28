// Where a save writes, and that it never replaces a file that isn't the table's own unasked.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";
import { saveOn } from "../save.ts";

let home: string;
beforeEach(async () => {
	home = await mkdtemp(join(tmpdir(), "plan-table-save-"));
	await mkdir(join(home, "work/docs"), { recursive: true });
});
afterEach(() => rm(home, { recursive: true, force: true }));

const save = (path: string, plan = "# Trip", overwrite = false, versions = [plan]) => {
	const on = { env: new NodeExecutionEnv({ cwd: tmpdir() }), home, folder: join(home, "work") };
	return saveOn(on, { path, plan, versions, overwrite }, BACKGROUND_CONTEXT as never);
};

it("writes from the agents' folder, the home folder or a full path, making folders on the way", async () => {
	for (const [path, file] of [
		["docs/plan.md", "work/docs/plan.md"],
		["new/deep/plan", "work/new/deep/plan.md"],
		["docs", "work/docs/trip.md"],
		["other/", "work/other/trip.md"],
		["~/a.md", "a.md"],
		[join(home, "b.md"), "b.md"],
		// Never anything but Markdown.
		["~/.bashrc", ".bashrc.md"],
	] as const) {
		assert.deepEqual(await save(path), { kind: "saved", path: join(home, file) });
		assert.equal(await readFile(join(home, file), "utf8"), "# Trip\n");
	}
});

it("writes a newer version over its own, and over another file only when told to", async () => {
	const file = join(home, "work/docs/plan.md");
	await save("docs/plan.md", "# One");
	assert.equal((await save("docs/plan.md", "# Two", false, ["# One", "# Two"])).kind, "saved");
	await writeFile(file, "written by hand");
	assert.deepEqual(await save("docs/plan.md", "# Two", false, ["# One", "# Two"]), { kind: "exists", path: file });
	assert.equal(await readFile(file, "utf8"), "written by hand");
	assert.equal((await save("docs/plan.md", "# Two", true)).kind, "saved");
	assert.equal(await readFile(file, "utf8"), "# Two\n");
});
