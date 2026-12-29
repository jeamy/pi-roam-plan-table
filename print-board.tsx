// Use the browser's print engine to paginate the table as text and vectors, not as a scaled bitmap.
import { Button } from "@earendil-works/elanor-react";
import { DescriptionIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useState } from "react";
import { messages } from "./messages.ts";
import paper from "./print-board.module.css";
import screen from "./table.module.css";

let closePrint: (() => void) | undefined;

function printBoard(board: HTMLElement) {
	closePrint?.();
	const printable = board.cloneNode(true) as HTMLElement;
	printable.classList.add(paper.printBoard);
	printable.dataset.planTablePrint = "";
	printable.removeAttribute("data-board-look");
	// cloneNode does not preserve a select's current selection in every browser.
	const selects = board.querySelectorAll("select");
	printable.querySelectorAll("select").forEach((select, index) => {
		select.selectedIndex = selects[index]?.selectedIndex ?? -1;
	});
	// Keep the table's content, not app controls, popovers, or a separately scrolling live transcript.
	for (const node of printable.querySelectorAll(
		`.${screen.lookBar}, .${screen.live}, .${screen.reseat}, [data-save-as], [data-print-exclude], iframe, object, embed, video, audio`,
	))
		node.remove();
	const plan = printable.querySelector("[data-print-plan]");
	for (const part of plan?.querySelectorAll("[data-plan], [data-print-version]") ?? []) part.removeAttribute("hidden");
	const activity = printable.querySelector("[data-print-activity]");
	const brief = printable.querySelector<HTMLDetailsElement>(`.${screen.briefPreview}`);
	const columns = printable.querySelector(`.${screen.columns}`);
	const head = printable.querySelector(`.${screen.head}`);
	// Use ordinary document flow. The reading order is status → plan → agents → brief → activity.
	if (plan && head) head.after(plan);
	const titleBlock = plan?.querySelector("h1")?.closest("[data-passage]");
	const graph = plan?.querySelector("[data-passage='graph']");
	if (titleBlock && graph) titleBlock.after(graph);
	if (brief) {
		const appendix = document.createElement("section");
		appendix.className = paper.briefAppendix;
		const heading = document.createElement("h2");
		heading.textContent = brief.querySelector("summary")?.textContent ?? "";
		appendix.append(heading);
		for (const part of [...brief.children]) if (part.tagName !== "SUMMARY") appendix.append(part);
		brief.remove();
		printable.append(appendix);
	}
	if (activity) printable.append(activity);
	columns?.remove();
	for (const button of printable.querySelectorAll("button")) {
		const cell = button.closest("td");
		if (cell || button.hasAttribute("data-providers-model-trigger")) {
			const label = document.createElement("span");
			label.textContent = button.textContent;
			if (cell) label.className = button.className;
			button.replaceWith(label);
		} else button.remove();
	}
	for (const select of printable.querySelectorAll("select")) {
		const label = document.createElement("span");
		label.textContent = select.selectedOptions[0]?.textContent ?? "";
		select.replaceWith(label);
	}
	for (const area of printable.querySelectorAll("textarea")) {
		if (!area.value.trim()) area.remove();
		else {
			const text = document.createElement("p");
			text.className = screen.briefPreview;
			text.style.whiteSpace = "pre-wrap";
			text.textContent = area.value;
			area.replaceWith(text);
		}
	}
	for (const control of printable.querySelectorAll("input, label:empty, form:empty")) control.remove();
	const close = () => {
		printable.remove();
		window.removeEventListener("afterprint", close);
		if (closePrint === close) closePrint = undefined;
	};
	closePrint = close;
	window.addEventListener("afterprint", close, { once: true });
	document.body.append(printable);
	try {
		window.print();
	} catch (error) {
		close();
		throw error;
	}
}

export function PrintBoard({ board }: { board: RefObject<HTMLDivElement | null> }) {
	const { t } = useMessages(messages);
	const [failed, setFailed] = useState<"printFailed" | "printPlanLoading">();
	return (
		<div className={screen.screenshot} data-screenshot-exclude="">
			<Button
				density="compact"
				hierarchy="secondary"
				iconStart={<DescriptionIcon />}
				onClick={() => {
					const node = board.current;
					if (node === null) return;
					const plan = node.querySelector<HTMLElement>("[data-print-plan]");
					if (Number(plan?.dataset.printPlan) > 0 && !plan?.querySelector("[data-plan] [data-passage]")) {
						setFailed("printPlanLoading");
						return;
					}
					setFailed(undefined);
					try {
						printBoard(node);
					} catch {
						setFailed("printFailed");
					}
				}}
			>
				{t("printPdf")}
			</Button>
			{failed && (
				<div className={screen.problem} role="alert">
					{t(failed)}
				</div>
			)}
		</div>
	);
}
