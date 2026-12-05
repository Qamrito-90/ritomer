package ch.qamwaq.ritomer.shared.application

/** Fixed identity and migration locations for the optional local closing environment. */
object LocalClosingMigrations {
  const val COMBINED = "ritomer.closing-missions.enabled"
  const val ROLE = "ritomer_ux_m3"
  const val PORT = 15471
  const val URL = "jdbc:postgresql://127.0.0.1:15471/ritomer_ux_m3"
  const val STATE_DIRECTORY = "C:/dev/ritomer/out/ux96-m3-integrated/m2"
  const val SIMULATOR_PORT = 18049

  val capabilities = mapOf(
    "presentation-order" to ("closing-presentation" to listOf(25)),
    "comparison" to ("closing-comparison" to listOf(26)),
    "document-library" to ("closing-documents" to listOf(23)),
    "mapping-flags" to ("closing-mapping-review" to listOf(22)),
    "workspace-preferences" to ("closing-preferences" to listOf(17)),
    "successor" to ("closing-successor" to listOf(18)),
    "closing-review" to ("closing-review" to listOf(20, 21, 24))
  )

  fun journalLocations(enabled: (String) -> Boolean): Map<String, List<Int>> = buildMap {
    put("classpath:db/migration", (1..11).toList())
    put("classpath:db/closing-journal", listOf(13, 14, 15, 16, 19, 27))
    capabilities.forEach { (feature, migration) ->
      if (enabled(feature)) put("classpath:db/" + migration.first, migration.second)
    }
  }

  val combinedLocations = journalLocations { true } + ("classpath:db/m3-local" to listOf(12)) +
    ("classpath:db/m4-local" to listOf(28))
}
