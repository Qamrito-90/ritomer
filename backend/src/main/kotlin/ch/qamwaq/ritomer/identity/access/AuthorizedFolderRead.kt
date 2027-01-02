package ch.qamwaq.ritomer.identity.access

import ch.qamwaq.ritomer.shared.application.AppendAuditEventCommand
import ch.qamwaq.ritomer.shared.application.AuditCorrelationContext
import ch.qamwaq.ritomer.shared.application.AuditTrail
import java.time.Instant
import java.util.UUID
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

/** One protected read per host session and selected tool. The caller owns the projection. */
class AuthorizedFolderRead(
  private val resolver: TenantAccessResolver,
  allowedFolders: Set<UUID>,
  private val audit: AuditTrail,
  private val name: String
) {
  sealed interface Outcome<out T>
  data class Success<T>(val report: T, val version: Int?, val status: String = "OK") : Outcome<T>
  enum class Refusal : Outcome<Nothing> {
    PARAMETRES_INVALIDES, DOSSIER_INDISPONIBLE, RESULTAT_INCOHERENT, RESULTAT_TROP_VOLUMINEUX,
    SERVICE_INDISPONIBLE, LIMITE_ATTEINTE, DELAI_DEPASSE
  }

  private val binding = resolver.resolveRequiredTenantAccess()
  private val folders = allowedFolders.toSet()
  private var remaining = 60
  private var revoked = false

  @Synchronized
  fun <T> call(id: UUID?, project: (TenantAccessContext, UUID) -> Outcome<T>): Outcome<T> {
    val outcome = if (remaining == 0) Refusal.LIMITE_ATTEINTE else {
      remaining--
      read(id, project)
    }
    val event = AppendAuditEventCommand(
      tenantId = binding.tenantId, actorUserId = binding.actorUserId, actorSubject = null,
      correlation = AuditCorrelationContext(UUID.randomUUID().toString()),
      action = "TOOL_READ", resourceType = "BUSINESS_TOOL", resourceId = name,
      metadata = mapOf(
        "at" to Instant.now().toString(),
        "outcome" to when (outcome) {
          is Success -> outcome.status
          is Refusal -> outcome.name
        },
        "folder" to if (outcome is Success) id.toString() else null,
        "version" to (outcome as? Success)?.version
      )
    )
    return try {
      audit.append(event)
      outcome
    } catch (_: Exception) {
      Refusal.SERVICE_INDISPONIBLE
    }
  }

  private fun <T> read(id: UUID?, project: (TenantAccessContext, UUID) -> Outcome<T>): Outcome<T> {
    val access = freshAccess() ?: return Refusal.DOSSIER_INDISPONIBLE
    if (id == null) return Refusal.PARAMETRES_INVALIDES
    if (id !in folders) return Refusal.DOSSIER_INDISPONIBLE
    val read = FutureTask { project(access, id) }
    Thread.startVirtualThread(read)
    val result = try {
      read.get(2, TimeUnit.SECONDS)
    } catch (_: TimeoutException) {
      revoked = true
      read.cancel(true)
      return Refusal.DELAI_DEPASSE
    } catch (_: InterruptedException) {
      revoked = true
      read.cancel(true)
      Thread.currentThread().interrupt()
      return Refusal.SERVICE_INDISPONIBLE
    } catch (_: Exception) {
      Refusal.DOSSIER_INDISPONIBLE
    }
    return if (freshAccess() != null) result else Refusal.DOSSIER_INDISPONIBLE
  }

  private fun freshAccess(): TenantAccessContext? {
    if (revoked) return null
    val current = try {
      resolver.resolveRequiredTenantAccess()
    } catch (_: Exception) {
      null
    }
    if (current != binding) revoked = true
    return current.takeUnless { revoked }
  }
}
