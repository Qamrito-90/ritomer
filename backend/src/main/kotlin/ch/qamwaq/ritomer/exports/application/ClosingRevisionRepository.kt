package ch.qamwaq.ritomer.exports.application

import ch.qamwaq.ritomer.exports.domain.ClosingRevision
import java.util.UUID

interface ClosingRevisionRepository {
  fun history(tenant:UUID,folder:UUID):List<ClosingRevision>
  fun append(tenant:UUID,folder:UUID,revision:ClosingRevision)
  fun linkPack(tenant:UUID,folder:UUID,pack:UUID)
}
