package ch.qamwaq.ritomer.exports.infrastructure.persistence

import ch.qamwaq.ritomer.exports.application.ExportPackAlreadyExistsException
import ch.qamwaq.ritomer.exports.application.ExportPackRepository
import ch.qamwaq.ritomer.exports.domain.ExportPack
import java.time.OffsetDateTime
import java.util.UUID
import org.springframework.context.annotation.Profile
import org.springframework.jdbc.core.RowMapper
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Repository

@Repository
@Profile("!test")
class JdbcExportPackRepository(
  private val jdbcClient: JdbcClient, private val journal: JdbcExportPackJournalBasis? = null
) : ExportPackRepository {
  private val revisionColumn = if (journal == null) "null::bigint" else
    "(select journal_revision from export_pack_journal_basis j where (j.tenant_id,j.closing_folder_id,j.pack_id) = (export_pack.tenant_id,export_pack.closing_folder_id,export_pack.id))"

  override fun findByIdempotencyKey(tenantId: UUID, closingFolderId: UUID, idempotencyKey: String): ExportPack? =
    jdbcClient.sql(
      """
      select id,
             tenant_id,
             closing_folder_id,
             idempotency_key,
             source_fingerprint,
             storage_backend,
             storage_object_key,
             file_name,
             media_type,
             byte_size,
             checksum_sha256,
             basis_import_version,
             basis_taxonomy_version,
             created_at,
             created_by_user_id, (select u.display_name from app_user u where u.id=export_pack.created_by_user_id) as created_by_display_name, $revisionColumn as basis_journal_revision
      from export_pack
      where tenant_id = :tenantId
        and closing_folder_id = :closingFolderId
        and idempotency_key = :idempotencyKey
      """.trimIndent()
    )
      .param("tenantId", tenantId)
      .param("closingFolderId", closingFolderId)
      .param("idempotencyKey", idempotencyKey)
      .query(EXPORT_PACK_ROW_MAPPER)
      .optional()
      .orElse(null)

  override fun findById(tenantId: UUID, closingFolderId: UUID, exportPackId: UUID): ExportPack? =
    jdbcClient.sql(
      """
      select id,
             tenant_id,
             closing_folder_id,
             idempotency_key,
             source_fingerprint,
             storage_backend,
             storage_object_key,
             file_name,
             media_type,
             byte_size,
             checksum_sha256,
             basis_import_version,
             basis_taxonomy_version,
             created_at,
             created_by_user_id, (select u.display_name from app_user u where u.id=export_pack.created_by_user_id) as created_by_display_name, $revisionColumn as basis_journal_revision
      from export_pack
      where tenant_id = :tenantId
        and closing_folder_id = :closingFolderId
        and id = :id
      """.trimIndent()
    )
      .param("tenantId", tenantId)
      .param("closingFolderId", closingFolderId)
      .param("id", exportPackId)
      .query(EXPORT_PACK_ROW_MAPPER)
      .optional()
      .orElse(null)

  override fun findByClosingFolder(tenantId: UUID, closingFolderId: UUID): List<ExportPack> =
    jdbcClient.sql(
      """
      select id,
             tenant_id,
             closing_folder_id,
             idempotency_key,
             source_fingerprint,
             storage_backend,
             storage_object_key,
             file_name,
             media_type,
             byte_size,
             checksum_sha256,
             basis_import_version,
             basis_taxonomy_version,
             created_at,
             created_by_user_id, (select u.display_name from app_user u where u.id=export_pack.created_by_user_id) as created_by_display_name, $revisionColumn as basis_journal_revision
      from export_pack
      where tenant_id = :tenantId
        and closing_folder_id = :closingFolderId
      order by created_at desc, id desc
      """.trimIndent()
    )
      .param("tenantId", tenantId)
      .param("closingFolderId", closingFolderId)
      .query(EXPORT_PACK_ROW_MAPPER)
      .list()

  override fun create(exportPack: ExportPack): ExportPack {
      val inserted = jdbcClient.sql(
        """
        insert into export_pack (
          id,
          tenant_id,
          closing_folder_id,
          idempotency_key,
          source_fingerprint,
          storage_backend,
          storage_object_key,
          file_name,
          media_type,
          byte_size,
          checksum_sha256,
          basis_import_version,
          basis_taxonomy_version,
          created_at,
          created_by_user_id
        ) values (
          :id,
          :tenantId,
          :closingFolderId,
          :idempotencyKey,
          :sourceFingerprint,
          :storageBackend,
          :storageObjectKey,
          :fileName,
          :mediaType,
          :byteSize,
          :checksumSha256,
          :basisImportVersion,
          :basisTaxonomyVersion,
          :createdAt,
          :createdByUserId
        ) on conflict (tenant_id, closing_folder_id, idempotency_key) do nothing
        """.trimIndent()
      )
        .withExportPack(exportPack)
        .update()
      if (inserted == 0) throw ExportPackAlreadyExistsException("Idempotency key already exists.")
      if (exportPack.basisJournalRevision != null) checkNotNull(journal).save(exportPack)
      return exportPack
    }

  companion object {
    private val EXPORT_PACK_ROW_MAPPER = RowMapper<ExportPack> { rs, _ ->
      ExportPack(
        id = rs.getObject("id", UUID::class.java),
        tenantId = rs.getObject("tenant_id", UUID::class.java),
        closingFolderId = rs.getObject("closing_folder_id", UUID::class.java),
        idempotencyKey = rs.getString("idempotency_key"),
        sourceFingerprint = rs.getString("source_fingerprint"),
        storageBackend = rs.getString("storage_backend"),
        storageObjectKey = rs.getString("storage_object_key"),
        fileName = rs.getString("file_name"),
        mediaType = rs.getString("media_type"),
        byteSize = rs.getLong("byte_size"),
        checksumSha256 = rs.getString("checksum_sha256"),
        basisImportVersion = rs.getInt("basis_import_version"),
        basisTaxonomyVersion = rs.getInt("basis_taxonomy_version"),
        basisJournalRevision = rs.getObject("basis_journal_revision", java.lang.Long::class.java)?.toLong(),
        createdAt = rs.getObject("created_at", OffsetDateTime::class.java),
        createdByDisplayName=rs.getString("created_by_display_name"),
        createdByUserId = rs.getObject("created_by_user_id", UUID::class.java)
      )
    }
  }
}

private fun JdbcClient.StatementSpec.withExportPack(exportPack: ExportPack): JdbcClient.StatementSpec =
  param("id", exportPack.id)
    .param("tenantId", exportPack.tenantId)
    .param("closingFolderId", exportPack.closingFolderId)
    .param("idempotencyKey", exportPack.idempotencyKey)
    .param("sourceFingerprint", exportPack.sourceFingerprint)
    .param("storageBackend", exportPack.storageBackend)
    .param("storageObjectKey", exportPack.storageObjectKey)
    .param("fileName", exportPack.fileName)
    .param("mediaType", exportPack.mediaType)
    .param("byteSize", exportPack.byteSize)
    .param("checksumSha256", exportPack.checksumSha256)
    .param("basisImportVersion", exportPack.basisImportVersion)
    .param("basisTaxonomyVersion", exportPack.basisTaxonomyVersion)
    .param("createdAt", exportPack.createdAt)
    .param("createdByUserId", exportPack.createdByUserId)
