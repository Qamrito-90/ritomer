import { RouterProvider } from "react-router-dom";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createAppMemoryRouter } from "./router";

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

const READY_CONTROLS = {
  closingFolderId: CLOSING_FOLDER.id,
  readiness: "READY",
  latestImportPresent: true,
  latestImportVersion: 2,
  mappingSummary: {
    total: 2,
    mapped: 2,
    unmapped: 0
  },
  controls: [
    {
      code: "LATEST_VALID_BALANCE_IMPORT_PRESENT",
      status: "PASS",
      message: "Latest valid balance import version 2 is available."
    },
    {
      code: "MANUAL_MAPPING_COMPLETE_ON_LATEST_IMPORT",
      status: "PASS",
      message: "Manual mapping is complete on the latest import."
    }
  ],
  nextAction: null,
  unmappedAccounts: []
};

const READY_MANUAL_MAPPING = {
  closingFolderId: CLOSING_FOLDER.id,
  latestImportVersion: 2,
  summary: {
    total: 2,
    mapped: 2,
    unmapped: 0
  },
  lines: [
    {
      accountCode: "1000",
      accountLabel: "Cash",
      debit: "100",
      credit: "0"
    },
    {
      accountCode: "2000",
      accountLabel: "Revenue",
      debit: "0",
      credit: "175"
    }
  ],
  mappings: [
    {
      accountCode: "1000",
      targetCode: "BS.ASSET"
    },
    {
      accountCode: "2000",
      targetCode: "PL.REVENUE"
    }
  ],
  targets: [
    {
      code: "BS.ASSET",
      label: "Actif",
      selectable: true
    },
    {
      code: "PL.REVENUE",
      label: "Produit",
      selectable: true
    }
  ]
};

const READY_FINANCIAL_SUMMARY = {
  closingFolderId: CLOSING_FOLDER.id,
  statementState: "PREVIEW_READY",
  latestImportVersion: 2,
  coverage: {
    totalLines: 2,
    mappedLines: 2,
    unmappedLines: 0,
    mappedShare: "1"
  },
  unmappedBalanceImpact: {
    debitTotal: "0",
    creditTotal: "0",
    netDebitMinusCredit: "0"
  },
  balanceSheetSummary: {
    assets: "100",
    liabilities: "0",
    equity: "0",
    currentPeriodResult: "175",
    totalAssets: "100",
    totalLiabilitiesAndEquity: "100"
  },
  incomeStatementSummary: {
    revenue: "175",
    expenses: "0",
    netResult: "175"
  }
};

const STRUCTURED_NO_DATA = {
  closingFolderId: CLOSING_FOLDER.id,
  statementState: "NO_DATA",
  presentationType: "STRUCTURED_PREVIEW",
  isStatutory: false,
  latestImportVersion: null,
  coverage: {
    totalLines: 0,
    mappedLines: 0,
    unmappedLines: 0,
    mappedShare: "0"
  },
  balanceSheet: null,
  incomeStatement: null
};

const STRUCTURED_BLOCKED = {
  closingFolderId: CLOSING_FOLDER.id,
  statementState: "BLOCKED",
  presentationType: "STRUCTURED_PREVIEW",
  isStatutory: false,
  taxonomyVersion: 2,
  nextAction: {
    code: "COMPLETE_MANUAL_MAPPING",
    path: `/api/closing-folders/${CLOSING_FOLDER.id}/mappings/manual`,
    actionable: true
  },
  latestImportVersion: 2,
  coverage: {
    totalLines: 3,
    mappedLines: 2,
    unmappedLines: 1,
    mappedShare: "0.6667"
  },
  balanceSheet: null,
  incomeStatement: null
};

const STRUCTURED_PREVIEW_READY = {
  closingFolderId: CLOSING_FOLDER.id,
  statementState: "PREVIEW_READY",
  presentationType: "STRUCTURED_PREVIEW",
  isStatutory: false,
  latestImportVersion: 2,
  coverage: {
    totalLines: 2,
    mappedLines: 2,
    unmappedLines: 0,
    mappedShare: "1"
  },
  balanceSheet: {
    groups: [
      {
        code: "BS.ASSET",
        label: "Actifs",
        total: "10",
        breakdowns: []
      },
      {
        code: "BS.LIABILITY",
        label: "Passifs",
        total: "10",
        breakdowns: [
          {
            code: "BS.LIABILITY.CURRENT",
            label: "Passifs courants",
            breakdownType: "SECTION",
            total: "10"
          }
        ]
      },
      {
        code: "BS.EQUITY",
        label: "Capitaux propres",
        total: "0",
        breakdowns: [
          {
            code: "BS.EQUITY.CORE",
            label: "Capitaux propres de base",
            breakdownType: "SECTION",
            total: "0"
          }
        ]
      }
    ],
    totals: {
      totalAssets: "10",
      totalLiabilities: "10",
      totalEquity: "0",
      currentPeriodResult: "0",
      totalLiabilitiesAndEquity: "10"
    }
  },
  incomeStatement: {
    groups: [
      {
        code: "PL.REVENUE",
        label: "Produits",
        total: "0",
        breakdowns: [
          {
            code: "PL.REVENUE.OPERATING",
            label: "Produits d exploitation",
            breakdownType: "SECTION",
            total: "0"
          },
          {
            code: "PL.REVENUE.OTHER",
            label: "Autres produits",
            breakdownType: "SECTION",
            total: "0"
          }
        ]
      },
      {
        code: "PL.EXPENSE",
        label: "Charges",
        total: "0",
        breakdowns: []
      }
    ],
    totals: {
      totalRevenue: "0",
      totalExpenses: "0",
      netResult: "0"
    }
  }
};

const INITIAL_WORKPAPERS = {
  closingFolderId: CLOSING_FOLDER.id,
  summaryCounts: {
    totalCurrentAnchors: 0,
    withWorkpaperCount: 0,
    readyForReviewCount: 0,
    reviewedCount: 0,
    staleCount: 0,
    missingCount: 0
  },
  items: [],
  staleWorkpapers: []
};

const EMPTY_EXPORT_PACKS = {
  items: []
};

const BLOCKED_MINIMAL_ANNEX = {
  closingFolderId: CLOSING_FOLDER.id,
  closingFolderStatus: "DRAFT",
  readiness: "BLOCKED",
  annexState: "BLOCKED",
  presentationType: "MINIMAL_OPERATIONAL_ANNEX",
  isStatutory: false,
  requiresHumanReview: true,
  legalNotice: {
    title: "Previsualisation non statutaire.",
    notOfficialCoAnnex: "Pas un livrable statutaire final.",
    noAutomaticValidation: "Aucune decision automatique.",
    humanReviewRequired: "requise."
  },
  basis: {
    controlsReadiness: "BLOCKED",
    latestImportVersion: null,
    taxonomyVersion: 2,
    structuredStatementState: "NO_DATA",
    structuredPresentationType: "STRUCTURED_PREVIEW",
    exportPack: null
  },
  blockers: [],
  warnings: [],
  annex: null
};

const EMPTY_MAPPING_SUGGESTIONS = {
  state: "DISABLED",
  closingFolderId: CLOSING_FOLDER.id,
  latestImportVersion: null,
  taxonomyVersion: 2,
  suggestions: [],
  errors: [
    {
      code: "AI_MAPPING_SUGGESTIONS_DISABLED",
      message: "Mapping suggestions are disabled."
    }
  ]
};

const DEFAULT_IMPORT_VERSIONS = [
  {
    closingFolderId: CLOSING_FOLDER.id,
    version: 2,
    importedAt: "2026-05-13T09:00:00Z",
    rowCount: 2,
    totalDebit: "100",
    totalCredit: "100"
  },
  {
    closingFolderId: CLOSING_FOLDER.id,
    version: 1,
    importedAt: "2026-05-12T09:00:00Z",
    rowCount: 1,
    totalDebit: "50",
    totalCredit: "50"
  }
];

const DEFAULT_IMPORT_DIFF = {
  version: 2,
  previousVersion: 1,
  added: [],
  removed: [],
  changed: []
};

const CLOSING_ROUTE = `/closing-folders/${CLOSING_FOLDER.id}`;

type ResponseFactory = () => Response | Promise<Response>;

function jsonResponse(status: number, payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json"
    }
  });
}

function textResponse(status: number, body: string, contentType = "text/plain") {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": contentType
    }
  });
}

const activeRouters: ReturnType<typeof createAppMemoryRouter>[] = [];

function renderClosingRoute() {
  const router = createAppMemoryRouter([CLOSING_ROUTE]);
  activeRouters.push(router);
  return render(<RouterProvider router={router} />);
}

function primeNominalRoute(
  fetchMock: ReturnType<typeof vi.fn>,
  {
    controls = () => jsonResponse(200, READY_CONTROLS),
    manualMapping = () => jsonResponse(200, READY_MANUAL_MAPPING),
    financialSummary = () => jsonResponse(200, READY_FINANCIAL_SUMMARY),
    financialStatementsStructured = () => jsonResponse(200, STRUCTURED_BLOCKED),
    workpapers = () => jsonResponse(200, INITIAL_WORKPAPERS)
  }: {
    controls?: ResponseFactory;
    manualMapping?: ResponseFactory;
    financialSummary?: ResponseFactory;
    financialStatementsStructured?: ResponseFactory;
    workpapers?: ResponseFactory;
  } = {}
) {
  fetchMock
    .mockResolvedValueOnce(jsonResponse(200, { activeTenant: ACTIVE_TENANT }))
    .mockResolvedValueOnce(jsonResponse(200, CLOSING_FOLDER))
    .mockImplementationOnce(() => Promise.resolve(controls()))
    .mockImplementationOnce(() => Promise.resolve(manualMapping()))
    .mockImplementationOnce(() => Promise.resolve(financialSummary()))
    .mockImplementationOnce(() => Promise.resolve(financialStatementsStructured()))
    .mockImplementationOnce(() => Promise.resolve(workpapers()))
    .mockResolvedValueOnce(jsonResponse(200, DEFAULT_IMPORT_VERSIONS))
    .mockResolvedValueOnce(jsonResponse(200, DEFAULT_IMPORT_DIFF))
    .mockResolvedValueOnce(jsonResponse(200, EMPTY_MAPPING_SUGGESTIONS))
    .mockResolvedValueOnce(jsonResponse(200, EMPTY_EXPORT_PACKS))
    .mockResolvedValueOnce(jsonResponse(200, BLOCKED_MINIMAL_ANNEX));
}

async function waitForNominalShell() {
  expect(await screen.findByRole("main", { name: "Dossier courant" })).toBeInTheDocument();
  expect(await screen.findByText("Import balance")).toBeInTheDocument();
  expect(await screen.findByText("Mapping manuel")).toBeInTheDocument();
  expect(await screen.findByText("Etat de preparation")).toBeInTheDocument();
  expect(await screen.findByText("Synthese financiere")).toBeInTheDocument();
  expect(await screen.findByText("Etats financiers structures")).toBeInTheDocument();
  expect(await screen.findByText("Justifications / Preuves")).toBeInTheDocument();
  expect(await screen.findByText("Suggestions de mapping a revoir")).toBeInTheDocument();
  expect(await screen.findByText("Pack export auditable")).toBeInTheDocument();
  expect(await screen.findByText("Annexe minimale")).toBeInTheDocument();

  const user = userEvent.setup();
  await user.click(screen.getByRole("tab", { name: "États" }));
}

function getRequestPaths(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.map((call) => String(call[0]));
}

function expectNoForbiddenPaths(paths: string[]) {
  expect(paths.filter((path) => path.includes("/financial-statements/structured"))).toHaveLength(1);
  expect(paths.filter((path) => path.includes("/imports/balance/versions"))).toHaveLength(2);
  expect(paths.filter((path) => path.includes("/diff-previous"))).toHaveLength(1);
  expect(paths.some((path) => path.includes("/financial-statements-structured"))).toBe(false);
  expect(paths.filter((path) => path.includes("/workpapers"))).toHaveLength(1);
  expect(paths.some((path) => /\/workpapers\/[^/]+/.test(path))).toBe(false);
  expect(paths.some((path) => path.includes("/documents"))).toBe(false);
  expect(paths.some((path) => /\/export-packs\/[^/]+\/content$/.test(path))).toBe(false);
  expect(paths.some((path) => path.includes("/ai"))).toBe(false);
}

function expectExistingBlocksVisible() {
  expect(screen.getByRole("main", { name: "Dossier courant" })).toBeInTheDocument();
  expect(screen.getByText("Import balance")).toBeInTheDocument();
  expect(screen.getByText("Mapping manuel")).toBeInTheDocument();
  expect(screen.getByText("Etat de preparation")).toBeInTheDocument();
  expect(screen.getByText("Synthese financiere")).toBeInTheDocument();
  expect(screen.getByText("Etats financiers structures")).toBeInTheDocument();
  expect(screen.getByText("Justifications / Preuves")).toBeInTheDocument();
}

function getFinancialStatementsStructuredSection() {
  const section = screen.getByText("Etats financiers structures").closest("section");
  expect(section).not.toBeNull();
  return within(section as HTMLElement);
}

function expectNodeBefore(first: HTMLElement, second: HTMLElement) {
  expect(Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(
    true
  );
}

describe("router financial statements structured", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn().mockImplementationOnce((input, init) => {
      expect(String(input)).toBe("/api/session/bootstrap");
      expect(init?.method).toBe("GET");
      return Promise.resolve(jsonResponse(404, {}));
    }));
  });

  afterEach(() => {
    cleanup();
    activeRouters.splice(0).forEach((router) => router.dispose());
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("places Etats financiers structures after Synthese financiere, loads the exact path once after /api/me and dossier, and keeps the request scope closed", async () => {
    const fetchMock = vi.mocked(global.fetch);
    primeNominalRoute(fetchMock);

    renderClosingRoute();
    await waitForNominalShell();

    const financialSummaryLabel = screen.getByText("Synthese financiere");
    const financialStatementsStructuredLabel = screen.getByText(
      "Etats financiers structures"
    );

    expectNodeBefore(financialSummaryLabel, financialStatementsStructuredLabel);

    const paths = getRequestPaths(fetchMock);
    expect(paths).toEqual([
      "/api/session/bootstrap",
      "/api/me",
      `/api/closing-folders/${CLOSING_FOLDER.id}`,
      `/api/closing-folders/${CLOSING_FOLDER.id}/controls`,
      `/api/closing-folders/${CLOSING_FOLDER.id}/mappings/manual`,
      `/api/closing-folders/${CLOSING_FOLDER.id}/financial-summary`,
      `/api/closing-folders/${CLOSING_FOLDER.id}/financial-statements/structured`,
      `/api/closing-folders/${CLOSING_FOLDER.id}/workpapers`,
      `/api/closing-folders/${CLOSING_FOLDER.id}/imports/balance/versions`,
      `/api/closing-folders/${CLOSING_FOLDER.id}/imports/balance/versions/2/diff-previous`,
      `/api/closing-folders/${CLOSING_FOLDER.id}/mappings/suggestions`,
      `/api/closing-folders/${CLOSING_FOLDER.id}/export-packs`,
      `/api/closing-folders/${CLOSING_FOLDER.id}/minimal-annex`
    ]);
    expectNoForbiddenPaths(paths);
  });

  it("shows chargement preview structuree while the request is pending and keeps the other blocks visible", async () => {
    const fetchMock = vi.mocked(global.fetch);
    primeNominalRoute(fetchMock, {
      financialStatementsStructured: () => new Promise(() => {})
    });

    renderClosingRoute();
    await waitForNominalShell();

    expect(await screen.findByText("chargement previsualisation structuree")).toBeInTheDocument();
    expectExistingBlocksVisible();
    expect(
      screen.queryByText(
        "Previsualisation structuree non statutaire. Pas un livrable statutaire final. Ne pas utiliser pour un depot officiel."
      )
    ).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(13);
  });

  it.each([
    { response: () => jsonResponse(400, {}), text: "etats financiers structures indisponibles" },
    { response: () => jsonResponse(401, {}), text: "authentification requise" },
    { response: () => jsonResponse(403, {}), text: "acces etats financiers structures refuse" },
    { response: () => jsonResponse(404, {}), text: "etats financiers structures introuvables" },
    { response: () => jsonResponse(500, {}), text: "erreur serveur etats financiers structures" },
    { response: () => Promise.reject(new Error("network")), text: "erreur reseau etats financiers structures" },
    { response: () => Promise.reject(new Error("timeout")), text: "timeout etats financiers structures" },
    { response: () => jsonResponse(418, {}), text: "etats financiers structures indisponibles" }
  ])("renders the exact preview structuree error state '$text' and keeps the existing blocks visible", async ({ response, text }) => {
    const fetchMock = vi.mocked(global.fetch);
    primeNominalRoute(fetchMock, {
      financialStatementsStructured: response
    });

    renderClosingRoute();
    await waitForNominalShell();

    expect(await screen.findByText(text)).toBeInTheDocument();
    expectExistingBlocksVisible();
    expect(screen.queryByRole("heading", { name: "Etat de la previsualisation structuree" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Bilan structure" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Compte de resultat structure" })).not.toBeInTheDocument();
    expect(
      screen.queryByText(
        "Previsualisation structuree non statutaire. Pas un livrable statutaire final. Ne pas utiliser pour un depot officiel."
      )
    ).not.toBeInTheDocument();
  });

  it.each([
    {
      label: "closingFolderId incoherent",
      response: () =>
        jsonResponse(200, {
          ...STRUCTURED_BLOCKED,
          closingFolderId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
        })
    },
    {
      label: "presentationType invalide",
      response: () =>
        jsonResponse(200, {
          ...STRUCTURED_BLOCKED,
          presentationType: "OTHER"
        })
    },
    {
      label: "isStatutory invalide",
      response: () =>
        jsonResponse(200, {
          ...STRUCTURED_BLOCKED,
          isStatutory: true
        })
    },
    {
      label: "NO_DATA avec balanceSheet non null",
      response: () =>
        jsonResponse(200, {
          ...STRUCTURED_NO_DATA,
          balanceSheet: STRUCTURED_PREVIEW_READY.balanceSheet
        })
    },
    {
      label: "BLOCKED avec latestImportVersion null",
      response: () =>
        jsonResponse(200, {
          ...STRUCTURED_BLOCKED,
          latestImportVersion: null
        })
    },
    {
      label: "PREVIEW_READY avec balanceSheet null",
      response: () =>
        jsonResponse(200, {
          ...STRUCTURED_PREVIEW_READY,
          balanceSheet: null
        })
    },
    {
      label: "PREVIEW_READY avec incomeStatement null",
      response: () =>
        jsonResponse(200, {
          ...STRUCTURED_PREVIEW_READY,
          incomeStatement: null
        })
    },
    {
      label: "PREVIEW_READY avec unmappedLines non nul",
      response: () =>
        jsonResponse(200, {
          ...STRUCTURED_PREVIEW_READY,
          coverage: {
            ...STRUCTURED_PREVIEW_READY.coverage,
            unmappedLines: 1
          }
        })
    },
    {
      label: "ordre bilan incoherent",
      response: () =>
        jsonResponse(200, {
          ...STRUCTURED_PREVIEW_READY,
          balanceSheet: {
            ...STRUCTURED_PREVIEW_READY.balanceSheet,
            groups: [
              STRUCTURED_PREVIEW_READY.balanceSheet.groups[1],
              STRUCTURED_PREVIEW_READY.balanceSheet.groups[0],
              STRUCTURED_PREVIEW_READY.balanceSheet.groups[2]
            ]
          }
        })
    },
    {
      label: "ordre compte de resultat incoherent",
      response: () =>
        jsonResponse(200, {
          ...STRUCTURED_PREVIEW_READY,
          incomeStatement: {
            ...STRUCTURED_PREVIEW_READY.incomeStatement,
            groups: [
              STRUCTURED_PREVIEW_READY.incomeStatement.groups[1],
              STRUCTURED_PREVIEW_READY.incomeStatement.groups[0]
            ]
          }
        })
    },
    {
      label: "champ coverage manquant",
      response: () =>
        jsonResponse(200, {
          ...STRUCTURED_BLOCKED,
          coverage: {
            totalLines: STRUCTURED_BLOCKED.coverage.totalLines,
            mappedLines: STRUCTURED_BLOCKED.coverage.mappedLines,
            unmappedLines: STRUCTURED_BLOCKED.coverage.unmappedLines
          }
        })
    },
    {
      label: "champ balanceSheet.totals manquant",
      response: () =>
        jsonResponse(200, {
          ...STRUCTURED_PREVIEW_READY,
          balanceSheet: {
            ...STRUCTURED_PREVIEW_READY.balanceSheet,
            totals: {
              totalAssets: STRUCTURED_PREVIEW_READY.balanceSheet.totals.totalAssets,
              totalLiabilities: STRUCTURED_PREVIEW_READY.balanceSheet.totals.totalLiabilities,
              totalEquity: STRUCTURED_PREVIEW_READY.balanceSheet.totals.totalEquity,
              currentPeriodResult:
                STRUCTURED_PREVIEW_READY.balanceSheet.totals.currentPeriodResult
            }
          }
        })
    },
    {
      label: "champ incomeStatement.totals manquant",
      response: () =>
        jsonResponse(200, {
          ...STRUCTURED_PREVIEW_READY,
          incomeStatement: {
            ...STRUCTURED_PREVIEW_READY.incomeStatement,
            totals: {
              totalRevenue: STRUCTURED_PREVIEW_READY.incomeStatement.totals.totalRevenue,
              totalExpenses: STRUCTURED_PREVIEW_READY.incomeStatement.totals.totalExpenses
            }
          }
        })
    },
    {
      label: "body 200 non JSON",
      response: () => textResponse(200, "not-json", "application/json")
    }
  ])("renders payload etats financiers structures invalide for $label", async ({ response }) => {
    const fetchMock = vi.mocked(global.fetch);
    primeNominalRoute(fetchMock, {
      financialStatementsStructured: response
    });

    renderClosingRoute();
    await waitForNominalShell();

    expect(
      await screen.findByText("payload etats financiers structures invalide")
    ).toBeInTheDocument();
    expectExistingBlocksVisible();
    expect(screen.queryByRole("heading", { name: "Etat de la previsualisation structuree" })).not.toBeInTheDocument();
  });

  it("renders the NO_DATA structured preview as a business-readable read-only state", async () => {
    const fetchMock = vi.mocked(global.fetch);
    primeNominalRoute(fetchMock, {
      financialStatementsStructured: () => jsonResponse(200, STRUCTURED_NO_DATA)
    });

    renderClosingRoute();
    await waitForNominalShell();
    const structured = getFinancialStatementsStructuredSection();

    expect(
      await structured.findByText("Previsualisation structuree non statutaire")
    ).toBeInTheDocument();
    expect(structured.getByText("Lecture seule. Revue humaine obligatoire avant usage engageant.")).toBeInTheDocument();
    expect(structured.getByText("Pas un livrable statutaire final. Ne pas utiliser comme depot officiel.")).toBeInTheDocument();
    expect(structured.getByText("Etat de revue")).toBeInTheDocument();
    expect(structured.getByText("aucune donnee")).toBeInTheDocument();
    expect(structured.getByText("Aucune previsualisation structuree exploitable pour le moment.")).toBeInTheDocument();
    expect(structured.getByText("Aucune version disponible")).toBeInTheDocument();
    expect(structured.getByText("Lignes total")).toBeInTheDocument();
    expect(structured.getByText("Lignes a mapper")).toBeInTheDocument();
    expect(structured.getByText("Aucune previsualisation structuree disponible.")).toBeInTheDocument();
    expect(structured.queryByRole("heading", { name: "Bilan structure" })).not.toBeInTheDocument();
    expect(
      structured.queryByRole("heading", { name: "Compte de resultat structure" })
    ).not.toBeInTheDocument();
  });

  it("renders the BLOCKED structured preview state and never renders nextAction.path as text, link or button", async () => {
    const fetchMock = vi.mocked(global.fetch);
    primeNominalRoute(fetchMock, {
      financialStatementsStructured: () => jsonResponse(200, STRUCTURED_BLOCKED)
    });

    renderClosingRoute();
    await waitForNominalShell();
    const structured = getFinancialStatementsStructuredSection();

    expect(
      await structured.findByText("Previsualisation structuree non statutaire")
    ).toBeInTheDocument();
    expect(structured.getByText("Etat de revue")).toBeInTheDocument();
    expect(structured.getByText("bloquee")).toBeInTheDocument();
    expect(structured.getByText("Previsualisation structuree bloquee par des elements a completer.")).toBeInTheDocument();
    expect(structured.getByText("Version 2")).toBeInTheDocument();
    expect(structured.getByText("Lignes total")).toBeInTheDocument();
    expect(structured.getByText("Lignes mappees")).toBeInTheDocument();
    expect(structured.getByText("Lignes a mapper")).toBeInTheDocument();
    expect(structured.getByText("Part mappee")).toBeInTheDocument();
    expect(structured.getByText("66.7 %")).toBeInTheDocument();
    expect(structured.getByText("Previsualisation structuree bloquee.")).toBeInTheDocument();
    expect(structured.queryByText(STRUCTURED_BLOCKED.nextAction.path)).not.toBeInTheDocument();
    expect(
      structured.queryByRole("link", { name: STRUCTURED_BLOCKED.nextAction.path })
    ).not.toBeInTheDocument();
    expect(
      structured.queryByRole("button", { name: STRUCTURED_BLOCKED.nextAction.path })
    ).not.toBeInTheDocument();
    expect(structured.queryByRole("heading", { name: "Bilan structure" })).not.toBeInTheDocument();
    expect(
      structured.queryByRole("heading", { name: "Compte de resultat structure" })
    ).not.toBeInTheDocument();
  });

  it("renders the PREVIEW_READY structured preview as readable sections, preserves backend order, keeps empty breakdown groups visible, and shows zero values", async () => {
    const fetchMock = vi.mocked(global.fetch);
    primeNominalRoute(fetchMock, {
      financialStatementsStructured: () => jsonResponse(200, STRUCTURED_PREVIEW_READY)
    });

    renderClosingRoute();
    await waitForNominalShell();
    const structured = getFinancialStatementsStructuredSection();

    expect(
      await structured.findByText("Previsualisation structuree non statutaire")
    ).toBeInTheDocument();
    expect(structured.getByText("previsualisation prete")).toBeInTheDocument();
    expect(structured.getByText("Previsualisation structuree disponible en lecture seule pour revue humaine.")).toBeInTheDocument();
    expect(structured.getByText("Version 2")).toBeInTheDocument();
    expect(structured.getByText("Lignes total")).toBeInTheDocument();
    expect(structured.getByText("Lignes mappees")).toBeInTheDocument();
    expect(structured.getByText("Lignes a mapper")).toBeInTheDocument();
    expect(structured.getByText("Part mappee")).toBeInTheDocument();
    expect(structured.getByText("100.0 %")).toBeInTheDocument();

    const bilanHeading = structured.getByRole("heading", { name: "Bilan structure" });
    const assetLabel = structured.getByText("Actifs");
    const liabilityLabel = structured.getByText("Passifs");
    const equityLabel = structured.getByText("Capitaux propres");
    expectNodeBefore(assetLabel, liabilityLabel);
    expectNodeBefore(liabilityLabel, equityLabel);

    const revenueLabel = structured.getByText("Produits");
    const expenseLabel = structured.getByText("Charges");
    expectNodeBefore(revenueLabel, expenseLabel);
    expectNodeBefore(
      structured.getByText("Produits d exploitation"),
      structured.getByText("Autres produits")
    );

    expect(bilanHeading).toBeInTheDocument();
    await userEvent.setup().click(structured.getByRole("button",{name:"Résultat"}));
    expect(
      structured.getByRole("heading", { name: "Compte de resultat structure" })
    ).toBeInTheDocument();
    expect(structured.getAllByText("Aucun detail disponible pour ce groupe.")).toHaveLength(2);
    expect(structured.getByText("Capitaux propres de base")).toBeInTheDocument();
    expect(structured.getByText("Passifs courants")).toBeInTheDocument();
    expect(structured.getByText("Produits d exploitation")).toBeInTheDocument();
    expect(structured.getByText("Autres produits")).toBeInTheDocument();
    expect(structured.getByText("Total actifs")).toBeInTheDocument();
    expect(structured.getByText("Total passifs")).toBeInTheDocument();
    expect(structured.getByText("Total capitaux propres")).toBeInTheDocument();
    expect(structured.getByText("Resultat de la periode")).toBeInTheDocument();
    expect(structured.getByText("Total passifs et capitaux propres")).toBeInTheDocument();
    expect(structured.getByText("Total produits")).toBeInTheDocument();
    expect(structured.getByText("Total charges")).toBeInTheDocument();
    expect(structured.getByText("Resultat net")).toBeInTheDocument();
    expect(structured.getAllByText("10.00").length).toBeGreaterThanOrEqual(4);
    expect(structured.getAllByText("0.00").length).toBeGreaterThanOrEqual(8);
  });

  it("ignores malformed taxonomyVersion and nextAction.path when the consumed subset remains valid", async () => {
    const fetchMock = vi.mocked(global.fetch);
    primeNominalRoute(fetchMock, {
      financialStatementsStructured: () =>
        jsonResponse(200, {
          ...STRUCTURED_PREVIEW_READY,
          taxonomyVersion: "malforme",
          nextAction: {
            code: "COMPLETE_MANUAL_MAPPING",
            path: 42,
            actionable: "oui"
          }
        })
    });

    renderClosingRoute();
    await waitForNominalShell();
    const structured = getFinancialStatementsStructuredSection();

    expect(await structured.findByText("previsualisation prete")).toBeInTheDocument();
    expect(structured.getByText("Bilan structure")).toBeInTheDocument();
    expect(structured.queryByText("42")).not.toBeInTheDocument();
    expect(structured.queryByRole("link", { name: "42" })).not.toBeInTheDocument();
    expect(structured.queryByRole("button", { name: "42" })).not.toBeInTheDocument();
  });
});
