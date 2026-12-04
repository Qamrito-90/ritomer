package ch.qamwaq.ritomer.exports.infrastructure.persistence

import ch.qamwaq.ritomer.exports.domain.ExportPack
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.context.annotation.Profile
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Repository

@Repository
@Profile("local")
@ConditionalOnProperty(name=["ritomer.journal.enabled"],havingValue="true")
class JdbcExportPackJournalBasis(private val jdbc: JdbcClient) {
  fun save(pack: ExportPack) {
    jdbc.sql("insert into export_pack_journal_basis(tenant_id,closing_folder_id,pack_id,journal_revision) values (:tenant,:folder,:pack,:revision)")
      .param("tenant",pack.tenantId).param("folder",pack.closingFolderId).param("pack",pack.id)
      .param("revision",checkNotNull(pack.basisJournalRevision)).update()
  }
}
