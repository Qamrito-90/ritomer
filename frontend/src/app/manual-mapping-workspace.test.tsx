import {render,screen,within} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {describe,expect,it,vi} from "vitest";
import { ManualMappingWorkspace,signedAccountBalance } from "./manual-mapping-workspace";
import type { ManualMappingProjection } from "../lib/api/manual-mapping";

const projection:ManualMappingProjection = {closingFolderId:"folder",taxonomyVersion:2,latestImportVersion:7,
  lines:["1000","2000"].map(accountCode=>({accountCode,accountLabel:accountCode,debit:"0.01",credit:"2.00"})),
  mappings:[{accountCode:"2000",targetCode:"OLD"}],targets:[{code:"NEW",label:"Cible",selectable:true},{code:"OLD",label:"Ancienne",selectable:true}],
  summary:{total:2,mapped:1,unmapped:1}};
describe("affectation collective",()=>{
  it("utilise les centimes exacts même au-delà de la précision Number",()=>{
    expect(signedAccountBalance("9007199254740994.01","9007199254740993.99","CHF")).toBe("CHF 0.02");
    expect(signedAccountBalance("0.01","2.00")).toBe("-1.99");
  });
  it("conserve la sélection filtrée, montre l’avant/après et envoie une seule commande explicite",async()=>{
    const user=userEvent.setup(),onBatch=vi.fn().mockResolvedValue({kind:"conflict",accounts:["2000"]});
    render(<ManualMappingWorkspace projection={projection} selectedTargets={{}} onBatch={onBatch} onWorkpaper={vi.fn()} disabled={false} onChange={vi.fn()} onSave={vi.fn()} onDelete={vi.fn()}/>);
    for(const code of ["1000","2000"]) await user.click(screen.getByRole("checkbox",{name:"Sélectionner le compte "+code}));
    await user.type(screen.getByLabelText("Rechercher un compte"),"1000");
    await user.selectOptions(screen.getByLabelText("Rubrique commune"),"NEW");
    await user.click(screen.getByText("Vérifier la sélection"));
    expect(screen.getByText("2000 · OLD → NEW")).toBeInTheDocument();
    expect(onBatch).not.toHaveBeenCalled();
    await user.click(screen.getByText("Appliquer à ces comptes"));
    expect(onBatch).toHaveBeenCalledTimes(1);
    expect(onBatch).toHaveBeenCalledWith({importVersion:7,taxonomyVersion:2,targetCode:"NEW",accounts:[{accountCode:"1000",expectedTarget:null},{accountCode:"2000",expectedTarget:"OLD"}]});
    expect(within(screen.getByRole("status")).getByText(/Aucune ligne appliquée.*2000/)).toBeInTheDocument();
  });
});
