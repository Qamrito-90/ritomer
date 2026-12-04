package ch.qamwaq.ritomer.financials.domain
data class StatementOrder(val parent:String,val revision:Int,val taxonomyVersion:Int,val codes:List<String>)
data class OrderCommand(val parent:String,val expectedRevision:Int,val taxonomyVersion:Int,val importVersion:Int,val codes:List<String>)
