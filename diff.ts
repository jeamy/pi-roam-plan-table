// The lines two versions of the plan differ in.
export type Line = { readonly kind: "same" | "added" | "removed"; readonly text: string };

/** Above this many compared pairs of lines the page would stand still. */
const MAX_PAIRS = 9_000_000;

/** `undefined`: too long to compare. */
export function diffLines(before: string, after: string): readonly Line[] | undefined {
	const a = before.split("\n");
	const b = after.split("\n");
	let start = 0;
	while (start < a.length && start < b.length && a[start] === b[start]) start++;
	let endA = a.length;
	let endB = b.length;
	while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
		endA--;
		endB--;
	}
	const rows = endA - start;
	const width = endB - start + 1;
	if (rows * width > MAX_PAIRS) return undefined;
	// common[i * width + j]: the longest common run of lines of what is left from i in a and j in b.
	const common = new Uint32Array((rows + 1) * width);
	for (let i = rows - 1; i >= 0; i--)
		for (let j = width - 2; j >= 0; j--)
			common[i * width + j] =
				a[start + i] === b[start + j]
					? (common[(i + 1) * width + j + 1] ?? 0) + 1
					: Math.max(common[(i + 1) * width + j] ?? 0, common[i * width + j + 1] ?? 0);
	const same = (text: string): Line => ({ kind: "same", text });
	const lines: Line[] = a.slice(0, start).map(same);
	let i = 0;
	let j = 0;
	while (i < rows || j < width - 1) {
		const left = a[start + i] ?? "";
		const right = b[start + j] ?? "";
		if (i < rows && j < width - 1 && left === right) {
			lines.push(same(left));
			i++;
			j++;
		} else if (
			i < rows &&
			(j === width - 1 || (common[(i + 1) * width + j] ?? 0) >= (common[i * width + j + 1] ?? 0))
		) {
			lines.push({ kind: "removed", text: left });
			i++;
		} else {
			lines.push({ kind: "added", text: right });
			j++;
		}
	}
	return [...lines, ...a.slice(endA).map(same)];
}
