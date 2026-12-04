package ch.qamwaq.ritomer.closing.domain

import java.util.UUID

data class WorkspacePreferences(val revision:Int=0,val density:String="compact",val lastFolder:UUID?=null,val lastStep:String="overview")

data class TreePreference(val revision:Int=0,val branches:List<String>?=null)
