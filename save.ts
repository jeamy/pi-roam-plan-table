// Writes a version of the plan into a Markdown file on the machine the agents work on, with the caller's own right on it.
import { posix } from "node:path";
import {
	type Caller,
	type Ctx,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	type Reference,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import type { ExecutionEnv, Things } from "@earendil-works/pi-roam/v1/server";
import { type MachineKeep, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { placeReachNow } from "@earendil-works/pi-roam/v1/server/files";
import { messages } from "./messages.ts";
import { fileNameOf } from "./rules.ts";

export type Saving = {
	/** As the person wrote it: from the agents' folder, from `~/`, or a full path; a folder gets a file of its own. */
	readonly path: string;
	readonly plan: string;
	/** The plan's versions: a file holding one of them is this table's own and may be written over. */
	readonly versions: readonly string[];
	readonly overwrite: boolean;
};
/** `exists`: another file is there, and nothing was written. */
export type Saved = { readonly kind: "saved" | "exists"; readonly path: string };

const IS_MARKDOWN = /\.(md|markdown)$/i;

/** Saves on `env`, whose relative paths start at `folder`. */
export async function saveOn(
	{ env, home, folder }: { readonly env: ExecutionEnv; readonly home: string; readonly folder: string },
	{ path, plan, versions, overwrite }: Saving,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Saved> {
	const must = <T>(result: { ok: true; value: T } | { ok: false; error: Error }): T => {
		if (result.ok) return result.value;
		const why = result.error.message;
		throw invalid("args", `plan-table: ${why}`, { message: messages.message("saveFailed", why) });
	};
	const asked = posix.resolve(folder, path.trim().replace(/^~(?=\/|$)/, home));
	const isFolder = async () => {
		const info = await env.fileInfo(asked, ctx);
		return info.ok && info.value.kind === "directory";
	};
	const file =
		/\/$/.test(path.trim()) || (await isFolder())
			? posix.join(asked, fileNameOf(plan))
			: IS_MARKDOWN.test(asked)
				? asked
				: `${asked}.md`;
	const text = `${plan}\n`;
	if (must(await env.exists(file, ctx))) {
		const there = await env.readTextFile(file, ctx);
		const own = there.ok && versions.some((version) => `${version}\n` === there.value);
		if (!own && !overwrite) return { kind: "exists", path: file };
	}
	must(await env.createDir(posix.dirname(file), { recursive: true }, ctx));
	must(await env.writeFile(file, text, ctx));
	return { kind: "saved", path: file };
}

/** Saves where the agents work (`location`), for `caller`, who needs Use on that machine at `workspace`. */
export async function savePlan(
	things: Reference<typeof Things>,
	keep: MachineKeep,
	{ workspace, caller, location }: { workspace: WorkspaceId; caller: Caller; location: Location | undefined },
	saving: Saving,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Saved> {
	if (location === undefined)
		throw invalid("args", "plan-table: the agents work in no folder", { message: messages.message("noFolder") });
	const { machine, folder } = location;
	const reach = await placeReachNow(things, { workspace, machine }, caller, ctx);
	if (reach.kind !== "use")
		throw forbidden("plan-table: saving needs Use on the machine", { message: messages.message("noMachineRight") });
	const host = await reachMachine(things, keep, workspace, machine, ctx);
	if (host === undefined)
		throw invalid("args", "plan-table: the machine isn't there", {
			message: messages.message("saveFailed", "no such machine"),
		});
	return saveOn({ env: host.env, home: host.home, folder }, saving, ctx);
}
