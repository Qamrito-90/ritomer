import { describe,expect,it } from "vitest";
import { normalizeBalance,readBalanceRows } from "./import-preview-panel";

describe("import depuis un tableur",()=>{
  it("préserve guillemets, décimales et retours à la ligne avec des colonnes réordonnées",()=>{
    const rows=readBalanceRows('Libellé\tCrédit\tCompte\tDébit\r\n"Banque ""A""\nCHF"\t0\t1000\t123.45', "\t");
    expect(normalizeBalance(rows,[2,0,3,1])).toBe('accountCode,accountLabel,debit,credit\r\n"1000","Banque ""A""\nCHF","123.45","0"');
  });
  it("refuse une colonne répétée, une ligne tronquée et des guillemets incomplets",()=>{
    expect(()=>normalizeBalance([["a","b","c","d"],["1","2","3","4"]],[0,0,2,3])).toThrow("distinctes");
    expect(()=>normalizeBalance([["a","b","c","d"],["1"]],[0,1,2,3])).toThrow("Ligne 2");
    expect(()=>readBalanceRows('a,b\n1,"non terminé',",")).toThrow("incomplète");
  });
});
