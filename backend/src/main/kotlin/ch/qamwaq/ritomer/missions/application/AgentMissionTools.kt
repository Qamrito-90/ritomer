package ch.qamwaq.ritomer.missions.application

import ch.qamwaq.ritomer.mapping.access.*
import ch.qamwaq.ritomer.missions.domain.*

/** Closed, typed read registry for the single local goal. The same reads supply decision preconditions. */
class AgentMissionTools(private val mapping: MappingMissionAccess) {
  fun account(s: MissionScope) = mapping.freeAccount(s.tenantId, s.folderId, s.accountCode)
  fun catalog() = mapping.catalog().takeIf { it.candidates.size == 24 }
  fun proposal(s: MissionScope, a: MissionAccount, c: MissionCatalog, target: String) = mapping.proposal(s.folderId, a, c, target)
  fun current(s: MissionScope, a: MissionAccount, c: MissionCatalog) = account(s) == a && catalog() == c
  fun current(s: MissionScope, p: Proposal): Boolean {
    val account = account(s) ?: return false
    val catalog = catalog() ?: return false
    return account.importVersion == p.importVersion && account.label == p.accountLabel &&
      catalog.version == p.taxonomyVersion && catalog.hash == p.taxonomyHash &&
      proposal(s, account, catalog, p.targetCode)?.fingerprint == p.fingerprint
  }
  companion object {
    const val ACCOUNT = "READ_FREE_ACCOUNT_V1"
    const val CATALOG = "READ_TARGET_CATALOG_V1"
  }
}
