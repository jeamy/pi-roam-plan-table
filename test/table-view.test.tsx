// The table's page on a real Pi: the start form, and the work once it runs.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { componentOf } from "@earendil-works/pi-roam/v1/web";
import { ModelPicker } from "@earendil-works/pi-roam/v1/web/providers";
import { fireEvent, waitFor } from "@testing-library/dom";
import { unzipSync } from "fflate";
import { TableKind, TableView } from "../contract.ts";
import { RoundControls } from "../round-controls.tsx";
import { NEW_TABLE, reduce } from "../rules.ts";
import styles from "../table.module.css";
import { TablePicture } from "../table-picture.tsx";

it("offers three agents and three rounds, and starts only with a brief and a model for each", async () => {
	const page = await componentPage({ as: "editor" });
	page.show(await page.make(TableKind, { name: "Trip" }), TableView);
	const start = await page.screen.findByRole("button", { name: /^Start/ });
	assert.equal(document.querySelectorAll("[data-seat]").length, 3);
	assert.equal((page.screen.getByLabelText("Rounds") as HTMLSelectElement).value, "3");
	await page.user.type(page.screen.getByLabelText("What is to be planned?"), "A trip");
	assert.ok((start as HTMLButtonElement).disabled, "no models yet");
	await page.user.click(page.screen.getByRole("button", { name: "Remove agent 2" }));
	await waitFor(() => assert.equal(document.querySelectorAll("[data-seat]").length, 2));
	assert.equal(page.screen.queryByRole("button", { name: /Remove agent/ }), null);
	assert.ok(page.screen.getByText("At most 6 turns."));
	for (let n = 3; n <= 6; n += 1) {
		await page.user.click(page.screen.getByRole("button", { name: "Add agent" }));
		await waitFor(() => assert.equal(document.querySelectorAll("[data-seat]").length, n));
	}
	assert.equal(page.screen.queryByRole("button", { name: "Add agent" }), null);
	assert.ok(page.screen.getByText("At most 18 turns."));
	assert.equal((page.screen.getByLabelText("What is to be planned?") as HTMLTextAreaElement).value, "A trip");
});

it("updates the run budget and changes only the board style", async () => {
	const page = await componentPage({ as: "editor" });
	page.show(await page.make(TableKind, { name: "Trip" }), TableView);
	const rounds = await page.screen.findByLabelText("Rounds");
	fireEvent.change(rounds, { target: { value: "5" } });
	await page.screen.findByText("At most 15 turns.");
	const style = page.screen.getByLabelText("Board style");
	const board = document.querySelector<HTMLElement>("[data-plan-table]")!;
	for (const look of ["neon", "flight", "pi"]) {
		fireEvent.change(style, { target: { value: look } });
		await waitFor(() => assert.equal(board.dataset.boardLook, look));
		assert.equal((rounds as HTMLSelectElement).value, "5");
	}
	assert.ok((page.screen.getByRole("button", { name: "Move agent 1 earlier" }) as HTMLButtonElement).disabled);
	assert.ok((page.screen.getByRole("button", { name: "Move agent 3 later" }) as HTMLButtonElement).disabled);
});

it("moves the chosen models between seats without changing the order of the seat numbers", async () => {
	const page = await componentPage({
		components: [
			componentOf(
				ModelPicker,
				({ value, onChange }) => (
					<select
						aria-label="Test model"
						value={value?.model ?? ""}
						onChange={(event) => {
							onChange?.({ provider: "demo", model: event.currentTarget.value, thinking: "off" } as ModelChoice);
						}}
					>
						<option value="">None</option>
						<option value="draft">Draft</option>
						<option value="review">Review</option>
					</select>
				),
				{ replaces: true },
			),
		],
	});
	page.show(await page.make(TableKind, { name: "Trip" }), TableView);
	await page.screen.findByRole("button", { name: "Move agent 1 later" });
	const model = (at: number) => document.querySelector<HTMLSelectElement>(`[data-seat="${at}"] select`)!;
	fireEvent.change(model(0), { target: { value: "draft" } });
	fireEvent.change(model(1), { target: { value: "review" } });
	await waitFor(() => assert.equal(model(1).value, "review"));
	await page.user.click(page.screen.getByRole("button", { name: "Move agent 1 later" }));
	await waitFor(() => assert.deepEqual([model(0).value, model(1).value], ["review", "draft"]));
});

it("shows a Viewer that the table hasn't started", async () => {
	const page = await componentPage({ as: "viewer" });
	page.show(await page.make(TableKind, { name: "Trip" }), TableView);
	await page.screen.findByText("The table hasn't started yet.");
});

it("uses the English brand and German controls on a narrow screen", async () => {
	const page = await componentPage({
		as: "editor",
		language: "de",
		viewport: { width: 360, height: 800, phone: true },
	});
	page.show(await page.make(TableKind, { name: "Urlaub" }), TableView);
	await page.screen.findByRole("heading", { name: "Planungsrunde einrichten" });
	await page.user.click(page.screen.getByRole("button", { name: "Agent hinzufügen" }));
	await waitFor(() => assert.equal(document.querySelectorAll("[data-seat]").length, 4));
	assert.equal(document.querySelector("[data-plan-table]")?.textContent?.includes("Plan Table"), true);
	const board = document.querySelector<HTMLElement>("[data-plan-table]")!;
	assert.ok(board.scrollWidth <= board.clientWidth + 1, "the board must not scroll sideways on a phone");
});

it("marks only the active seat and opens the version from the turn matrix", async () => {
	const page = await componentPage({ colorScheme: "dark" });
	const model = { provider: "demo", model: "draft", thinking: "off" } as ModelChoice;
	const started = reduce(
		NEW_TABLE,
		{ kind: "start", models: [model, model], rounds: 2, brief: "A trip", startedBy: "test" },
		1,
	)!;
	const state = reduce(
		started,
		{
			kind: "answered",
			turn: 0,
			attempt: started.attempt,
			same: false,
			answer: { summary: "Drafted", findings: "", plan: "# First draft" },
		},
		2,
	)!;
	let picked = 0;
	page.render(
		<TablePicture
			onPick={(version) => {
				picked = version;
			}}
			selectedVersion={1}
			state={state}
		/>,
	);
	await page.screen.findByText("Taking a turn");
	assert.equal(document.querySelector('[data-seat-tone="active"]')?.getAttribute("data-seat"), "1");
	assert.equal(document.querySelector('[data-seat-tone="done"]')?.getAttribute("data-seat"), "0");
	const version = page.screen.getByRole("button", { name: "Version 1" });
	assert.equal(version.getAttribute("aria-pressed"), "true");
	await page.user.click(version);
	assert.equal(picked, 1);
});

it("offers optional round instructions, and starts only after confirmation", async () => {
	const page = await componentPage({ language: "de" });
	const starts: { rounds: number; text: string }[] = [];
	page.render(<RoundControls pending={false} onStart={(rounds, text) => starts.push({ rounds, text })} />);
	const more = await page.screen.findByRole("button", { name: "Weiter für" });
	assert.equal(page.screen.queryByRole("textbox"), null);
	await page.user.click(more);
	const input = page.screen.getByRole("textbox", { name: "Weitere Anweisungen (optional)" });
	assert.equal(document.activeElement, input);
	assert.deepEqual(starts, []);
	await page.user.type(input, "Nicht senden");
	await page.user.click(page.screen.getByRole("button", { name: "Abbrechen" }));
	assert.equal(page.screen.queryByRole("textbox"), null);
	assert.equal(document.activeElement, more);
	assert.deepEqual(starts, []);
	await page.user.click(more);
	await page.user.type(page.screen.getByRole("textbox"), "  PDF prüfen  ");
	fireEvent.change(page.screen.getByLabelText("Runden"), { target: { value: "2" } });
	await page.user.click(page.screen.getByRole("button", { name: "2 weitere Runden starten" }));
	assert.deepEqual(starts, [{ rounds: 2, text: "PDF prüfen" }]);
	await page.user.click(page.screen.getByRole("button", { name: "Abbrechen" }));
	await page.user.click(more);
	await page.user.click(page.screen.getByRole("button", { name: "2 weitere Runden starten" }));
	assert.deepEqual(starts.at(-1), { rounds: 2, text: "" });
});

it("downloads a PNG of the whole board, beyond the visible scroll area", async () => {
	const page = await componentPage({ as: "viewer", viewport: { width: 900, height: 600, phone: false } });
	page.show(await page.make(TableKind, { name: "Trip" }), TableView);
	const button = await page.screen.findByRole("button", { name: "Save screenshot" });
	const board = document.querySelector<HTMLElement>("[data-plan-table]")!;
	const marker = document.createElement("div");
	marker.style.cssText = "height: 850px; background: rgb(30, 180, 90);";
	board.append(marker);
	assert.ok(board.scrollHeight > board.clientHeight);
	let output: Blob | undefined;
	let filename: string | undefined;
	const createURL = URL.createObjectURL;
	const receive = (event: MouseEvent) => {
		if (event.target instanceof HTMLAnchorElement && event.target.download.endsWith(".png")) {
			filename = event.target.download;
			event.preventDefault();
		}
	};
	document.addEventListener("click", receive);
	URL.createObjectURL = (blob) => {
		if (blob instanceof Blob && blob.type === "image/png") output = blob;
		return createURL.call(URL, blob);
	};
	try {
		await page.user.click(button);
		await waitFor(() => assert.match(filename ?? "", /^plan-table-.*\.png$/));
		assert.ok(output);
		const image = await createImageBitmap(output);
		try {
			assert.ok(image.height >= board.scrollHeight);
			const canvas = new OffscreenCanvas(image.width, image.height);
			const context = canvas.getContext("2d")!;
			context.drawImage(image, 0, 0);
			const y = Math.floor((board.scrollHeight - 80) * (image.height / board.scrollHeight));
			assert.deepEqual([...context.getImageData(Math.floor(image.width / 2), y, 1, 1).data], [30, 180, 90, 255]);
		} finally {
			image.close();
		}
	} finally {
		URL.createObjectURL = createURL;
		document.removeEventListener("click", receive);
		marker.remove();
	}
});

it("splits a long board into sharp, ordered PNG strips in one ZIP download", async () => {
	const page = await componentPage({ as: "viewer", viewport: { width: 900, height: 600, phone: false } });
	page.show(await page.make(TableKind, { name: "Trip" }), TableView);
	const button = await page.screen.findByRole("button", { name: "Save screenshot" });
	const board = button.closest<HTMLElement>("[data-plan-table]")!;
	const markers = ["#884455", "#1188aa", "#2e9c40"].map((color) => {
		const block = document.createElement("div");
		block.style.cssText = `height: 1850px; background: ${color}`;
		board.append(block);
		return block;
	});
	let output: Blob | undefined;
	let filename: string | undefined;
	const createURL = URL.createObjectURL;
	const receive = (event: MouseEvent) => {
		if (event.target instanceof HTMLAnchorElement && event.target.download.endsWith(".zip")) {
			filename = event.target.download;
			event.preventDefault();
		}
	};
	document.addEventListener("click", receive);
	URL.createObjectURL = (blob) => {
		if (blob instanceof Blob && blob.type === "application/zip") output = blob;
		return createURL.call(URL, blob);
	};
	try {
		await page.user.click(button);
		await waitFor(() => assert.match(filename ?? "", /^plan-table-.*\.zip$/), { timeout: 15_000 });
		assert.ok(output);
		const files = unzipSync(new Uint8Array(await output.arrayBuffer()));
		assert.deepEqual(Object.keys(files), [
			"plan-table-01.png",
			"plan-table-02.png",
			"plan-table-03.png",
			"plan-table-04.png",
		]);
		const sample = new OffscreenCanvas(1, 1).getContext("2d")!;
		for (const [file, color] of [
			["plan-table-01.png", [136, 68, 85, 255]],
			["plan-table-04.png", [46, 156, 64, 255]],
		] as const) {
			const image = await createImageBitmap(new Blob([new Uint8Array(files[file]!)]));
			try {
				assert.equal(image.width, board.clientWidth * 2);
				sample.drawImage(image, Math.floor(image.width / 2), 300, 1, 1, 0, 0, 1, 1);
				assert.deepEqual([...sample.getImageData(0, 0, 1, 1).data], color);
			} finally {
				image.close();
			}
		}
	} finally {
		URL.createObjectURL = createURL;
		document.removeEventListener("click", receive);
		for (const block of markers) block.remove();
	}
});

it("prints only a temporary paper layout, not the live app", async () => {
	const page = await componentPage({ as: "viewer" });
	page.show(await page.make(TableKind, { name: "Trip" }), TableView);
	const print = await page.screen.findByRole("button", { name: "Print / save PDF" });
	const board = print.closest<HTMLElement>("[data-plan-table]")!;
	const header = document.createElement("header");
	header.className = styles.head;
	header.textContent = "Table status";
	const brief = document.createElement("details");
	brief.className = styles.briefPreview;
	const heading = document.createElement("summary");
	heading.textContent = "Brief appendix";
	const briefText = document.createElement("p");
	briefText.textContent = "A long planning brief. ".repeat(200);
	brief.append(heading, briefText);
	header.append(brief);
	const columns = document.createElement("div");
	columns.className = styles.columns;
	const plan = document.createElement("section");
	plan.dataset.printPlan = "4";
	const whole = document.createElement("div");
	whole.dataset.plan = "4";
	whole.hidden = true;
	const passage = document.createElement("p");
	passage.dataset.passage = "0";
	passage.textContent = "Plan content";
	whole.append(passage);
	const diff = document.createElement("div");
	diff.dataset.printExclude = "";
	diff.textContent = "Diff or unsaved draft";
	plan.append(diff, whole);
	const history = document.createElement("section");
	history.dataset.printActivity = "";
	history.textContent = "Turn history";
	columns.append(plan, history);
	board.append(header, columns);
	const normalPrint = window.print;
	let copy: HTMLElement | null = null;
	window.print = () => {
		copy = document.querySelector("body > [data-plan-table-print]");
	};
	try {
		await page.user.click(print);
		assert.ok(copy);
		const paper = copy as HTMLElement;
		assert.equal(getComputedStyle(paper).display, "none", "not visible in the interactive page");
		assert.ok(paper.textContent?.includes("The table hasn't started yet."));
		assert.equal(paper.querySelectorAll("button").length, 0);
		assert.deepEqual(
			[...paper.children].slice(-4).map((child) => child.textContent?.slice(0, 14)),
			["Table status", "Plan content", "Brief appendix", "Turn history"],
		);
		assert.ok(paper.textContent?.includes(briefText.textContent));
		assert.equal(paper.querySelector("[data-plan]")?.hasAttribute("hidden"), false);
		assert.ok(!paper.textContent?.includes("Diff or unsaved draft"));
		assert.equal(whole.hidden, true, "printing does not change the view on screen");
		assert.ok(header.contains(brief), "the live planning brief stays in its original place");
		window.dispatchEvent(new Event("afterprint"));
		assert.equal(document.querySelector("[data-plan-table-print]"), null);
		assert.ok(print.isConnected, "the original table stays open");
	} finally {
		window.print = normalPrint;
		window.dispatchEvent(new Event("afterprint"));
	}
});
