// The plan's own diagram: the Mermaid block the agents keep right under its title.
export type Split = { readonly graph: string | undefined; readonly rest: string };

/** The plan's overview diagram and its text without it; a diagram below the first section belongs to that section. */
export function splitGraph(plan: string): Split {
	const block = /^```mermaid[^\n]*\n([\s\S]*?)\n```[ \t]*(?:\n|$)/m.exec(plan);
	const section = /^## /m.exec(plan);
	if (block === null || (section !== null && section.index < block.index)) return { graph: undefined, rest: plan };
	return { graph: block[1], rest: plan.slice(0, block.index) + plan.slice(block.index + block[0].length) };
}
