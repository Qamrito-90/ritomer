package ch.qamwaq.ritomer.workpapers.infrastructure.local

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty
import org.springframework.context.annotation.Profile

@Target(AnnotationTarget.CLASS)
@Retention(AnnotationRetention.RUNTIME)
@Profile("local")
@ConditionalOnProperty(name=["ritomer.journal.enabled","ritomer.document-library.enabled"],havingValue="true")
annotation class LocalDocumentLibrary
