import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import * as journal from "../lib/api/adjustment-journal";
import { AdjustmentJournalPanel } from "./adjustment-journal-panel";

const tenant = { tenantId: "tenant", tenantName: "Test", tenantSlug: "test" };
const folder = { id: "folder", tenantId: tenant.tenantId, name: "Exercice", status: "DRAFT",
  periodStartOn: "2025-01-01", periodEndOn: "2025-12-31", externalRef: null };
const mapping = { closingFolderId: folder.id, latestImportVersion: 1, targets: [], mappings: [],
  lines: [{ accountCode: "1000", accountLabel: "Banque", debit: "0", credit: "0" }],
  summary: { total: 1, mapped: 0, unmapped: 1 } };

function openJournal(history: journal.PostedAdjustment[]) {
  vi.spyOn(journal, "listDrafts").mockResolvedValue({ ok: true, value: [] });
  vi.spyOn(journal, "postingHistory").mockResolvedValue({ ok: true, value: history });
  vi.spyOn(journal, "preparationBasis").mockResolvedValue({ ok: true, value: {
    basis: { importVersion: 1, hash: "a".repeat(64), openDrafts: [] }, last: null, dispositions: [] } });
  render(<AdjustmentJournalPanel active tenant={tenant} folder={folder} mapping={mapping}
    requestedAccount="1000" writable={false} postingEnabled />);
}

it("conserve le compte demandé lorsque le journal est vide", async () => {
  openJournal([]);
  expect(await screen.findByLabelText("Filtrer par compte")).toHaveValue("1000");
  expect(screen.queryByRole("row")).toBeNull();
});

it("permet de filtrer une écriture historique sans brouillon ni compte courant", async () => {
  const id = crypto.randomUUID();
  openJournal([{ id, commandId: id, authorId: id, importVersion: 1, journalRevision: 1, kind: "APPLY",
    previewHash: "b".repeat(64), savedAt: "2025-01-01T00:00:00Z",
    intent: { draftId: id, draftRevision: 1, originalId: null, date: "2025-01-01", reason: "Test" },
    lines: [{ accountCode: "3100", debit: "1.00", credit: "0" }] }]);
  const filter = await screen.findByLabelText("Filtrer par compte");
  await screen.findByRole("option", { name: "3100" });
  expect(screen.queryByRole("button", { name: "Écriture" })).toBeNull();
  await userEvent.setup().selectOptions(filter, "3100");
  expect(screen.getByRole("button", { name: "Écriture" })).toBeVisible();
});
