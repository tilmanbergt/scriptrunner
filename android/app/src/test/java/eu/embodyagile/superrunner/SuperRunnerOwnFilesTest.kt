package eu.embodyagile.superrunner

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

/**
 * The Data and Outputs tabs' reads (technical-design-files-on-device.md §7, F11): SuperRunnerPaths.ownArea,
 * ownAreaFile and ownFilesIn, and the `.js.txt` script names (§4, F2).
 */
class SuperRunnerOwnFilesTest {
    private fun refused(block: () -> Unit): Boolean = try { block(); false } catch (e: SecurityException) { true }

    private fun root(): SuperRunnerPaths {
        val root = Files.createTempDirectory("sr").toFile()
        val data = File(root, "Data").apply { mkdirs() }
        File(data, "map.txt").writeText("a -> b")
        File(data, "Examples").mkdirs()
        File(data, "Examples/keyword-map.txt").writeText("x")
        File(data, ".hidden.txt").writeText("x")
        File(data, ".git").mkdirs()
        File(data, ".git/config").writeText("x")
        File(root, "Outputs/find-pages").mkdirs()
        File(root, "Outputs/find-pages/report.txt").writeText("r")
        File(root, "settings.json").writeText("{}")
        return SuperRunnerPaths(root)
    }

    @Test
    fun listsTheFilesOfAnAreaWithoutHiddenOnes() {
        val paths = root()
        val (files, more) = SuperRunnerPaths.ownFilesIn(paths.ownArea("data"))
        assertEquals(listOf("Examples/keyword-map.txt", "map.txt"), files.map { it.first }.sorted())
        assertEquals(0, more)
        assertEquals(listOf("find-pages/report.txt"), SuperRunnerPaths.ownFilesIn(paths.ownArea("outputs")).first.map { it.first })
    }

    @Test
    fun readsAFileBelowAnArea() {
        val paths = root()
        assertEquals("x", paths.ownAreaFile("data", "Examples/keyword-map.txt").readText())
        assertEquals("r", paths.ownAreaFile("outputs", "find-pages/report.txt").readText())
    }

    @Test
    fun refusesEverythingElse() {
        val paths = root()
        assertTrue(refused { paths.ownArea("scripts") })
        assertTrue(refused { paths.ownAreaFile("data", "../settings.json") })
        assertTrue(refused { paths.ownAreaFile("data", "/etc/hosts") })
        assertTrue(refused { paths.ownAreaFile("data", ".hidden.txt") })
        assertTrue(refused { paths.ownAreaFile("data", "a//b.txt") })
        assertTrue(refused { paths.ownAreaFile("data", "a/b/c/d.txt") })
    }

    @Test
    fun refusesASymlinkOutOfAnArea() {
        val paths = root()
        val outside = File(paths.root, "settings.json")
        val link = File(paths.data, "link.txt")
        try {
            Files.createSymbolicLink(link.toPath(), outside.toPath())
        } catch (e: Exception) {
            return // no symlinks on this file system
        }
        assertTrue(refused { paths.ownAreaFile("data", "link.txt") })
        assertTrue(SuperRunnerPaths.ownFilesIn(paths.data).first.none { it.first == "link.txt" })
    }

    @Test
    fun scriptsMayEndInJsTxtButExamplesDont() {
        val paths = root()
        assertEquals("a.js.txt", paths.scriptFile("a.js.txt").name)
        assertTrue(refused { paths.scriptFile("a.txt") })
        assertTrue(refused { paths.exampleFile("script", "a.js.txt") })
        assertTrue(SuperRunnerPaths.OUTPUT_NAME.matches("report.html"))
        assertTrue(!SuperRunnerPaths.OUTPUT_NAME.matches(".x.txt"))
        assertTrue(!SuperRunnerPaths.OUTPUT_NAME.matches("noext"))
    }
}
