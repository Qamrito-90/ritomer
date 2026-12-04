import { describe, expect, it } from "vitest";
import { loadClosingFolderShellState } from "./closing-folders";

const tenant = { tenantId: "tenant-1", tenantName: "Fiduciaire", tenantSlug: "fiduciaire" };
const folder = {
  id: "folder-1", tenantId: tenant.tenantId, name: "Clôture", periodStartOn: "2025-01-01",
  periodEndOn: "2025-12-31", status: "DRAFT"
};

function load(body: unknown) {
  return loadClosingFolderShellState(folder.id, tenant, async () => Response.json(body));
}

describe("lecture du dossier depuis l’API", () => {
  it("normalise la référence externe omise par Jackson à null", async () => {
    expect(await load(folder)).toEqual({ kind: "ready", closingFolder: { ...folder, externalRef: null } });
  });

  it("refuse encore un nom manquant et une référence de type invalide", async () => {
    expect(await load({ ...folder, name: undefined })).toEqual({ kind: "unavailable" });
    expect(await load({ ...folder, externalRef: 42 })).toEqual({ kind: "unavailable" });
  });
});
