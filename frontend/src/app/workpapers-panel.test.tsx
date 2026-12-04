import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mayLeaveWorkspace } from "./dossier-view-preferences";
import { WorkpapersPanel } from "./workpapers-panel";
import {
  downloadWorkpaperDocument,
  loadWorkpapersShellState,
  reviewDocumentVerificationDecision,
  reviewWorkpaperDecision,
  uploadWorkpaperDocument,
  upsertWorkpaper,
  type ClosingWorkpapersReadModel,
  type DownloadWorkpaperDocumentState,
  type ReviewDocumentVerificationDecisionState,
  type ReviewWorkpaperDecisionState,
  type UploadWorkpaperDocumentState,
  type WorkpaperEvidence,
  type WorkpapersShellState
} from "../lib/api/workpapers";
import type { EffectiveRolesHint } from "../lib/api/me";

vi.mock("../lib/api/workpapers", async () => {
  const actual = await vi.importActual<typeof import("../lib/api/workpapers")>(
    "../lib/api/workpapers"
  );

  return {
    ...actual,
    downloadWorkpaperDocument: vi.fn(),
    loadWorkpapersShellState: vi.fn(),
    reviewDocumentVerificationDecision: vi.fn(),
    reviewWorkpaperDecision: vi.fn(),
    uploadWorkpaperDocument: vi.fn(),
    upsertWorkpaper: vi.fn()
  };
});

const ACTIVE_TENANT = {
  tenantId: "11111111-1111-1111-1111-111111111111",
  tenantSlug: "tenant-alpha",
  tenantName: "Tenant Alpha"
};

const CLOSING_FOLDER = {
  id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
  tenantId: ACTIVE_TENANT.tenantId,
  name: "Closing FY26",
  periodStartOn: "2026-01-01",
  periodEndOn: "2026-12-31",
  externalRef: "EXT-26",
  status: "DRAFT"
};

type WorkpaperDocument = {
  id?: unknown;
  fileName: string;
  mediaType: string;
  sourceLabel: string;
  verificationStatus: "UNVERIFIED" | "VERIFIED" | "REJECTED";
  reviewComment: string | null;
};

type WorkpaperDetails = {
  status: "DRAFT" | "READY_FOR_REVIEW" | "CHANGES_REQUESTED" | "REVIEWED";
  noteText: string;
  reviewComment?: string | null;
  evidences: WorkpaperEvidence[];
};

type WorkpaperItem = ClosingWorkpapersReadModel["items"][number];
type LoadedWorkpapersShellState = Exclude<WorkpapersShellState, { kind: "loading" }>;

function createEvidence(overrides: Partial<WorkpaperEvidence> = {}): WorkpaperEvidence {
  return {
    position: 1,
    fileName: "support.pdf",
    mediaType: "application/pdf",
    documentDate: "2026-01-31",
    sourceLabel: "ERP",
    verificationStatus: "UNVERIFIED",
    externalReference: null,
    checksumSha256: null,
    ...overrides
  };
}

function createDocument(overrides: Partial<WorkpaperDocument> = {}): WorkpaperDocument {
  return {
    id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1",
    fileName: "support.pdf",
    mediaType: "application/pdf",
    sourceLabel: "ERP",
    verificationStatus: "UNVERIFIED",
    reviewComment: null,
    ...overrides
  };
}

function summarizeDocuments(documents: WorkpaperDocument[]) {
  return {
    documentsCount: documents.length,
    unverifiedCount: documents.filter((document) => document.verificationStatus === "UNVERIFIED")
      .length,
    verifiedCount: documents.filter((document) => document.verificationStatus === "VERIFIED")
      .length,
    rejectedCount: documents.filter((document) => document.verificationStatus === "REJECTED")
      .length
  };
}

function createWorkpaperDetails(overrides: Partial<WorkpaperDetails> = {}): WorkpaperDetails {
  return {
    status: "DRAFT",
    noteText: "Cash tie-out",
    evidences: [createEvidence()],
    ...overrides
  };
}

function createCurrentItem({
  anchorCode = "BS.ASSET.CURRENT_SECTION",
  anchorLabel = "Current assets",
  statementKind = "BALANCE_SHEET",
  breakdownType = "SECTION",
  workpaper = null,
  documents,
  documentVerificationSummary
}: Partial<WorkpaperItem> = {}): WorkpaperItem {
  const resolvedDocuments = workpaper === null ? [] : (documents ?? []);

  return {
    anchorCode,
    anchorLabel,
    statementKind,
    breakdownType,
    isCurrentStructure: true,
    workpaper,
    documents: resolvedDocuments,
    documentVerificationSummary:
      workpaper === null
        ? null
        : (documentVerificationSummary ?? summarizeDocuments(resolvedDocuments))
  };
}

function createStaleItem({
  anchorCode = "BS.ASSET.LEGACY_BUCKET_FALLBACK",
  anchorLabel = "Legacy bucket",
  statementKind = "BALANCE_SHEET",
  breakdownType = "LEGACY_BUCKET_FALLBACK",
  workpaper = createWorkpaperDetails({
    status: "REVIEWED",
    noteText: "Legacy support"
  }),
  documents = [createDocument({ fileName: "legacy.pdf", verificationStatus: "VERIFIED" })],
  documentVerificationSummary
}: Partial<WorkpaperItem> = {}): WorkpaperItem {
  return {
    anchorCode,
    anchorLabel,
    statementKind,
    breakdownType,
    isCurrentStructure: false,
    workpaper,
    documents,
    documentVerificationSummary: documentVerificationSummary ?? summarizeDocuments(documents)
  };
}

function createWorkpapersModel({
  closingFolderStatus = "DRAFT",
  readiness = "READY",
  items = [],
  staleWorkpapers = []
}: Partial<ClosingWorkpapersReadModel> = {}): ClosingWorkpapersReadModel {
  return {
    closingFolderId: CLOSING_FOLDER.id,
    closingFolderStatus,
    readiness,
    summaryCounts: {
      totalCurrentAnchors: items.length,
      withWorkpaperCount: items.filter((item) => item.workpaper !== null).length,
      readyForReviewCount: items.filter(
        (item) => item.workpaper?.status === "READY_FOR_REVIEW"
      ).length,
      reviewedCount: items.filter((item) => item.workpaper?.status === "REVIEWED").length,
      staleCount: staleWorkpapers.length,
      missingCount: items.filter((item) => item.workpaper === null).length
    },
    items,
    staleWorkpapers
  };
}

function createReadyState(
  workpapers: ClosingWorkpapersReadModel = createWorkpapersModel()
): LoadedWorkpapersShellState {
  return { kind: "ready", workpapers };
}

function createUploadFile(
  fileName = "support.pdf",
  type = "application/pdf",
  contents = "pdf-content"
) {
  return new File([contents], fileName, { type });
}

function renderPanel({
  effectiveRoles = ["ACCOUNTANT"],
  initialState = createReadyState()
}: {
  effectiveRoles?: EffectiveRolesHint;
  initialState?: WorkpapersShellState;
} = {}) {
  return render(
    <WorkpapersPanel
      activeTenant={ACTIVE_TENANT}
      closingFolder={CLOSING_FOLDER}
      closingFolderId={CLOSING_FOLDER.id}
      effectiveRoles={effectiveRoles}
      initialState={initialState}
    />
  );
}

function getWorkpaperCard(anchorCode: string) {
  return screen.getByLabelText(new RegExp(`code canonique ${escapeRegExp(anchorCode)}`));
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

describe("workpapers panel", () => {
  const mockedDownload = vi.mocked(downloadWorkpaperDocument);
  const mockedLoadWorkpapers = vi.mocked(loadWorkpapersShellState);
  const mockedReviewDecision = vi.mocked(reviewDocumentVerificationDecision);
  const mockedReviewWorkpaperDecision = vi.mocked(reviewWorkpaperDecision);
  const mockedUpload = vi.mocked(uploadWorkpaperDocument);
  const mockedUpsert = vi.mocked(upsertWorkpaper);

  beforeEach(() => {
    mockedDownload.mockReset();
    mockedLoadWorkpapers.mockReset();
    mockedReviewDecision.mockReset();
    mockedReviewWorkpaperDecision.mockReset();
    mockedUpload.mockReset();
    mockedUpsert.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders business rubric labels before canonical codes and uses a safe unknown-code fallback", () => {
    renderPanel({
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              anchorCode: "BS.ASSET.CURRENT_SECTION",
              anchorLabel: "Current assets",
              workpaper: createWorkpaperDetails({
                status: "READY_FOR_REVIEW",
                noteText: "Ready note"
              }),
              documents: [
                createDocument({
                  verificationStatus: "REJECTED"
                })
              ]
            }),
            createCurrentItem({
              anchorCode: "PL.REVENUE.OPERATING_SECTION",
              anchorLabel: "Operating revenue",
              statementKind: "INCOME_STATEMENT",
              workpaper: null
            }),
            createCurrentItem({
              anchorCode: "BS.ASSET.UNKNOWN",
              anchorLabel: "Do not translate me",
              workpaper: null
            })
          ]
        })
      )
    });

    const currentAssetsCard = getWorkpaperCard("BS.ASSET.CURRENT_SECTION");
    expect(currentAssetsCard).toHaveAccessibleName(
      "Actifs circulants, code canonique BS.ASSET.CURRENT_SECTION"
    );
    expect(currentAssetsCard).toHaveTextContent("Actifs circulants");
    expect(currentAssetsCard).toHaveTextContent("Code canonique : BS.ASSET.CURRENT_SECTION");
    expect(currentAssetsCard).toHaveTextContent("Libellé source : Current assets");
    expect(currentAssetsCard).toHaveTextContent("Prête pour revue");
    expect(currentAssetsCard).toHaveTextContent("Rejetée");
    expect(currentAssetsCard).not.toHaveTextContent("READY_FOR_REVIEW");
    expect(currentAssetsCard).not.toHaveTextContent("BALANCE_SHEET");
    expect(currentAssetsCard).not.toHaveTextContent("LEGACY_BUCKET_FALLBACK");

    const operatingRevenueCard = getWorkpaperCard("PL.REVENUE.OPERATING_SECTION");
    expect(operatingRevenueCard).toHaveTextContent("Produits d'exploitation");
    expect(operatingRevenueCard).toHaveTextContent(
      "Code canonique : PL.REVENUE.OPERATING_SECTION"
    );

    const unknownCard = getWorkpaperCard("BS.ASSET.UNKNOWN");
    expect(unknownCard).toHaveAccessibleName(
      "Rubrique non reconnue, code canonique BS.ASSET.UNKNOWN"
    );
    expect(unknownCard).toHaveTextContent("Rubrique non reconnue");
    expect(unknownCard).toHaveTextContent("Libellé source : Do not translate me");
    expect(unknownCard).toHaveTextContent("Code canonique : BS.ASSET.UNKNOWN");
    expect(unknownCard).not.toHaveTextContent("Actifs circulants");
  });

  it("renders useful empty states for current rubrics and attached evidence", () => {
    renderPanel({
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              anchorCode: "BS.ASSET.CURRENT_SECTION",
              anchorLabel: "Current assets",
              workpaper: createWorkpaperDetails({
                status: "DRAFT",
                noteText: "Draft note"
              }),
              documents: []
            })
          ]
        })
      )
    });

    expect(screen.queryByText("Aucune rubrique à documenter")).not.toBeInTheDocument();
    expect(screen.getAllByText("Aucune pièce justificative jointe")).toHaveLength(2);

    renderPanel({
      initialState: createReadyState(createWorkpapersModel())
    });

    expect(screen.getAllByText("Aucune rubrique à documenter")).toHaveLength(2);
  });

  it("renders the nominal maker and upload blocks, keeps stale items read-only, and preserves download visibility on stale documents", () => {
    const workpapers = createWorkpapersModel({
      items: [
        createCurrentItem({
          anchorCode: "PL.REVENUE.NEW",
          anchorLabel: "Revenue new",
          statementKind: "INCOME_STATEMENT",
          breakdownType: "LEGACY_BUCKET_FALLBACK",
          workpaper: null
        }),
        createCurrentItem({
          anchorCode: "BS.ASSET.DRAFT",
          anchorLabel: "Current assets draft",
          workpaper: createWorkpaperDetails({
            status: "DRAFT",
            noteText: "Draft note"
          }),
          documents: [
            createDocument({
              id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeed1",
              fileName: "draft-support.pdf"
            })
          ]
        }),
        createCurrentItem({
          anchorCode: "BS.ASSET.CHANGES",
          anchorLabel: "Current assets changes",
          workpaper: createWorkpaperDetails({
            status: "CHANGES_REQUESTED",
            noteText: "Needs update"
          })
        }),
        createCurrentItem({
          anchorCode: "BS.ASSET.READY",
          anchorLabel: "Current assets ready",
          workpaper: createWorkpaperDetails({
            status: "READY_FOR_REVIEW",
            noteText: "Ready for review"
          })
        }),
        createCurrentItem({
          anchorCode: "BS.ASSET.REVIEWED",
          anchorLabel: "Current assets reviewed",
          workpaper: createWorkpaperDetails({
            status: "REVIEWED",
            noteText: "Reviewed note"
          })
        })
      ],
      staleWorkpapers: [
        createStaleItem({
          anchorCode: "BS.ASSET.STALE",
          anchorLabel: "Legacy bucket stale",
          documents: [
            createDocument({
              id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeed2",
              fileName: "legacy-stale.pdf",
              verificationStatus: "VERIFIED"
            })
          ]
        })
      ]
    });

    renderPanel({ initialState: createReadyState(workpapers) });

    const newCard = getWorkpaperCard("PL.REVENUE.NEW");
    const draftCard = getWorkpaperCard("BS.ASSET.DRAFT");
    const changesCard = getWorkpaperCard("BS.ASSET.CHANGES");
    const readyCard = getWorkpaperCard("BS.ASSET.READY");
    const reviewedCard = getWorkpaperCard("BS.ASSET.REVIEWED");
    const staleCard = getWorkpaperCard("BS.ASSET.STALE");

    expect(
      screen.getByText(
        "Prochaine action : completer les rubriques sans justification, joindre les pieces utiles, puis envoyer les preuves pretes en revue."
      )
    ).toBeInTheDocument();
    expect(
      screen.getAllByText(/Ancienne rubrique en lecture seule : justification/)
    ).toHaveLength(2);

    expect(within(newCard).getByLabelText("Note de justification")).toHaveValue("");
    expect(within(newCard).getByLabelText("Statut de justification")).toHaveValue("DRAFT");
    expect(
      within(newCard).getByText("ajout de piece disponible apres creation de la justification")
    ).toBeInTheDocument();
    expect(within(newCard).queryByText("Ajouter une piece")).not.toBeInTheDocument();
    expect(
      within(newCard).queryByRole("button", { name: "Ajouter la piece" })
    ).not.toBeInTheDocument();
    const emptySaveButton = within(newCard).getByRole("button", {
      name: "Enregistrer la justification"
    });
    expect(emptySaveButton).toBeDisabled();
    expect(emptySaveButton).toHaveAttribute("aria-describedby");
    expect(
      within(newCard).getByText("Ajoutez une justification avant d'enregistrer.")
    ).toBeInTheDocument();

    expect(within(draftCard).getByLabelText("Note de justification")).toHaveValue("Draft note");
    expect(within(draftCard).getByLabelText("Statut de justification")).toHaveValue("DRAFT");
    expect(within(draftCard).getByText("Ajouter une piece")).toBeInTheDocument();
    expect(within(draftCard).getByText("selectionner un fichier")).toBeInTheDocument();
    expect(
      within(draftCard).getByRole("button", { name: "Telecharger la piece" })
    ).toBeInTheDocument();
    expect(
      within(draftCard).getByRole("button", { name: "Ajouter la piece" })
    ).toBeDisabled();
    const unchangedSaveButton = within(draftCard).getByRole("button", {
      name: "Enregistrer la justification"
    });
    expect(unchangedSaveButton).toBeDisabled();
    expect(unchangedSaveButton).toHaveAttribute("aria-describedby");
    expect(within(draftCard).getByText("Aucune modification a enregistrer.")).toBeInTheDocument();

    expect(within(changesCard).getByLabelText("Note de justification")).toHaveValue("Needs update");
    expect(within(changesCard).getByLabelText("Statut de justification")).toHaveValue("DRAFT");
    expect(within(changesCard).getByText("Ajouter une piece")).toBeInTheDocument();
    expect(
      within(changesCard).getByRole("button", { name: "Enregistrer la justification" })
    ).toBeEnabled();

    expect(within(readyCard).getByText("justification en lecture seule")).toBeInTheDocument();
    expect(within(readyCard).queryByLabelText("Note de justification")).not.toBeInTheDocument();
    expect(
      within(readyCard).queryByRole("button", { name: "Ajouter la piece" })
    ).not.toBeInTheDocument();

    expect(within(reviewedCard).getByText("justification en lecture seule")).toBeInTheDocument();
    expect(within(reviewedCard).queryByLabelText("Note de justification")).not.toBeInTheDocument();
    expect(
      within(reviewedCard).queryByRole("button", { name: "Enregistrer la justification" })
    ).not.toBeInTheDocument();

    expect(within(staleCard).queryByLabelText("Note de justification")).not.toBeInTheDocument();
    expect(
      within(staleCard).queryByRole("button", { name: "Ajouter la piece" })
    ).not.toBeInTheDocument();
    expect(
      within(staleCard).getByRole("button", { name: "Telecharger la piece" })
    ).toBeInTheDocument();
  });

  it.each([
    {
      label: "effectiveRoles absent",
      effectiveRoles: null,
      message: "lecture seule",
      downloadVisible: false
    },
    {
      label: "effectiveRoles invalid",
      effectiveRoles: ["oops"] as unknown as EffectiveRolesHint,
      message: "lecture seule",
      downloadVisible: false
    },
    {
      label: "REVIEWER only",
      effectiveRoles: ["REVIEWER"],
      message: "lecture seule",
      downloadVisible: true
    },
    {
      label: "ARCHIVED",
      effectiveRoles: ["ACCOUNTANT"],
      initialState: createReadyState(
        createWorkpapersModel({
          closingFolderStatus: "ARCHIVED",
          items: [
            createCurrentItem({
              workpaper: createWorkpaperDetails({
                status: "DRAFT",
                noteText: "Archived support"
              }),
              documents: [
                createDocument({
                  id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeed4",
                  fileName: "archived-support.pdf"
                })
              ]
            })
          ]
        })
      ),
      message: "dossier archive, justification en lecture seule",
      downloadVisible: true
    },
    {
      label: "readiness blocked",
      effectiveRoles: ["ACCOUNTANT"],
      initialState: createReadyState(
        createWorkpapersModel({
          readiness: "BLOCKED",
          items: [
            createCurrentItem({
              workpaper: createWorkpaperDetails({
                status: "DRAFT",
                noteText: "Blocked support"
              }),
              documents: [
                createDocument({
                  id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeed5",
                  fileName: "blocked-support.pdf"
                })
              ]
            })
          ]
        })
      ),
      message: "justification non modifiable tant que les controles ne sont pas prets",
      downloadVisible: true
    }
  ])("keeps the block read-only for $label", ({ downloadVisible, effectiveRoles, initialState, message }) => {
    renderPanel({
      effectiveRoles,
      initialState:
        initialState ??
        createReadyState(
          createWorkpapersModel({
            items: [
              createCurrentItem({
                workpaper: createWorkpaperDetails({
                  status: "DRAFT",
                  noteText: "Cash tie-out"
                }),
                documents: [
                  createDocument({
                    id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeed3"
                  })
                ]
              })
            ]
          })
        )
    });

    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.queryByLabelText("Note de justification")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Statut de justification")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Fichier justificatif")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Enregistrer la justification" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Ajouter la piece" })
    ).not.toBeInTheDocument();

    if (downloadVisible) {
      expect(
        screen.getByRole("button", { name: "Telecharger la piece" })
      ).toBeInTheDocument();
    } else {
      expect(
        screen.queryByRole("button", { name: "Telecharger la piece" })
      ).not.toBeInTheDocument();
    }
  });

  it("renders document reviewer decision only for eligible current documents and never for stale documents", () => {
    const workpapers = createWorkpapersModel({
      items: [
        createCurrentItem({
          anchorCode: "BS.ASSET.READY",
          anchorLabel: "Current assets ready",
          workpaper: createWorkpaperDetails({
            status: "READY_FOR_REVIEW",
            noteText: "Ready"
          }),
          documents: [
            createDocument({
              id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee21",
              fileName: "eligible.pdf"
            })
          ]
        }),
        createCurrentItem({
          anchorCode: "BS.ASSET.DRAFT",
          anchorLabel: "Current assets draft",
          workpaper: createWorkpaperDetails({
            status: "DRAFT",
            noteText: "Draft"
          }),
          documents: [
            createDocument({
              id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee22",
              fileName: "draft.pdf"
            })
          ]
        })
      ],
      staleWorkpapers: [
        createStaleItem({
          anchorCode: "BS.ASSET.STALE",
          documents: [
            createDocument({
              id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee23",
              fileName: "stale.pdf"
            })
          ]
        })
      ]
    });

    renderPanel({ effectiveRoles: ["REVIEWER"], initialState: createReadyState(workpapers) });

    const eligibleCard = getWorkpaperCard("BS.ASSET.READY");
    const draftCard = getWorkpaperCard("BS.ASSET.DRAFT");
    const staleCard = getWorkpaperCard("BS.ASSET.STALE");

    expect(within(eligibleCard).getByText("Verification de la piece")).toBeInTheDocument();
    expect(within(eligibleCard).getByLabelText("Statut de verification")).toHaveValue(
      "VERIFIED"
    );
    expect(
      within(eligibleCard).getByRole("button", { name: "Enregistrer la verification" })
    ).toBeEnabled();
    expect(
      within(draftCard).getByText(
        "verification disponible quand la justification est prete pour revue"
      )
    ).toBeInTheDocument();
    expect(
      within(draftCard).queryByRole("button", { name: "Enregistrer la verification" })
    ).not.toBeInTheDocument();
    expect(within(staleCard).queryByText("Verification de la piece")).not.toBeInTheDocument();
    expect(
      within(staleCard).queryByRole("button", { name: "Enregistrer la verification" })
    ).not.toBeInTheDocument();
    expect(mockedReviewDecision).not.toHaveBeenCalled();
    expect(mockedLoadWorkpapers).not.toHaveBeenCalled();
  });

  it("uses the document verification status and review comment as the initial local decision draft", () => {
    renderPanel({
      effectiveRoles: ["MANAGER"],
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              workpaper: createWorkpaperDetails({
                status: "READY_FOR_REVIEW",
                noteText: "Ready"
              }),
              documents: [
                createDocument({
                  id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee24",
                  fileName: "verified.pdf",
                  verificationStatus: "VERIFIED"
                }),
                createDocument({
                  id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee25",
                  fileName: "rejected.pdf",
                  verificationStatus: "REJECTED",
                  reviewComment: "Piece illisible"
                })
              ]
            })
          ]
        })
      )
    });

    const card = getWorkpaperCard("BS.ASSET.CURRENT_SECTION");
    const decisions = within(card).getAllByLabelText("Statut de verification");

    expect(decisions[0]).toHaveValue("VERIFIED");
    expect(decisions[1]).toHaveValue("REJECTED");
    expect(within(card).getByLabelText("Commentaire de verification")).toHaveValue(
      "Piece illisible"
    );
  });

  it.each([
    {
      label: "ACCOUNTANT only",
      effectiveRoles: ["ACCOUNTANT"] as EffectiveRolesHint,
      workpapers: createWorkpapersModel({
        items: [
          createCurrentItem({
            workpaper: createWorkpaperDetails({
              status: "READY_FOR_REVIEW",
              noteText: "Ready"
            }),
            documents: [
              createDocument({
                id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee26"
              })
            ]
          })
        ]
      }),
      text: "verification de piece en lecture seule"
    },
    {
      label: "archived",
      effectiveRoles: ["ADMIN"] as EffectiveRolesHint,
      workpapers: createWorkpapersModel({
        closingFolderStatus: "ARCHIVED",
        items: [
          createCurrentItem({
            workpaper: createWorkpaperDetails({
              status: "READY_FOR_REVIEW",
              noteText: "Archived"
            }),
            documents: [
              createDocument({
                id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee27"
              })
            ]
          })
        ]
      }),
      text: "dossier archive, verification de piece en lecture seule"
    },
    {
      label: "readiness blocked",
      effectiveRoles: ["ADMIN"] as EffectiveRolesHint,
      workpapers: createWorkpapersModel({
        readiness: "BLOCKED",
        items: [
          createCurrentItem({
            workpaper: createWorkpaperDetails({
              status: "READY_FOR_REVIEW",
              noteText: "Blocked"
            }),
            documents: [
              createDocument({
                id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee28"
              })
            ]
          })
        ]
      }),
      text: "verification de piece non modifiable tant que les controles ne sont pas prets"
    },
    {
      label: "invalid document id",
      effectiveRoles: ["ADMIN"] as EffectiveRolesHint,
      workpapers: createWorkpapersModel({
        items: [
          createCurrentItem({
            workpaper: createWorkpaperDetails({
              status: "READY_FOR_REVIEW",
              noteText: "Ready"
            }),
            documents: [
              createDocument({
                id: "not-a-uuid"
              })
            ]
          })
        ]
      }),
      text: "verification de piece indisponible"
    }
  ])("does not render reviewer affordance or emit POST for $label", ({ effectiveRoles, text, workpapers }) => {
    renderPanel({ effectiveRoles, initialState: createReadyState(workpapers) });

    expect(screen.getByText(text)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Enregistrer la verification" })
    ).not.toBeInTheDocument();
    expect(mockedReviewDecision).not.toHaveBeenCalled();
    expect(mockedLoadWorkpapers).not.toHaveBeenCalled();
  });

  it("does not emit requests while editing a document decision, then submits VERIFIED and refreshes only Workpapers", async () => {
    const user = userEvent.setup();
    const refreshedWorkpapers = createWorkpapersModel({
      items: [
        createCurrentItem({
          workpaper: createWorkpaperDetails({
            status: "READY_FOR_REVIEW",
            noteText: "Ready"
          }),
          documents: [
            createDocument({
              id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee29",
              fileName: "refreshed-verified.pdf",
              verificationStatus: "VERIFIED"
            })
          ]
        })
      ]
    });

    mockedReviewDecision.mockResolvedValue({ kind: "success" });
    mockedLoadWorkpapers.mockResolvedValue(createReadyState(refreshedWorkpapers));

    renderPanel({
      effectiveRoles: ["REVIEWER"],
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              workpaper: createWorkpaperDetails({
                status: "READY_FOR_REVIEW",
                noteText: "Ready"
              }),
              documents: [
                createDocument({
                  id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee29",
                  verificationStatus: "UNVERIFIED"
                })
              ]
            })
          ]
        })
      )
    });

    const card = getWorkpaperCard("BS.ASSET.CURRENT_SECTION");
    await user.selectOptions(within(card).getByLabelText("Statut de verification"), "VERIFIED");

    expect(mockedReviewDecision).not.toHaveBeenCalled();

    await user.click(
      within(card).getByRole("button", { name: "Enregistrer la verification" })
    );

    expect(await screen.findByText("Verification de la piece enregistree")).toBeInTheDocument();
    expect(await screen.findByText(/refreshed-verified\.pdf/)).toBeInTheDocument();
    expect(mockedReviewDecision).toHaveBeenCalledWith(CLOSING_FOLDER.id, ACTIVE_TENANT, {
      documentId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee29",
      decision: "VERIFIED"
    });
    expect(mockedLoadWorkpapers).toHaveBeenCalledTimes(1);
    expect(mockedLoadWorkpapers).toHaveBeenCalledWith(
      CLOSING_FOLDER.id,
      CLOSING_FOLDER,
      ACTIVE_TENANT
    );
  });

  it("requires a reviewer comment for REJECTED and sends the trimmed comment after explicit save", async () => {
    const user = userEvent.setup();
    mockedReviewDecision.mockResolvedValue({ kind: "success" });
    mockedLoadWorkpapers.mockResolvedValue(
      createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              workpaper: createWorkpaperDetails({
                status: "READY_FOR_REVIEW",
                noteText: "Ready"
              }),
              documents: [
                createDocument({
                  id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee30",
                  verificationStatus: "REJECTED",
                  reviewComment: "Piece illisible"
                })
              ]
            })
          ]
        })
      )
    );

    renderPanel({
      effectiveRoles: ["ADMIN"],
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              workpaper: createWorkpaperDetails({
                status: "READY_FOR_REVIEW",
                noteText: "Ready"
              }),
              documents: [
                createDocument({
                  id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee30",
                  verificationStatus: "UNVERIFIED"
                })
              ]
            })
          ]
        })
      )
    });

    const card = getWorkpaperCard("BS.ASSET.CURRENT_SECTION");
    await user.selectOptions(within(card).getByLabelText("Statut de verification"), "REJECTED");

    expect(within(card).getByText("commentaire de verification requis")).toBeInTheDocument();
    expect(
      within(card).getByRole("button", { name: "Enregistrer la verification" })
    ).toBeDisabled();
    expect(mockedReviewDecision).not.toHaveBeenCalled();

    await user.type(
      within(card).getByLabelText("Commentaire de verification"),
      "  Piece illisible  "
    );
    await user.click(
      within(card).getByRole("button", { name: "Enregistrer la verification" })
    );

    expect(await screen.findByText("Verification de la piece enregistree")).toBeInTheDocument();
    expect(mockedReviewDecision).toHaveBeenCalledWith(CLOSING_FOLDER.id, ACTIVE_TENANT, {
      documentId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee30",
      decision: "REJECTED",
      comment: "Piece illisible"
    });
    expect(mockedLoadWorkpapers).toHaveBeenCalledTimes(1);
  });

  it("allows only one document decision in flight and disables other Workpapers actions during the POST", async () => {
    const user = userEvent.setup();
    mockedReviewDecision.mockReturnValue(new Promise(() => {}));

    renderPanel({
      effectiveRoles: ["MANAGER"],
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              anchorCode: "BS.ASSET.ONE",
              anchorLabel: "Current assets one",
              workpaper: createWorkpaperDetails({
                status: "READY_FOR_REVIEW",
                noteText: "One"
              }),
              documents: [
                createDocument({
                  id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee31",
                  fileName: "one.pdf"
                })
              ]
            }),
            createCurrentItem({
              anchorCode: "BS.ASSET.TWO",
              anchorLabel: "Current assets two",
              workpaper: createWorkpaperDetails({
                status: "READY_FOR_REVIEW",
                noteText: "Two"
              }),
              documents: [
                createDocument({
                  id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee32",
                  fileName: "two.pdf"
                })
              ]
            })
          ]
        })
      )
    });

    const firstCard = getWorkpaperCard("BS.ASSET.ONE");
    const secondCard = getWorkpaperCard("BS.ASSET.TWO");

    await user.click(
      within(firstCard).getByRole("button", { name: "Enregistrer la verification" })
    );

    expect(await screen.findByText("Verification de la piece en cours")).toBeInTheDocument();
    expect(mockedReviewDecision).toHaveBeenCalledTimes(1);
    expect(
      within(secondCard).getByRole("button", { name: "Enregistrer la verification" })
    ).toBeDisabled();
    expect(
      within(secondCard).getByText("Action indisponible pendant la verification en cours.")
    ).toBeInTheDocument();
    expect(
      within(secondCard).getByRole("button", { name: "Telecharger la piece" })
    ).toBeDisabled();

    await user.click(
      within(secondCard).getByRole("button", { name: "Enregistrer la verification" })
    );

    expect(mockedReviewDecision).toHaveBeenCalledTimes(1);
  });

  it("keeps the last rendered workpapers block visible and shows the refresh failure after a valid document decision success", async () => {
    const user = userEvent.setup();
    mockedReviewDecision.mockResolvedValue({ kind: "success" });
    mockedLoadWorkpapers.mockResolvedValue({ kind: "server_error" });

    renderPanel({
      effectiveRoles: ["REVIEWER"],
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              workpaper: createWorkpaperDetails({
                status: "READY_FOR_REVIEW",
                noteText: "Ready"
              }),
              documents: [
                createDocument({
                  id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee33"
                })
              ]
            })
          ]
        })
      )
    });

    const card = getWorkpaperCard("BS.ASSET.CURRENT_SECTION");
    await user.click(
      within(card).getByRole("button", { name: "Enregistrer la verification" })
    );

    expect(await screen.findByText("Verification de la piece enregistree")).toBeInTheDocument();
    expect(
      await screen.findByText("rafraichissement justifications impossible")
    ).toBeInTheDocument();
    expect(getWorkpaperCard("BS.ASSET.CURRENT_SECTION")).toBeInTheDocument();
  });

  it.each([
    { label: "400", result: { kind: "bad_request" }, text: "verification de piece invalide" },
    { label: "401", result: { kind: "auth_required" }, text: "authentification requise" },
    {
      label: "403",
      result: { kind: "forbidden" },
      text: "acces verification de piece refuse"
    },
    {
      label: "404",
      result: { kind: "not_found" },
      text: "piece introuvable pour verification"
    },
    {
      label: "409 archived",
      result: { kind: "conflict_archived" },
      text: "dossier archive, verification de piece non modifiable"
    },
    {
      label: "409 readiness",
      result: { kind: "conflict_not_ready" },
      text: "Verification de la piece non modifiable tant que les controles ne sont pas prets"
    },
    {
      label: "409 stale",
      result: { kind: "conflict_stale" },
      text: "piece indisponible sur une ancienne structure"
    },
    {
      label: "409 workpaper status",
      result: { kind: "conflict_workpaper_status" },
      text: "Verification disponible quand la justification est prete pour revue"
    },
    {
      label: "409 other",
      result: { kind: "conflict_other" },
      text: "verification de piece impossible"
    },
    { label: "5xx", result: { kind: "server_error" }, text: "erreur serveur pieces" },
    { label: "network", result: { kind: "network_error" }, text: "erreur reseau pieces" },
    {
      label: "timeout",
      result: { kind: "timeout" },
      text: "Delai depasse pendant la verification de la piece"
    },
    {
      label: "invalid payload",
      result: { kind: "invalid_payload" },
      text: "Données de preuves incohérentes. L’écran reste bloqué par sécurité."
    },
    {
      label: "unexpected",
      result: { kind: "unexpected" },
      text: "verification de piece indisponible"
    }
  ])("renders the exact document decision mutation error '$text' on $label", async ({ result, text }) => {
    const user = userEvent.setup();
    mockedReviewDecision.mockResolvedValue(result as ReviewDocumentVerificationDecisionState);

    renderPanel({
      effectiveRoles: ["REVIEWER"],
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              workpaper: createWorkpaperDetails({
                status: "READY_FOR_REVIEW",
                noteText: "Ready"
              }),
              documents: [
                createDocument({
                  id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee34"
                })
              ]
            })
          ]
        })
      )
    });

    const card = getWorkpaperCard("BS.ASSET.CURRENT_SECTION");
    await user.click(
      within(card).getByRole("button", { name: "Enregistrer la verification" })
    );

    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(mockedLoadWorkpapers).not.toHaveBeenCalled();
  });

  it("submits REVIEWED workpaper decision, refreshes Workpapers, and does not call unrelated flows", async () => {
    const user = userEvent.setup();
    const refreshedWorkpapers = createWorkpapersModel({
      items: [
        createCurrentItem({
          anchorCode: "BS.ASSET.READY",
          anchorLabel: "Current assets ready",
          workpaper: createWorkpaperDetails({
            status: "REVIEWED",
            noteText: "Ready support"
          })
        })
      ]
    });

    mockedReviewWorkpaperDecision.mockResolvedValue({ kind: "success" });
    mockedLoadWorkpapers.mockResolvedValue(createReadyState(refreshedWorkpapers));

    const { container } = renderPanel({
      effectiveRoles: ["REVIEWER"],
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              anchorCode: "BS.ASSET.READY",
              anchorLabel: "Current assets ready",
              workpaper: createWorkpaperDetails({
                status: "READY_FOR_REVIEW",
                noteText: "Ready support"
              })
            })
          ]
        })
      )
    });

    const card = getWorkpaperCard("BS.ASSET.READY");
    expect(within(card).getAllByText("Revue de la justification")).toHaveLength(2);
    expect(within(card).getByLabelText("Revue de la justification")).toHaveValue("REVIEWED");

    await user.click(within(card).getByRole("button", { name: "Enregistrer la revue" }));

    expect(await screen.findByText("Revue de la justification enregistree")).toBeInTheDocument();
    expect(screen.getByText("Revue terminée")).toBeInTheDocument();
    expect(mockedReviewWorkpaperDecision).toHaveBeenCalledWith(
      CLOSING_FOLDER.id,
      ACTIVE_TENANT,
      {
        anchorCode: "BS.ASSET.READY",
        decision: "REVIEWED"
      }
    );
    expect(mockedLoadWorkpapers).toHaveBeenCalledTimes(1);
    expect(mockedLoadWorkpapers).toHaveBeenCalledWith(
      CLOSING_FOLDER.id,
      CLOSING_FOLDER,
      ACTIVE_TENANT
    );
    expect(mockedUpsert).not.toHaveBeenCalled();
    expect(mockedUpload).not.toHaveBeenCalled();
    expect(mockedDownload).not.toHaveBeenCalled();
    const hiddenStorageTerms = [
      "storage" + "_object_key",
      "storage" + "ObjectKey",
      "signed" + " URL"
    ];
    const forbiddenWording = [
      "CO" + "-ready",
      "statutory" + "-ready",
      "official" + " financial statements",
      "automatically" + " approved",
      "AI" + "-approved",
      "final" + " CO annex",
      "final" + " accounts approved",
      "statutory" + " approval"
    ];

    for (const term of [...hiddenStorageTerms, ...forbiddenWording]) {
      expect(container).not.toHaveTextContent(new RegExp(term, "i"));
    }
    expect(container.innerHTML).not.toContain("local" + "Storage");
    expect(container.innerHTML).not.toContain("session" + "Storage");
  });

  it("shows an existing CHANGES_REQUESTED reviewer comment without calling any API or exposing forbidden terms", () => {
    const { container } = renderPanel({
      effectiveRoles: ["ACCOUNTANT"],
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              anchorCode: "BS.ASSET.CHANGES",
              anchorLabel: "Current assets changes",
              workpaper: createWorkpaperDetails({
                status: "CHANGES_REQUESTED",
                noteText: "Ready support",
                reviewComment: "  Add the missing bank reconciliation evidence.  "
              })
            })
          ]
        })
      )
    });

    const card = getWorkpaperCard("BS.ASSET.CHANGES");
    expect(within(card).getByText("Changements demandes par la revue")).toBeInTheDocument();
    expect(
      within(card).getByText("Add the missing bank reconciliation evidence.")
    ).toBeInTheDocument();
    expect(mockedReviewWorkpaperDecision).not.toHaveBeenCalled();
    expect(mockedReviewDecision).not.toHaveBeenCalled();
    expect(mockedLoadWorkpapers).not.toHaveBeenCalled();
    expect(mockedUpsert).not.toHaveBeenCalled();
    expect(mockedUpload).not.toHaveBeenCalled();
    expect(mockedDownload).not.toHaveBeenCalled();

    const hiddenStorageTerms = [
      "storage" + "_object_key",
      "storage" + "ObjectKey",
      "signed" + " URL"
    ];
    const forbiddenWording = [
      "CO" + "-ready",
      "statutory" + "-ready",
      "official" + " financial statements",
      "automatically" + " approved",
      "AI" + "-approved",
      "final" + " CO annex",
      "final" + " accounts approved",
      "statutory" + " approval"
    ];

    for (const term of [...hiddenStorageTerms, ...forbiddenWording]) {
      expect(container).not.toHaveTextContent(new RegExp(term, "i"));
    }
    expect(container.innerHTML).not.toContain("local" + "Storage");
    expect(container.innerHTML).not.toContain("session" + "Storage");
  });

  it("replaces raw unauthorized review wording with a business availability reason", () => {
    const { container } = renderPanel({
      effectiveRoles: ["ACCOUNTANT"],
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              anchorCode: "BS.ASSET.READY",
              anchorLabel: "Current assets ready",
              workpaper: createWorkpaperDetails({
                status: "READY_FOR_REVIEW",
                noteText: "Ready support"
              })
            })
          ]
        })
      )
    });

    const card = getWorkpaperCard("BS.ASSET.READY");
    expect(within(card).getByText("Revue indisponible pour cette rubrique.")).toBeInTheDocument();
    expect(container).not.toHaveTextContent(/revue de justification non autoris/i);
    expect(container).not.toHaveTextContent(/non autoris[ée]e/i);
    expect(mockedReviewWorkpaperDecision).not.toHaveBeenCalled();
    expect(mockedLoadWorkpapers).not.toHaveBeenCalled();
  });

  it("sends CHANGES_REQUESTED workpaper decision with a trimmed reviewer comment", async () => {
    const user = userEvent.setup();
    mockedReviewWorkpaperDecision.mockResolvedValue({ kind: "success" });
    mockedLoadWorkpapers.mockResolvedValue(
      createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              anchorCode: "BS.ASSET.READY",
              anchorLabel: "Current assets ready",
              workpaper: createWorkpaperDetails({
                status: "CHANGES_REQUESTED",
                noteText: "Ready support",
                reviewComment: "Evidence incomplete"
              })
            })
          ]
        })
      )
    );

    renderPanel({
      effectiveRoles: ["ADMIN"],
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              anchorCode: "BS.ASSET.READY",
              anchorLabel: "Current assets ready",
              workpaper: createWorkpaperDetails({
                status: "READY_FOR_REVIEW",
                noteText: "Ready support"
              })
            })
          ]
        })
      )
    });

    const card = getWorkpaperCard("BS.ASSET.READY");
    await user.selectOptions(
      within(card).getByLabelText("Revue de la justification"),
      "CHANGES_REQUESTED"
    );
    expect(mockedReviewWorkpaperDecision).not.toHaveBeenCalled();

    await user.type(within(card).getByLabelText("Commentaire de revue"), "  Evidence incomplete  ");
    await user.click(within(card).getByRole("button", { name: "Enregistrer la revue" }));

    expect(await screen.findByText("Revue de la justification enregistree")).toBeInTheDocument();
    expect(mockedReviewWorkpaperDecision).toHaveBeenCalledWith(
      CLOSING_FOLDER.id,
      ACTIVE_TENANT,
      {
        anchorCode: "BS.ASSET.READY",
        decision: "CHANGES_REQUESTED",
        comment: "Evidence incomplete"
      }
    );
    expect(mockedLoadWorkpapers).toHaveBeenCalledTimes(1);
  });

  it("refuses empty CHANGES_REQUESTED workpaper comments before the API call", async () => {
    const user = userEvent.setup();

    renderPanel({
      effectiveRoles: ["MANAGER"],
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              anchorCode: "BS.ASSET.READY",
              anchorLabel: "Current assets ready",
              workpaper: createWorkpaperDetails({
                status: "READY_FOR_REVIEW",
                noteText: "Ready support"
              })
            })
          ]
        })
      )
    });

    const card = getWorkpaperCard("BS.ASSET.READY");
    await user.selectOptions(
      within(card).getByLabelText("Revue de la justification"),
      "CHANGES_REQUESTED"
    );
    await user.type(within(card).getByLabelText("Commentaire de revue"), "   ");

    expect(within(card).getByText("Commentaire de revue")).toBeInTheDocument();
    expect(within(card).getByText("commentaire de revue requis")).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Enregistrer la revue" })).toBeDisabled();
    expect(mockedReviewWorkpaperDecision).not.toHaveBeenCalled();
    expect(mockedLoadWorkpapers).not.toHaveBeenCalled();
  });

  it("prevents double-submit while a workpaper decision is loading", async () => {
    const user = userEvent.setup();
    mockedReviewWorkpaperDecision.mockReturnValue(new Promise(() => {}));

    renderPanel({
      effectiveRoles: ["REVIEWER"],
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              anchorCode: "BS.ASSET.ONE",
              anchorLabel: "Current assets one",
              workpaper: createWorkpaperDetails({
                status: "READY_FOR_REVIEW",
                noteText: "One"
              })
            }),
            createCurrentItem({
              anchorCode: "BS.ASSET.TWO",
              anchorLabel: "Current assets two",
              workpaper: createWorkpaperDetails({
                status: "READY_FOR_REVIEW",
                noteText: "Two"
              })
            })
          ]
        })
      )
    });

    const firstCard = getWorkpaperCard("BS.ASSET.ONE");
    const secondCard = getWorkpaperCard("BS.ASSET.TWO");

    await user.click(within(firstCard).getByRole("button", { name: "Enregistrer la revue" }));

    expect(mockedReviewWorkpaperDecision).toHaveBeenCalledTimes(1);
    expect(
      within(firstCard).getByRole("button", { name: "Enregistrer la revue" })
    ).toBeDisabled();
    expect(
      within(secondCard).getByRole("button", { name: "Enregistrer la revue" })
    ).toBeDisabled();
    expect(
      within(secondCard).getByText("Action indisponible pendant la revue en cours.")
    ).toBeInTheDocument();

    await user.click(within(secondCard).getByRole("button", { name: "Enregistrer la revue" }));

    expect(mockedReviewWorkpaperDecision).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      label: "403",
      result: { kind: "forbidden" },
      text: "Revue indisponible pour cette rubrique."
    },
    {
      label: "404",
      result: { kind: "not_found" },
      text: "justification introuvable pour revue"
    },
    {
      label: "409 generic",
      result: { kind: "conflict_other" },
      text: "Revue de la justification bloquee par les controles de preuve"
    }
  ])("renders the exact workpaper decision error '$text' on $label without refreshing", async ({ result, text }) => {
    const user = userEvent.setup();
    mockedReviewWorkpaperDecision.mockResolvedValue(result as ReviewWorkpaperDecisionState);

    renderPanel({
      effectiveRoles: ["REVIEWER"],
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              anchorCode: "BS.ASSET.READY",
              anchorLabel: "Current assets ready",
              workpaper: createWorkpaperDetails({
                status: "READY_FOR_REVIEW",
                noteText: "Ready support"
              })
            })
          ]
        })
      )
    });

    const card = getWorkpaperCard("BS.ASSET.READY");
    await user.click(within(card).getByRole("button", { name: "Enregistrer la revue" }));

    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(mockedLoadWorkpapers).not.toHaveBeenCalled();
  });

  it("keeps the last rendered block visible and reports refresh failure after workpaper decision success", async () => {
    const user = userEvent.setup();
    mockedReviewWorkpaperDecision.mockResolvedValue({ kind: "success" });
    mockedLoadWorkpapers.mockResolvedValue({ kind: "server_error" });

    renderPanel({
      effectiveRoles: ["REVIEWER"],
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              anchorCode: "BS.ASSET.READY",
              anchorLabel: "Current assets ready",
              workpaper: createWorkpaperDetails({
                status: "READY_FOR_REVIEW",
                noteText: "Ready support"
              })
            })
          ]
        })
      )
    });

    const card = getWorkpaperCard("BS.ASSET.READY");
    await user.click(within(card).getByRole("button", { name: "Enregistrer la revue" }));

    expect(await screen.findByText("Revue de la justification enregistree")).toBeInTheDocument();
    expect(
      await screen.findByText("rafraichissement justifications impossible")
    ).toBeInTheDocument();
    expect(getWorkpaperCard("BS.ASSET.READY")).toBeInTheDocument();
  });

  it.each([
    { label: "missing document id", document: createDocument({ id: undefined }) },
    { label: "invalid document id", document: createDocument({ id: "not-a-uuid" }) }
  ])("keeps a visible document line read-only with 'telechargement indisponible' on $label", ({ document }) => {
    renderPanel({
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              workpaper: createWorkpaperDetails({
                status: "DRAFT",
                noteText: "Download support"
              }),
              documents: [document]
            })
          ]
        })
      )
    });

    const card = getWorkpaperCard("BS.ASSET.CURRENT_SECTION");
    expect(within(card).getByText("telechargement indisponible")).toBeInTheDocument();
    expect(
      within(card).queryByRole("button", { name: "Telecharger la piece" })
    ).not.toBeInTheDocument();
    expect(mockedDownload).not.toHaveBeenCalled();
    expect(mockedLoadWorkpapers).not.toHaveBeenCalled();
  });

  it("allows only one document download in flight across the whole block", async () => {
    const user = userEvent.setup();
    mockedDownload.mockReturnValue(new Promise(() => {}));

    renderPanel({
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              anchorCode: "BS.ASSET.ONE",
              anchorLabel: "Current assets one",
              workpaper: createWorkpaperDetails({ status: "DRAFT", noteText: "One" }),
              documents: [
                createDocument({
                  id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeed6",
                  fileName: "one.pdf"
                })
              ]
            }),
            createCurrentItem({
              anchorCode: "BS.ASSET.TWO",
              anchorLabel: "Current assets two",
              workpaper: createWorkpaperDetails({ status: "DRAFT", noteText: "Two" }),
              documents: [
                createDocument({
                  id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeed7",
                  fileName: "two.pdf"
                })
              ]
            })
          ]
        })
      )
    });

    const firstCard = getWorkpaperCard("BS.ASSET.ONE");
    const secondCard = getWorkpaperCard("BS.ASSET.TWO");

    await user.click(within(firstCard).getByRole("button", { name: "Telecharger la piece" }));

    expect(await screen.findByText("Telechargement de la piece en cours")).toBeInTheDocument();
    expect(mockedDownload).toHaveBeenCalledTimes(1);
    expect(
      within(secondCard).getByRole("button", { name: "Telecharger la piece" })
    ).toBeDisabled();

    await user.click(within(secondCard).getByRole("button", { name: "Telecharger la piece" }));

    expect(mockedDownload).toHaveBeenCalledTimes(1);
    expect(mockedLoadWorkpapers).not.toHaveBeenCalled();
  });

  it("downloads through the local API seam, triggers the browser download, and never refreshes workpapers after success", async () => {
    const user = userEvent.setup();
    const createObjectURL = vi.fn((blob: Blob) => {
      void blob;
      return "blob:download-url";
    });
    const revokeObjectURL = vi.fn();
    const appendSpy = vi.spyOn(document.body, "append");
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);
    const rawBlob = new Blob(["pdf-content"]);

    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: createObjectURL
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revokeObjectURL
    });

    mockedDownload.mockResolvedValue({
      kind: "success",
      blob: rawBlob,
      contentDisposition:
        "attachment; filename*=UTF-8''support%20final.pdf; filename=\"ignored.pdf\"",
      contentType: "application/pdf"
    });

    renderPanel({
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              workpaper: createWorkpaperDetails({
                status: "DRAFT",
                noteText: "Current support"
              }),
              documents: [
                createDocument({
                  id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeed8",
                  fileName: "fallback.pdf",
                  mediaType: "image/png"
                })
              ]
            })
          ]
        })
      )
    });

    const card = getWorkpaperCard("BS.ASSET.CURRENT_SECTION");
    await user.click(within(card).getByRole("button", { name: "Telecharger la piece" }));

    const appendedLink = appendSpy.mock.calls[0]?.[0] as HTMLAnchorElement;

    expect(mockedDownload).toHaveBeenCalledWith(CLOSING_FOLDER.id, ACTIVE_TENANT, {
      documentId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeed8"
    });
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(createObjectURL.mock.calls[0]?.[0]?.type).toBe("application/pdf");
    expect(appendedLink.href).toBe("blob:download-url");
    expect(appendedLink.download).toBe("support final.pdf");
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(document.body.contains(appendedLink)).toBe(false);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:download-url");
    expect(screen.queryByText("Telechargement de la piece en cours")).not.toBeInTheDocument();
    expect(mockedLoadWorkpapers).not.toHaveBeenCalled();
  });

  it.each([
    { label: "401", result: { kind: "auth_required" }, text: "authentification requise" },
    { label: "403", result: { kind: "forbidden" }, text: "acces pieces refuse" },
    {
      label: "404",
      result: { kind: "not_found" },
      text: "piece introuvable pour telechargement"
    },
    { label: "5xx", result: { kind: "server_error" }, text: "erreur serveur pieces" },
    { label: "network", result: { kind: "network_error" }, text: "erreur reseau pieces" },
    {
      label: "timeout",
      result: { kind: "timeout" },
      text: "Delai depasse pendant le telechargement de la piece"
    },
    {
      label: "unexpected",
      result: { kind: "unexpected" },
      text: "telechargement indisponible"
    }
  ])("renders the exact download error '$text' on $label without refreshing workpapers", async ({ result, text }) => {
    const user = userEvent.setup();
    mockedDownload.mockResolvedValue(result as DownloadWorkpaperDocumentState);

    renderPanel({
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              workpaper: createWorkpaperDetails({
                status: "DRAFT",
                noteText: "Download errors"
              }),
              documents: [
                createDocument({
                  id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee11"
                })
              ]
            })
          ]
        })
      )
    });

    const card = getWorkpaperCard("BS.ASSET.CURRENT_SECTION");
    await user.click(within(card).getByRole("button", { name: "Telecharger la piece" }));

    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(mockedLoadWorkpapers).not.toHaveBeenCalled();
  });

  it("does not autosave on textarea or select changes, sends evidences [] for a current item without persisted workpaper, and refreshes only local workpapers after success", async () => {
    const user = userEvent.setup();
    const initialWorkpapers = createWorkpapersModel({
      items: [
        createCurrentItem({
          anchorCode: "PL.REVENUE.NEW",
          anchorLabel: "Revenue new",
          statementKind: "INCOME_STATEMENT",
          breakdownType: "LEGACY_BUCKET_FALLBACK",
          workpaper: null
        })
      ]
    });
    const refreshedWorkpapers = createWorkpapersModel({
      items: [
        createCurrentItem({
          anchorCode: "PL.REVENUE.NEW",
          anchorLabel: "Revenue new",
          statementKind: "INCOME_STATEMENT",
          breakdownType: "LEGACY_BUCKET_FALLBACK",
          workpaper: createWorkpaperDetails({
            status: "READY_FOR_REVIEW",
            noteText: "Revenue support"
          })
        })
      ]
    });

    mockedUpsert.mockResolvedValue({ kind: "success" });
    mockedLoadWorkpapers.mockResolvedValue(createReadyState(refreshedWorkpapers));

    renderPanel({ initialState: createReadyState(initialWorkpapers) });

    const card = getWorkpaperCard("PL.REVENUE.NEW");
    const noteField = within(card).getByLabelText("Note de justification");
    const statusSelect = within(card).getByLabelText("Statut de justification");

    await user.type(noteField, "  Revenue support  ");
    expect(mockedUpsert).not.toHaveBeenCalled();

    await user.selectOptions(statusSelect, "READY_FOR_REVIEW");
    expect(mockedUpsert).not.toHaveBeenCalled();

    await user.click(within(card).getByRole("button", { name: "Enregistrer la justification" }));

    expect(await screen.findByText("justification enregistree avec succes")).toBeInTheDocument();
    expect(mockedUpsert).toHaveBeenCalledWith(CLOSING_FOLDER.id, ACTIVE_TENANT, {
      anchorCode: "PL.REVENUE.NEW",
      noteText: "Revenue support",
      status: "READY_FOR_REVIEW",
      evidences: []
    });
    expect(mockedLoadWorkpapers).toHaveBeenCalledTimes(1);
    expect(mockedLoadWorkpapers).toHaveBeenCalledWith(
      CLOSING_FOLDER.id,
      CLOSING_FOLDER,
      ACTIVE_TENANT
    );
    expect(screen.getByText("Revenue support")).toBeInTheDocument();
    expect(screen.getByText("Prête pour revue")).toBeInTheDocument();
  });

  it("preserves the exact evidences order and fields from the latest ready workpapers on a persisted current item", async () => {
    const user = userEvent.setup();
    const evidences = [
      createEvidence({
        position: 2,
        fileName: "z-last.csv",
        mediaType: "text/csv",
        documentDate: "2026-02-28",
        sourceLabel: "Bank portal",
        verificationStatus: "REJECTED",
        externalReference: "bank://42",
        checksumSha256: "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789"
      }),
      createEvidence({
        position: 1,
        fileName: "a-first.pdf",
        mediaType: "application/pdf",
        documentDate: null,
        sourceLabel: "ERP",
        verificationStatus: "VERIFIED"
      })
    ];

    mockedUpsert.mockResolvedValue({ kind: "success" });
    mockedLoadWorkpapers.mockResolvedValue(
      createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              anchorCode: "BS.ASSET.DRAFT",
              anchorLabel: "Current assets draft",
              workpaper: createWorkpaperDetails({
                status: "READY_FOR_REVIEW",
                noteText: "Updated note",
                evidences
              })
            })
          ]
        })
      )
    );

    renderPanel({
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              anchorCode: "BS.ASSET.DRAFT",
              anchorLabel: "Current assets draft",
              workpaper: createWorkpaperDetails({
                status: "DRAFT",
                noteText: "Draft note",
                evidences
              })
            })
          ]
        })
      )
    });

    const card = getWorkpaperCard("BS.ASSET.DRAFT");
    await user.clear(within(card).getByLabelText("Note de justification"));
    await user.type(within(card).getByLabelText("Note de justification"), "Updated note");
    await user.selectOptions(within(card).getByLabelText("Statut de justification"), "READY_FOR_REVIEW");
    await user.click(within(card).getByRole("button", { name: "Enregistrer la justification" }));

    expect(mockedUpsert.mock.calls[0]?.[2]).toEqual({
      anchorCode: "BS.ASSET.DRAFT",
      noteText: "Updated note",
      status: "READY_FOR_REVIEW",
      evidences
    });
  });

  it.each([
    { label: "400", result: { kind: "bad_request" }, text: "justification invalide" },
    { label: "401", result: { kind: "auth_required" }, text: "authentification requise" },
    { label: "403", result: { kind: "forbidden" }, text: "acces justifications refuse" },
    { label: "404", result: { kind: "not_found" }, text: "dossier introuvable" },
    {
      label: "409 archived",
      result: { kind: "conflict_archived" },
      text: "dossier archive, justification non modifiable"
    },
    {
      label: "409 readiness",
      result: { kind: "conflict_not_ready" },
      text: "justification non modifiable tant que les controles ne sont pas prets"
    },
    {
      label: "409 other",
      result: { kind: "conflict_other" },
      text: "mise a jour justification impossible"
    },
    { label: "5xx", result: { kind: "server_error" }, text: "erreur serveur justifications" },
    { label: "network", result: { kind: "network_error" }, text: "erreur reseau justifications" },
    {
      label: "timeout",
      result: { kind: "timeout" },
      text: "Delai depasse pendant la mise a jour des preuves"
    },
    {
      label: "invalid payload",
      result: { kind: "invalid_payload" },
      text: "Données de preuves incohérentes. L’écran reste bloqué par sécurité."
    },
    { label: "unexpected", result: { kind: "unexpected" }, text: "justification indisponible" }
  ])("renders the exact mutation error '$text' on $label", async ({ result, text }) => {
    const user = userEvent.setup();
    mockedUpsert.mockResolvedValue(result as Awaited<ReturnType<typeof upsertWorkpaper>>);

    renderPanel({
      initialState: createReadyState(
        createWorkpapersModel({
          items: [createCurrentItem({ workpaper: null })]
        })
      )
    });

    const card = getWorkpaperCard("BS.ASSET.CURRENT_SECTION");
    await user.type(within(card).getByLabelText("Note de justification"), "Save me");
    await user.click(within(card).getByRole("button", { name: "Enregistrer la justification" }));

    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(mockedLoadWorkpapers).not.toHaveBeenCalled();
  });

  it("keeps the last rendered workpapers block visible and shows the refresh failure after a valid workpaper success", async () => {
    const user = userEvent.setup();
    mockedUpsert.mockResolvedValue({ kind: "success" });
    mockedLoadWorkpapers.mockResolvedValue({ kind: "server_error" });

    renderPanel({
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              anchorCode: "PL.REVENUE.NEW",
              anchorLabel: "Revenue new",
              statementKind: "INCOME_STATEMENT",
              breakdownType: "LEGACY_BUCKET_FALLBACK",
              workpaper: null
            })
          ]
        })
      )
    });

    const card = getWorkpaperCard("PL.REVENUE.NEW");
    await user.type(within(card).getByLabelText("Note de justification"), "  Saved locally  ");
    await user.click(within(card).getByRole("button", { name: "Enregistrer la justification" }));

    expect(await screen.findByText("Envoi accepté, version enregistrée à relire.")).toBeInTheDocument();
    expect(
      await screen.findByText("rafraichissement justifications impossible")
    ).toBeInTheDocument();
    expect(getWorkpaperCard("PL.REVENUE.NEW")).toBeInTheDocument();
    expect(within(getWorkpaperCard("PL.REVENUE.NEW")).getByLabelText("Note de justification")).toBeInTheDocument();
  });

  it.each([
    {
      label: "multiple files",
      arrange: async (card: HTMLElement) => {
        fireEvent.change(within(card).getByLabelText("Fichier justificatif"), {
          target: { files: [createUploadFile("first.pdf"), createUploadFile("second.pdf")] }
        });
      },
      text: "origine de la piece requise"
    },
    {
      label: "disallowed MIME with allowed extension",
      arrange: async (card: HTMLElement) => {
        fireEvent.change(within(card).getByLabelText("Fichier justificatif"), {
          target: { files: [createUploadFile("support.pdf", "text/plain", "plain")] }
        });
      },
      text: "format de fichier non autorise"
    },
    {
      label: "empty MIME with allowed extension",
      arrange: async (card: HTMLElement) => {
        const user = userEvent.setup();
        await user.upload(
          within(card).getByLabelText("Fichier justificatif"),
          createUploadFile("support.PDF", "", "pdf-content")
        );
        await user.type(within(card).getByLabelText("Origine de la piece"), "ERP");
      },
      text: "Piece prete a ajouter"
    },
    {
      label: "zero-byte file",
      arrange: async (card: HTMLElement) => {
        const user = userEvent.setup();
        await user.upload(
          within(card).getByLabelText("Fichier justificatif"),
          createUploadFile("empty.pdf", "application/pdf", "")
        );
      },
      text: "fichier vide"
    },
    {
      label: "blank source label",
      arrange: async (card: HTMLElement) => {
        const user = userEvent.setup();
        await user.upload(within(card).getByLabelText("Fichier justificatif"), createUploadFile());
        await user.type(within(card).getByLabelText("Origine de la piece"), "   ");
      },
      text: "origine de la piece requise"
    },
    {
      label: "invalid document date",
      arrange: async (card: HTMLElement) => {
        const user = userEvent.setup();
        await user.upload(within(card).getByLabelText("Fichier justificatif"), createUploadFile());
        await user.type(within(card).getByLabelText("Origine de la piece"), "ERP");
        const dateInput = within(card).getByLabelText("Date de la piece") as HTMLInputElement;
        Object.defineProperty(dateInput, "value", {
          configurable: true,
          value: "2026-02-31"
        });
        fireEvent.change(dateInput);
      },
      text: "date de piece invalide"
    }
  ])("renders the exact local upload validation '$text' for $label and emits no upload request", async ({ arrange, text }) => {
    renderPanel({
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              anchorCode: "BS.ASSET.DRAFT",
              anchorLabel: "Current assets draft",
              workpaper: createWorkpaperDetails({
                status: "DRAFT",
                noteText: "Draft note"
              })
            })
          ]
        })
      )
    });

    const card = getWorkpaperCard("BS.ASSET.DRAFT");
    await arrange(card);

    expect(within(card).getByText(text)).toBeInTheDocument();
    if (text !== "Piece prete a ajouter") {
      expect(
        within(card).getByRole("button", { name: "Ajouter la piece" })
      ).toBeDisabled();
    }
    expect(mockedUpload).not.toHaveBeenCalled();
    expect(mockedLoadWorkpapers).not.toHaveBeenCalled();
  });

  it.each(["modifiée","absente"])("retains the correction when the accepted PUT is followed by a different read (%s)", async disposition => {
    const anchorCode = "BS.ASSET.CURRENT_SECTION";
    const item = createCurrentItem({anchorCode,workpaper:createWorkpaperDetails({status:"CHANGES_REQUESTED",noteText:"Première version"})});
    const latest = createCurrentItem({anchorCode,workpaper:createWorkpaperDetails({status:"DRAFT",noteText:"Version tierce"})});
    mockedUpsert.mockResolvedValue({kind:"success"});
    mockedLoadWorkpapers.mockResolvedValue(createReadyState(createWorkpapersModel({items:disposition==="absente"?[]:[latest]})));
    renderPanel({initialState:createReadyState(createWorkpapersModel({items:[item]}))});
    const card = within(getWorkpaperCard(anchorCode));
    fireEvent.change(card.getByLabelText("Note de justification"),{target:{value:"Ma correction"}});
    await userEvent.click(card.getByRole("button",{name:"Enregistrer la justification"}));
    expect(await screen.findByText("La version relue diffère de votre envoi. Votre texte local est conservé pour comparaison.")).toBeVisible();
    expect(screen.queryByText("justification enregistree avec succes")).toBeNull();
    expect(screen.getByText("Texte local · Ma correction")).toBeVisible();
    expect(mockedUpsert).toHaveBeenCalledTimes(1);
  });

  it("guards a local note during parent loading and keeps a pending upload exclusive across a refresh", async () => {
    const anchorCode = "ASSET.A";
    const item = createCurrentItem({anchorCode, workpaper:createWorkpaperDetails({status:"CHANGES_REQUESTED",noteText:"Note initiale"})});
    const ready = createReadyState(createWorkpapersModel({items:[item]}));
    const props = {activeTenant:ACTIVE_TENANT, closingFolder:CLOSING_FOLDER, closingFolderId:CLOSING_FOLDER.id,
      effectiveRoles:["ACCOUNTANT"] as EffectiveRolesHint, onReloaded:vi.fn()};
    let finishUpload!: (result:UploadWorkpaperDocumentState)=>void;
    mockedUpload.mockReturnValue(new Promise(resolve=>{finishUpload=resolve;}));
    mockedLoadWorkpapers.mockResolvedValue(ready);
    const ask = vi.spyOn(window,"confirm").mockReturnValue(false);
    const {rerender} = render(<WorkpapersPanel {...props} initialState={ready}/>);
    const fields = within(getWorkpaperCard(anchorCode));
    fireEvent.change(fields.getByLabelText("Note de justification"),{target:{value:"Correction en cours"}});
    fireEvent.change(fields.getByLabelText("Fichier justificatif"),{target:{files:[createUploadFile()]}});
    fireEvent.change(fields.getByLabelText("Origine de la piece"),{target:{value:"Banque"}});
    fireEvent.click(fields.getByRole("button",{name:"Ajouter la piece"}));
    expect(mockedUpload).toHaveBeenCalledTimes(1);
    rerender(<WorkpapersPanel {...props} initialState={{kind:"loading"}} refreshEpoch={1}/>);
    expect(mayLeaveWorkspace()).toBe(false);
    expect(ask).toHaveBeenCalledOnce();
    rerender(<WorkpapersPanel {...props} activeTenant={{...ACTIVE_TENANT}} initialState={ready} refreshEpoch={2}/>);
    const refreshed = within(getWorkpaperCard(anchorCode));
    expect(refreshed.getByLabelText("Note de justification")).toHaveValue("Correction en cours");
    const add = refreshed.getByRole("button",{name:"Ajouter la piece"});
    expect(add).toBeDisabled();
    fireEvent.click(add);
    expect(mockedUpload).toHaveBeenCalledTimes(1);
    await act(async()=>finishUpload({kind:"success"}));
    expect(props.onReloaded).toHaveBeenCalledOnce();
    expect(refreshed.getByLabelText("Note de justification")).toHaveValue("Correction en cours");
    expect(mockedUpsert).not.toHaveBeenCalled();
  });

  it("preserves independent correction drafts across upload and compares the new basis before saving", async () => {
    const makeItem = (code:string, note:string, hash:string) => ({
      ...createCurrentItem({anchorCode:code,anchorLabel:code,workpaper:createWorkpaperDetails({status:"CHANGES_REQUESTED",noteText:note})}),
      currentBasis:hash.repeat(64)
    });
    const first = makeItem("ASSET.A","Note A","a"), second = makeItem("ASSET.B","Note B","b");
    const updated = {...first,currentBasis:"c".repeat(64),documents:[createDocument()]};
    mockedUpload.mockResolvedValue({kind:"success"});
    mockedLoadWorkpapers.mockResolvedValue(createReadyState(createWorkpapersModel({items:[updated,second]})));
    renderPanel({initialState:createReadyState(createWorkpapersModel({items:[first,second]}))});
    const a = within(getWorkpaperCard("ASSET.A")), b = within(getWorkpaperCard("ASSET.B"));
    fireEvent.change(a.getByLabelText("Note de justification"),{target:{value:"Correction A"}});
    fireEvent.change(b.getByLabelText("Note de justification"),{target:{value:"Correction B"}});
    fireEvent.change(a.getByLabelText("Fichier justificatif"),{target:{files:[createUploadFile()]}});
    fireEvent.change(a.getByLabelText("Origine de la piece"),{target:{value:"Source A"}});
    await userEvent.click(a.getByRole("button",{name:"Ajouter la piece"}));
    expect(await screen.findByText("Piece ajoutee avec succes")).toBeVisible();
    expect(a.getByLabelText("Note de justification")).toHaveValue("Correction A");
    expect(b.getByLabelText("Note de justification")).toHaveValue("Correction B");
    expect(mockedUpsert).not.toHaveBeenCalled();
    expect(a.getByRole("button",{name:"Comparer mon texte à la version relue"})).toBeVisible();
    const conflict = screen.getByRole("region",{name:"Conflit de justification · ASSET.A"});
    expect(within(conflict).getByText("Texte relu · Note A")).toBeVisible();
    mockedUpsert.mockResolvedValue({kind:"success"});
    const saved = {...updated,workpaper:createWorkpaperDetails({status:"DRAFT",noteText:"Correction A"})};
    mockedLoadWorkpapers.mockResolvedValue(createReadyState(createWorkpapersModel({items:[saved,second]})));
    await userEvent.click(within(conflict).getByRole("button",{name:"Enregistrer la justification sur la version relue"}));
    expect(mockedUpsert).toHaveBeenCalledWith(CLOSING_FOLDER.id,ACTIVE_TENANT,expect.objectContaining({noteText:"Correction A",expectedBasis:updated.currentBasis}));
    expect(b.getByLabelText("Note de justification")).toHaveValue("Correction B");
  });

  it("does not emit any upload request on file or metadata changes, then refreshes only local workpapers after a valid upload success", async () => {
    const user = userEvent.setup();
    const selectedFile = createUploadFile();
    const refreshedWorkpapers = createWorkpapersModel({
      items: [
        createCurrentItem({
          anchorCode: "BS.ASSET.DRAFT",
          anchorLabel: "Current assets draft",
          workpaper: createWorkpaperDetails({
            status: "DRAFT",
            noteText: "Draft note"
          }),
          documents: [
            createDocument({
              fileName: "refreshed-only.pdf",
              mediaType: "application/pdf",
              sourceLabel: "ERP",
              verificationStatus: "UNVERIFIED"
            })
          ]
        })
      ]
    });

    mockedUpload.mockResolvedValue({ kind: "success" });
    mockedLoadWorkpapers.mockResolvedValue(createReadyState(refreshedWorkpapers));

    renderPanel({
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              anchorCode: "BS.ASSET.DRAFT",
              anchorLabel: "Current assets draft",
              workpaper: createWorkpaperDetails({
                status: "DRAFT",
                noteText: "Draft note"
              }),
              documents: []
            })
          ]
        })
      )
    });

    const card = getWorkpaperCard("BS.ASSET.DRAFT");
    const fileInput = within(card).getByLabelText("Fichier justificatif");
    const sourceInput = within(card).getByLabelText("Origine de la piece");
    const dateInput = within(card).getByLabelText("Date de la piece");

    await user.upload(fileInput, selectedFile);
    expect(mockedUpload).not.toHaveBeenCalled();

    await user.type(sourceInput, "ERP");
    expect(mockedUpload).not.toHaveBeenCalled();

    fireEvent.change(dateInput, { target: { value: "2026-02-15" } });
    expect(mockedUpload).not.toHaveBeenCalled();
    expect(within(card).getByText("Piece prete a ajouter")).toBeInTheDocument();

    await user.click(within(card).getByRole("button", { name: "Ajouter la piece" }));

    expect(await screen.findByText("Piece ajoutee avec succes")).toBeInTheDocument();
    expect(await screen.findByText(/refreshed-only\.pdf/)).toBeInTheDocument();
    expect(mockedUpload).toHaveBeenCalledWith(CLOSING_FOLDER.id, ACTIVE_TENANT, {
      anchorCode: "BS.ASSET.DRAFT",
      file: selectedFile,
      sourceLabel: "ERP",
      documentDate: "2026-02-15"
    });
    expect(mockedLoadWorkpapers).toHaveBeenCalledTimes(1);
  });

  it.each([
    { label: "400", result: { kind: "bad_request" }, text: "piece invalide" },
    {
      label: "invalid media type",
      result: { kind: "bad_request_invalid_media_type" },
      text: "format de fichier non autorise"
    },
    {
      label: "empty file",
      result: { kind: "bad_request_empty_file" },
      text: "fichier vide"
    },
    {
      label: "source required",
      result: { kind: "bad_request_source_required" },
      text: "origine de la piece requise"
    },
    { label: "401", result: { kind: "auth_required" }, text: "authentification requise" },
    { label: "403", result: { kind: "forbidden" }, text: "acces pieces refuse" },
    {
      label: "404",
      result: { kind: "not_found" },
      text: "justification introuvable pour ajout de piece"
    },
    {
      label: "409 archived",
      result: { kind: "conflict_archived" },
      text: "dossier archive, piece non modifiable"
    },
    {
      label: "409 readiness",
      result: { kind: "conflict_not_ready" },
      text: "Piece non modifiable tant que les controles ne sont pas prets"
    },
    {
      label: "409 stale",
      result: { kind: "conflict_stale" },
      text: "piece indisponible sur une ancienne structure"
    },
    {
      label: "409 workpaper status",
      result: { kind: "conflict_workpaper_read_only" },
      text: "piece non modifiable pour cette justification"
    },
    {
      label: "409 other",
      result: { kind: "conflict_other" },
      text: "ajout de piece impossible"
    },
    {
      label: "413",
      result: { kind: "payload_too_large" },
      text: "fichier trop volumineux (25 MiB max)"
    },
    { label: "5xx", result: { kind: "server_error" }, text: "erreur serveur pieces" },
    { label: "network", result: { kind: "network_error" }, text: "erreur reseau pieces" },
    {
      label: "timeout",
      result: { kind: "timeout" },
      text: "Delai depasse pendant l'ajout de la piece"
    },
    {
      label: "invalid payload",
      result: { kind: "invalid_payload" },
      text: "Données de preuves incohérentes. L’écran reste bloqué par sécurité."
    },
    { label: "unexpected", result: { kind: "unexpected" }, text: "ajout de piece indisponible" }
  ])("renders the exact upload mutation error '$text' on $label", async ({ result, text }) => {
    const user = userEvent.setup();
    mockedUpload.mockResolvedValue(result as UploadWorkpaperDocumentState);

    renderPanel({
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              anchorCode: "BS.ASSET.DRAFT",
              anchorLabel: "Current assets draft",
              workpaper: createWorkpaperDetails({ status: "DRAFT", noteText: "Draft note" })
            })
          ]
        })
      )
    });

    const card = getWorkpaperCard("BS.ASSET.DRAFT");
    await user.upload(within(card).getByLabelText("Fichier justificatif"), createUploadFile());
    await user.type(within(card).getByLabelText("Origine de la piece"), "ERP");
    await user.click(within(card).getByRole("button", { name: "Ajouter la piece" }));

    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(mockedLoadWorkpapers).not.toHaveBeenCalled();
  });

  it("keeps the last rendered workpapers block visible and shows the refresh failure after a valid document upload success", async () => {
    const user = userEvent.setup();
    mockedUpload.mockResolvedValue({ kind: "success" });
    mockedLoadWorkpapers.mockResolvedValue({ kind: "server_error" });

    renderPanel({
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              anchorCode: "BS.ASSET.DRAFT",
              anchorLabel: "Current assets draft",
              workpaper: createWorkpaperDetails({ status: "DRAFT", noteText: "Draft note" })
            })
          ]
        })
      )
    });

    const card = getWorkpaperCard("BS.ASSET.DRAFT");
    await user.upload(within(card).getByLabelText("Fichier justificatif"), createUploadFile());
    await user.type(within(card).getByLabelText("Origine de la piece"), "ERP");
    await user.click(within(card).getByRole("button", { name: "Ajouter la piece" }));

    expect(await screen.findByText("Piece ajoutee avec succes")).toBeInTheDocument();
    expect(
      await screen.findByText("rafraichissement justifications impossible")
    ).toBeInTheDocument();
    expect(getWorkpaperCard("BS.ASSET.DRAFT")).toBeInTheDocument();
  });

  it("allows only one document upload in flight across the whole block", async () => {
    const user = userEvent.setup();
    mockedUpload.mockReturnValue(new Promise(() => {}));

    renderPanel({
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              anchorCode: "BS.ASSET.ONE",
              anchorLabel: "Current assets one",
              workpaper: createWorkpaperDetails({ status: "DRAFT", noteText: "One" })
            }),
            createCurrentItem({
              anchorCode: "BS.ASSET.TWO",
              anchorLabel: "Current assets two",
              workpaper: createWorkpaperDetails({ status: "DRAFT", noteText: "Two" })
            })
          ]
        })
      )
    });

    const firstCard = getWorkpaperCard("BS.ASSET.ONE");
    const secondCard = getWorkpaperCard("BS.ASSET.TWO");

    await user.upload(within(firstCard).getByLabelText("Fichier justificatif"), createUploadFile());
    await user.type(within(firstCard).getByLabelText("Origine de la piece"), "ERP");
    await user.upload(within(secondCard).getByLabelText("Fichier justificatif"), createUploadFile());
    await user.type(within(secondCard).getByLabelText("Origine de la piece"), "ERP");

    await user.click(within(firstCard).getByRole("button", { name: "Ajouter la piece" }));

    expect(await screen.findByText("Ajout de la piece en cours")).toBeInTheDocument();
    expect(mockedUpload).toHaveBeenCalledTimes(1);
    expect(
      within(secondCard).getByRole("button", { name: "Ajouter la piece" })
    ).toBeDisabled();

    await user.click(within(secondCard).getByRole("button", { name: "Ajouter la piece" }));

    expect(mockedUpload).toHaveBeenCalledTimes(1);
  });

  it("keeps upload controls disabled while a workpaper save is submitting and never emits an upload in that state", async () => {
    const user = userEvent.setup();
    mockedUpsert.mockReturnValue(new Promise(() => {}));

    renderPanel({
      initialState: createReadyState(
        createWorkpapersModel({
          items: [
            createCurrentItem({
              anchorCode: "BS.ASSET.ONE",
              anchorLabel: "Current assets one",
              workpaper: createWorkpaperDetails({ status: "DRAFT", noteText: "One" })
            }),
            createCurrentItem({
              anchorCode: "BS.ASSET.TWO",
              anchorLabel: "Current assets two",
              workpaper: createWorkpaperDetails({ status: "DRAFT", noteText: "Two" })
            })
          ]
        })
      )
    });

    const firstCard = getWorkpaperCard("BS.ASSET.ONE");
    const secondCard = getWorkpaperCard("BS.ASSET.TWO");

    await user.clear(within(firstCard).getByLabelText("Note de justification"));
    await user.type(within(firstCard).getByLabelText("Note de justification"), "Updated one");
    await user.upload(within(secondCard).getByLabelText("Fichier justificatif"), createUploadFile());
    await user.type(within(secondCard).getByLabelText("Origine de la piece"), "ERP");

    await user.click(within(firstCard).getByRole("button", { name: "Enregistrer la justification" }));

    expect(await screen.findByText("enregistrement justification en cours")).toBeInTheDocument();
    expect(
      within(secondCard).getByRole("button", { name: "Ajouter la piece" })
    ).toBeDisabled();
    expect(
      within(secondCard).getByText("Action indisponible pendant la mise a jour en cours.")
    ).toBeInTheDocument();
    expect(mockedUpload).not.toHaveBeenCalled();
  });
});
