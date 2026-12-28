// Where each table was made, and in whose name its agents' sessions are made: the person who made it, else the plugin.
import { type FacetHost, method, obj, type PiRoamPrincipal, str } from "@earendil-works/pi-roam/v1";
import { TableId } from "./contract.ts";
import { planTablePlugin } from "./plugin.ts";

const Home = obj({ workspace: str(), by: str() });

export const Homes = planTablePlugin.local("homes", {
	version: 1,
	params: {},
	members: {
		of: method(obj({ table: TableId }), Home),
		set: method(obj({ table: TableId, workspace: str(), by: str() })),
		clear: method(obj({ table: TableId })),
	},
});

const Rows = planTablePlugin.table("homes", {
	version: 1,
	columns: { table: TableId, workspace: str(), by: str() },
	key: ["table"],
});

export function serveHomes(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Homes, (_params, self) => {
		const rows = self.table(Rows);
		return {
			of: ({ table }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { table });
					return { workspace: row?.workspace ?? "", by: row?.by ?? "" };
				}, ctx),
			set: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, row);
					return null;
				}, ctx),
			clear: ({ table }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { table });
					return null;
				}, ctx),
		};
	});
}
