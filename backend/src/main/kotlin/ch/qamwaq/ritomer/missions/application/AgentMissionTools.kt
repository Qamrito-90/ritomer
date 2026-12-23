package ch.qamwaq.ritomer.missions.application

import ch.qamwaq.ritomer.mapping.access.*
import ch.qamwaq.ritomer.missions.domain.*

/** Closed, typed read registry for the single local goal. The same reads supply decision preconditions. */
class AgentMissionTools(private val mapping: MappingMissionAccess,
  private val assignmentFolders: MissionAssignmentFolders = MissionAssignmentFolders.historical) {
  fun account(s: MissionScope) = mapping.freeAccount(s.tenantId, s.folderId, s.accountCode)
  fun catalog(s: MissionScope) = mapping.catalog().takeIf { it.candidates.size == 24 &&
    (!assignmentFolders.contains(s.tenantId, s.folderId) || (it.version == 2 && it.hash == M4_TAXONOMY_HASH)) }
  fun proposal(s: MissionScope, a: MissionAccount, c: MissionCatalog, target: String) = mapping.proposal(s.folderId, a, c, target)
  fun current(s: MissionScope, a: MissionAccount, c: MissionCatalog) = account(s) == a && catalog(s) == c
  fun current(s: MissionScope, p: Proposal, catalog: MissionCatalog): Boolean {
    val account = account(s) ?: return false
    return account.importVersion == p.importVersion && account.label == p.accountLabel &&
      catalog.version == p.taxonomyVersion && catalog.hash == p.taxonomyHash &&
      proposal(s, account, catalog, p.targetCode)?.fingerprint == p.fingerprint
  }
  companion object {
    const val M4_TAXONOMY_HASH = "a30766932748f81076120b61a72915c5bdd600d370049ec84f391d6b65cdc93b"
    const val ACCOUNT = "READ_FREE_ACCOUNT_V1"
    const val CATALOG = "READ_TARGET_CATALOG_V1"
  }
}
