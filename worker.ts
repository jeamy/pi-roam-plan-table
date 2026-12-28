import { agentTool, defineFacet, int, obj, opt, str, Workspace, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	MAKER_NOTE,
	makeAsAgents,
	type SessionObjects,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { Brief, Models, ROUNDS_DEFAULT, Rounds, TableId, TableKind } from "./contract.ts";
import { roundOf, seatOf, stateOf } from "./rules.ts";

const TABLE_FROM = `\`table\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

export default defineFacet((_host, self) => {
	thingTools(self, TableKind, {
		description:
			"Plan tables: several agents develop one plan in turns (propose, correct, check, round after round) until the " +
			"user accepts it or the rounds are used up.",
		tools: ({ here }) => [make(here), read()],
	});
});

function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes a plan table in your session, or in a place (${WORKSPACE_FROM}), and starts it: a session per entry of ` +
			"`models`, in the order of their turns (usually 3; different models see different defects; choices from " +
			"pi__providers__model_provider__models, each with a `thinking` level). `brief`: everything the agents need, " +
			`with full paths of the sources, and where the user wants the plan saved, if they said so (it is written there once accepted); they don't see your conversation. \`rounds\`: ${ROUNDS_DEFAULT} when left out. ` +
			"It runs for minutes to hours and costs tokens at every turn: only when the user asks for it. Don't poll: end " +
			`your turn, a message tells you once the user accepted a plan. Answers \`{ table }\`. ${MAKER_NOTE}`,
		parameters: obj({
			workspace: opt(WorkspaceId),
			name: str({ min: 1, max: 200 }),
			brief: Brief,
			models: Models,
			rounds: opt(Rounds),
		}),
		structuredOutputSchema: obj({ table: TableId }),
		execute: async ({ workspace, name, brief, models, rounds }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const table = await makeAsAgents(here, workspace, TableKind, { name, input: {} }, ctx);
					const writing = await getThingWith(TableKind, table, "write", ctx);
					await writing.start({ brief, models, rounds: rounds ?? ROUNDS_DEFAULT }, ctx);
					return { table };
				}, context),
			),
	});
}

function read() {
	return defineTool({
		name: "read",
		description:
			`Reads a plan table (${TABLE_FROM}): its \`phase\` (setup, running, paused, failed, waiting for the user, ` +
			"accepted), whose turn it is, and the plan's text in `version` (left out: the accepted one, else the newest).",
		parameters: obj({ table: TableId, version: opt(int({ min: 1 })) }),
		structuredOutputSchema: obj({
			phase: str(),
			agent: int(),
			round: int(),
			rounds: int(),
			accepted: int(),
			versions: int(),
			version: int(),
			error: str(),
			savedTo: str(),
			plan: str(),
		}),
		replay: "safe",
		execute: async ({ table, version }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const reading = await getThingWith(TableKind, table, "read", ctx);
					const state = stateOf(reading.data.value);
					const { phase, rounds, accepted, versions, error } = state;
					const shown = version ?? (accepted > 0 ? accepted : versions);
					const plan = shown === 0 ? "" : await reading.plan({ version: shown }, ctx);
					const round = Math.min(roundOf(state), Math.max(1, rounds));
					return {
						...{ phase, agent: seatOf(state) + 1, round, rounds },
						...{ accepted, versions, version: shown, error, savedTo: state.saved?.path ?? "", plan },
					};
				}, context),
			),
	});
}
