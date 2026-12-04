package ch.qamwaq.ritomer.mapping.application

import ch.qamwaq.ritomer.mapping.domain.MappingReviewFlag
import java.util.UUID

interface MappingReviewFlagRepository {
  fun latest(tenant:UUID,folder:UUID,version:Int):List<MappingReviewFlag>
  fun byCommand(tenant:UUID,folder:UUID,command:UUID):MappingReviewFlag?
  fun append(tenant:UUID,folder:UUID,flag:MappingReviewFlag)
}
