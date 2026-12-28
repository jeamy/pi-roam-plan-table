// The table's page on a real Pi: the start form, and the work once it runs.
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { fireEvent, waitFor } from "@testing-library/dom";
import { TableKind, TableView } from "../contract.ts";

it("offers three agents and three rounds, and starts only with a brief and a model for each", async () => {
	const page = await componentPage({ as: "editor" });
	page.show(await page.make(TableKind, { name: "Trip" }), TableView);
	const start = await page.screen.findByRole("button", { name: /^Start/ });
	assert.equal(document.querySelectorAll("[data-seat]").length, 3);
	assert.equal((page.screen.getByLabelText("Rounds") as HTMLSelectElement).value, "3");
	await page.user.type(page.screen.getByLabelText("What is to be planned?"), "A trip");
	assert.ok((start as HTMLButtonElement).disabled, "no models yet");
	fireEvent.change(page.screen.getByLabelText("Number of agents"), { target: { value: "4" } });
	await waitFor(() => assert.equal(document.querySelectorAll("[data-seat]").length, 4));
});

it("shows a Viewer that the table hasn't started", async () => {
	const page = await componentPage({ as: "viewer" });
	page.show(await page.make(TableKind, { name: "Trip" }), TableView);
	await page.screen.findByText("The table hasn't started yet.");
});
