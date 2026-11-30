package eu.embodyagile.superrunner

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

/**
 * The Examples folders (technical-design-examples-and-parsing.md §5.2, scenario E7): scripts are read
 * from Scripts/ and Scripts/Examples/ only, and bundled examples are written only into
 * Scripts/Examples/ and Data/Examples/.
 */
class SuperRunnerExamplesTest {
    private fun root(): File = Files.createTempDirectory("sr-examples").toFile().also {
        File(it, "Scripts").mkdirs()
        File(it, "Data").mkdirs()
    }

    @Test
    fun scriptFileReadsScriptsAndScriptsExamples() {
        val r = root()
        val paths = SuperRunnerPaths(r)
        assertEquals(File(r, "Scripts/find-pages.js").canonicalFile, paths.scriptFile("find-pages.js"))
        assertEquals(File(r, "Scripts/Examples/find-pages.js").canonicalFile, paths.scriptFile("Examples/find-pages.js"))
    }

    @Test
    fun scriptFileRefusesEverythingElse() {
        val paths = SuperRunnerPaths(root())
        for (name in listOf(
            "Examples/../settings.json", "Examples/../x.js", "Other/x.js", "Examples/Sub/x.js", "examples/x.js",
            "Examples/", "Examples/.hidden.js", "/Examples/x.js", "Examples//x.js", "Examples/x.txt",
        )) {
            assertThrows(name, SecurityException::class.java) { paths.scriptFile(name) }
        }
    }

    @Test
    fun exampleFileWritesOnlyIntoTheTwoExamplesFolders() {
        val r = root()
        val paths = SuperRunnerPaths(r)
        assertEquals(File(r, "Scripts/Examples/mark-pages.js").canonicalFile, paths.exampleFile("script", "mark-pages.js"))
        assertEquals(File(r, "Data/Examples/keyword-map.txt").canonicalFile, paths.exampleFile("data", "keyword-map.txt"))
        val refused = listOf(
            "script" to "../x.js", "script" to "Examples/x.js", "script" to "x.txt", "script" to ".x.js",
            "data" to "../map.txt", "data" to "map.js", "data" to "sub/map.txt", "data" to ".map.txt",
            "logs" to "x.log", "" to "x.js",
        )
        for ((kind, name) in refused) {
            assertThrows("$kind/$name", SecurityException::class.java) { paths.exampleFile(kind, name) }
        }
    }

    @Test
    fun anExamplesSymlinkPointingElsewhereIsRefused() {
        val r = root()
        val elsewhere = Files.createTempDirectory("sr-elsewhere").toFile()
        val link = File(r, "Scripts/Examples")
        try {
            Files.createSymbolicLink(link.toPath(), elsewhere.toPath())
        } catch (e: Exception) {
            assumeTrue("symlinks aren't available here", false)
        }
        val paths = SuperRunnerPaths(r)
        assertThrows(SecurityException::class.java) { paths.scriptFile("Examples/x.js") }
        assertThrows(SecurityException::class.java) { paths.exampleFile("script", "x.js") }
        assertThrows(SecurityException::class.java) { paths.scriptExamples() }
    }

    @Test
    fun theOldNamesStillWork() {
        val r = root()
        val paths = SuperRunnerPaths(r)
        assertEquals(File(r, "Scripts/count text-boxes_1.js").canonicalFile, paths.scriptFile("count text-boxes_1.js"))
        assertThrows(SecurityException::class.java) { paths.scriptFile("../x.js") }
    }
}
