package ch.qamwaq.ritomer.financials.infrastructure.persistence

import ch.qamwaq.ritomer.financials.application.*
import ch.qamwaq.ritomer.financials.infrastructure.local.LocalAdjustmentJournal
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.module.kotlin.readValue
import java.sql.ResultSet
import java.time.LocalDate
import java.time.OffsetDateTime
import java.util.UUID
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Repository

@Repository
@LocalAdjustmentJournal
class JdbcAdjustmentJournalRepository(private val jdbc: JdbcClient, private val json: ObjectMapper) : AdjustmentJournalRepository {
  private val selection = "from adjustment_draft_revision where tenant_id=:tenant and closing_folder_id=:folder"
  private val replacement = "(select l.reversal_id from adjustment_replacement_link l where (l.tenant_id,l.closing_folder_id,l.draft_id)=(d.tenant_id,d.closing_folder_id,d.draft_id)) as replacement_for"

  override fun latest(tenant: UUID, folder: UUID): List<SavedAdjustment> =
    jdbc.sql("select d.*, $replacement from (select distinct on (draft_id) * $selection order by draft_id, revision desc) d order by entry_date desc, saved_at desc, draft_id")
      .param("tenant", tenant).param("folder", folder).query(::row).list()

  override fun byCommand(tenant: UUID, folder: UUID, command: UUID): SavedAdjustment? =
    jdbc.sql("select d.*, $replacement from (select * $selection and command_id=:command) d")
      .param("tenant", tenant).param("folder", folder).param("command", command).query(::row).optional().orElse(null)

  override fun append(tenant: UUID, folder: UUID, saved: SavedAdjustment) {
    jdbc.sql("""
      insert into adjustment_draft_revision (tenant_id,closing_folder_id,draft_id,revision,command_id,author_id,saved_at,import_version,entry_date,description,lines)
      values (:tenant,:folder,:id,:revision,:command,:author,:at,:basis,:date,:description,cast(:lines as jsonb))
    """.trimIndent()).param("tenant", tenant).param("folder", folder).param("id", saved.draftId)
      .param("revision", saved.revision).param("command", saved.commandId).param("author", saved.authorId)
      .param("at", saved.savedAt).param("basis", saved.importVersion).param("date", saved.date)
      .param("description", saved.description).param("lines", json.writeValueAsString(saved.lines)).update()
    if (saved.revision==1 && saved.replacementFor!=null)
      jdbc.sql("insert into adjustment_replacement_link(tenant_id,closing_folder_id,import_version,draft_id,reversal_id) values (:t,:f,:v,:d,:r)")
        .param("t",tenant).param("f",folder).param("v",saved.importVersion).param("d",saved.draftId).param("r",saved.replacementFor).update()
  }

  override fun dispositions(tenant: UUID,folder: UUID) =
    jdbc.sql("select * from adjustment_draft_disposition where tenant_id=:t and closing_folder_id=:f order by saved_at")
      .param("t",tenant).param("f",folder).query { rs,_ -> DraftDisposition(rs.getObject("command_id",UUID::class.java),
        rs.getObject("draft_id",UUID::class.java),rs.getInt("revision"),rs.getInt("import_version"),rs.getString("reason"),
        rs.getObject("actor_id",UUID::class.java),rs.getObject("saved_at",OffsetDateTime::class.java)) }.list()

  override fun appendDisposition(tenant: UUID, folder: UUID, disposition: DraftDisposition) {
    jdbc.sql("""insert into adjustment_draft_disposition(tenant_id,closing_folder_id,import_version,draft_id,revision,
      reason,command_id,actor_id,saved_at) values(:t,:f,:v,:id,:r,:reason,:cmd,:actor,:at)""")
      .param("t",tenant).param("f",folder).param("v",disposition.importVersion).param("id",disposition.draftId)
      .param("r",disposition.revision).param("reason",disposition.reason).param("cmd",disposition.commandId)
      .param("actor",disposition.actorId).param("at",disposition.savedAt).update()
  }

  override fun postings(tenant: UUID, folder: UUID): List<Posting> =
    jdbc.sql("""
      select p.*, d.lines from adjustment_posting p
      join adjustment_draft_revision d on (d.tenant_id,d.closing_folder_id,d.import_version,d.draft_id,d.revision)
        = (p.tenant_id,p.closing_folder_id,p.import_version,p.draft_id,p.draft_revision)
      where p.tenant_id=:tenant and p.closing_folder_id=:folder order by p.import_version,p.journal_revision
    """.trimIndent()).param("tenant", tenant).param("folder", folder).query { rs, _ ->
      val original = rs.getObject("original_id", UUID::class.java)
      val lines = json.readValue<List<JournalLine>>(rs.getString("lines"))
      Posting(rs.getObject("posting_id", UUID::class.java), rs.getObject("command_id", UUID::class.java),
        rs.getString("preview_hash"), rs.getInt("import_version"), rs.getLong("journal_revision"),
        rs.getObject("author_id", UUID::class.java), rs.getObject("saved_at", OffsetDateTime::class.java),
        PostingIntent(rs.getObject("draft_id", UUID::class.java), rs.getInt("draft_revision"), original,
          rs.getObject("entry_date", LocalDate::class.java), rs.getString("reason")),
        if (original == null) lines else lines.map { JournalLine(it.accountCode, it.credit, it.debit) })
    }.list()

  override fun appendPosting(tenant: UUID, folder: UUID, posting: Posting) {
    val intent = posting.intent
    jdbc.sql("""
      insert into adjustment_posting (tenant_id,closing_folder_id,import_version,journal_revision,posting_id,draft_id,
        draft_revision,kind,original_id,reason,entry_date,author_id,saved_at,command_id,preview_hash)
      values (:tenant,:folder,:version,:revision,:id,:draft,:draftRevision,:kind,:original,:reason,:date,:author,:at,:command,:hash)
    """.trimIndent()).param("tenant", tenant).param("folder", folder).param("version", posting.importVersion)
      .param("revision", posting.journalRevision).param("id", posting.id).param("draft", intent.draftId)
      .param("draftRevision", intent.draftRevision).param("kind", posting.kind.name)
      .param("original", intent.originalId, java.sql.Types.OTHER).param("reason", intent.reason)
      .param("date", intent.date).param("author", posting.authorId).param("at", posting.savedAt)
      .param("command", posting.commandId).param("hash", posting.previewHash).update()
  }

  override fun preparations(tenant: UUID, folder: UUID): List<Preparation> =
    jdbc.sql("select * from adjustment_preparation where tenant_id=:tenant and closing_folder_id=:folder order by saved_at,command_id")
      .param("tenant", tenant).param("folder", folder).query { rs, _ ->
        Preparation(rs.getObject("command_id", UUID::class.java), rs.getInt("import_version"), rs.getString("basis_hash"),
          rs.getBoolean("no_entries"), rs.getString("reason"), rs.getObject("author_id", UUID::class.java),
          rs.getObject("saved_at", OffsetDateTime::class.java))
      }.list()

  override fun appendPreparation(tenant: UUID, folder: UUID, preparation: Preparation) {
    jdbc.sql("""
      insert into adjustment_preparation (tenant_id,closing_folder_id,command_id,import_version,basis_hash,no_entries,reason,author_id,saved_at)
      values (:tenant,:folder,:command,:version,:hash,:none,:reason,:author,:at)
    """.trimIndent()).param("tenant", tenant).param("folder", folder).param("command", preparation.commandId)
      .param("version", preparation.importVersion).param("hash", preparation.basisHash).param("none", preparation.noEntries)
      .param("reason", preparation.reason).param("author", preparation.authorId).param("at", preparation.savedAt).update()
  }

  private fun row(rs: ResultSet, index: Int) = SavedAdjustment(
    rs.getObject("draft_id", UUID::class.java), rs.getInt("revision"), rs.getObject("command_id", UUID::class.java),
    rs.getObject("author_id", UUID::class.java), rs.getObject("saved_at", OffsetDateTime::class.java), rs.getInt("import_version"),
    rs.getObject("entry_date", LocalDate::class.java), rs.getString("description"), json.readValue(rs.getString("lines")),
    rs.getObject("replacement_for",UUID::class.java)
  )
}
