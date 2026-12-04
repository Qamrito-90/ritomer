package ch.qamwaq.ritomer.imports.application
import ch.qamwaq.ritomer.imports.access.ImportMonetaryUnitAccess
import java.util.UUID
interface ImportMonetaryUnitRepository:ImportMonetaryUnitAccess {
  fun versions(tenant:UUID,folder:UUID):Map<Int,String>
  fun save(tenant:UUID,folder:UUID,version:Int,currency:String,actor:UUID)
}
