package ch.qamwaq.ritomer.exports.application

import ch.qamwaq.ritomer.exports.domain.*
import java.util.UUID

interface ClosingReviewRepository {
  fun history(tenant:UUID,folder:UUID):List<ReviewConclusion>
  fun resolutions(tenant:UUID,folder:UUID):List<CorrectionResolution>
  fun resolve(tenant:UUID,folder:UUID,resolution:CorrectionResolution)
  fun append(tenant:UUID,folder:UUID,entry:ReviewConclusion)
}
