package eu.embodyagile.superrunner

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

/**
 * The read-only file access of script parameters (design-script-parameters.md §7, PA15):
 * SuperRunnerPaths.textFile and filesIn.
 */
class SuperRunnerTextFileTest {
    private fun refused(block: () -> Unit): Boolean = try { block(); false } catch (e: SecurityException) { true }

    private fun storage(): Pair<File, File> {
        val storage = Files.createTempDirectory("sr").toFile()
        val data = File(storage, "EXPORT/SuperRunner/Data").apply { mkdirs() }
        File(data, "map.csv").writeText("a,b")
        File(data, "notes.txt").writeText("x")
        File(data, "image.png").writeText("x")
        File(data, ".hidden.csv").writeText("x")
        return storage to data
    }

    @Test
    fun readsATextFileInTheStandardFolders() {
        val (storage, _) = storage()
        assertEquals("a,b", SuperRunnerPaths.textFile(storage, "EXPORT/SuperRunner/Data/map.csv").readText())
    }

    @Test
    fun refusesPathsOutTypesAndHiddenFiles() {
        val (storage, data) = storage()
        val outside = Files.createTempDirectory("out").toFile()
        File(outside, "secret.csv").writeText("s")
        Files.createSymbolicLink(File(data, "link.csv").toPath(), File(outside, "secret.csv").toPath())
        assertTrue(refused { SuperRunnerPaths.textFile(storage, "EXPORT/SuperRunner/Data/../../../etc/passwd.txt") })
        assertTrue(refused { SuperRunnerPaths.textFile(storage, "/etc/hosts.txt") })
        assertTrue(refused { SuperRunnerPaths.textFile(storage, "EXPORT/SuperRunner/Data/image.png") })
        assertTrue(refused { SuperRunnerPaths.textFile(storage, "EXPORT/SuperRunner/Data/x.note") })
        assertTrue(refused { SuperRunnerPaths.textFile(storage, "EXPORT/SuperRunner/Data/link.csv") })
        assertTrue(refused { SuperRunnerPaths.textFile(storage, "Other/map.csv") })
        assertTrue(refused { SuperRunnerPaths.textFile(storage, "map.csv") })
        assertTrue(refused { SuperRunnerPaths.textFile(storage, "EXPORT/SuperRunner/Data/.hidden.csv") })
    }

    @Test
    fun listsOnlyWantedExtensionsByName() {
        val (_, data) = storage()
        assertEquals(listOf("map.csv", "notes.txt"), SuperRunnerPaths.filesIn(data, listOf("csv", "txt", "exe")).map { it.name })
        assertTrue(SuperRunnerPaths.filesIn(data, listOf("exe")).isEmpty())
    }
}
