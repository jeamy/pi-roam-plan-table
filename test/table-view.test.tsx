// The table's page on a real Pi: the start form, and the work once it runs.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { TableKind, TableView } from "../contract.ts";
import { NEW_TABLE, reduce } from "../rules.ts";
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
			state={state}
		/>,
	);
	await page.screen.findByText("Taking a turn");
	assert.equal(document.querySelector('[data-seat-tone="active"]')?.getAttribute("data-seat"), "1");
	assert.equal(document.querySelector('[data-seat-tone="done"]')?.getAttribute("data-seat"), "0");
	await page.user.click(page.screen.getByRole("button", { name: "Version 1" }));
	assert.equal(picked, 1);
});
