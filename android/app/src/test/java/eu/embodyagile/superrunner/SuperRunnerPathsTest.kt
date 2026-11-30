package eu.embodyagile.superrunner

import java.io.File
import java.nio.file.Files
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Before
import org.junit.Test

/** Scenario S12 of docs/dev/history/technical-design-mvp.md: the root lock. Run: gradlew test */
class SuperRunnerPathsTest {
    private lateinit var root: File
    private lateinit var paths: SuperRunnerPaths

    @Before
    fun setUp() {
        root = Files.createTempDirectory("superrunner").toFile()
        File(root, "Scripts").mkdirs()
        File(root, "Logs").mkdirs()
        paths = SuperRunnerPaths(root)
    }

    @Test
    fun acceptsPlainNames() {
        assertEquals(File(root.canonicalFile, "Scripts/count text-boxes_1.js"), paths.scriptFile("count text-boxes_1.js"))
        assertEquals(File(root.canonicalFile, "Logs/2026-11-29_1124_frame-every-page.log"), paths.logFile("2026-11-29_1124_frame-every-page.log"))
    }

    @Test
    fun refusesTraversalAndPaths() {
        for (bad in listOf("../Note/x.js", "..\\x.js", "/storage/emulated/0/Note/x.js", "sub/x.js", ".hidden.js", "x.txt", "")) {
            assertThrows(SecurityException::class.java) { paths.scriptFile(bad) }
        }
        for (bad in listOf("../../x.log", "x.log", "2026-11-29_1124_../x.log", "2026-11-29_1124_Frame.log")) {
            assertThrows(SecurityException::class.java) { paths.logFile(bad) }
        }
    }

    @Test
    fun refusesSymlinkOutOfTheFolder() {
        val outside = File(Files.createTempDirectory("outside").toFile(), "evil.js").apply { writeText("x") }
        val link = File(root, "Scripts/evil.js").toPath()
        try {
            Files.createSymbolicLink(link, outside.toPath())
        } catch (e: Exception) {
            return // no symlink support on this machine
        }
        assertThrows(SecurityException::class.java) { paths.scriptFile("evil.js") }
    }

    @Test
    fun settingsFileIsInTheRoot() {
        assertEquals(File(root.canonicalFile, "settings.json"), paths.settingsFile())
        val outside = File(Files.createTempDirectory("outside").toFile(), "x.json").apply { writeText("{}") }
        try {
            Files.createSymbolicLink(File(root, "settings.json").toPath(), outside.toPath())
        } catch (e: Exception) {
            return // no symlink support on this machine
        }
        assertThrows(SecurityException::class.java) { paths.settingsFile() }
    }

    @Test
    fun policyFileIsInPluginData() {
        assertEquals(File(root.canonicalFile, "plugin-data/9fih4ot64rw9ky9n/runner-policy.json"), SuperRunnerPaths.policyFile(root, "9fih4ot64rw9ky9n"))
        for (bad in listOf("../x", "ABC", "9fih4ot64rw9ky9n/..", "", "a/b")) {
            assertThrows(SecurityException::class.java) { SuperRunnerPaths.policyFile(root, bad) }
        }
    }

    @Test
    fun storageFolderStaysInTheStandardFolders() {
        File(root, "Note/Work").mkdirs()
        File(root, "Document").mkdirs()
        assertEquals(File(root.canonicalFile, "Note/Work"), SuperRunnerPaths.storageFolder(root, "Note/Work"))
        assertEquals(File(root.canonicalFile, "Document"), SuperRunnerPaths.storageFolder(root, "Document"))
        for (bad in listOf("Note/../Android", "Android", "/Note", "Note//Work", "Note/./Work", "", "Note/../Document")) {
            assertThrows(SecurityException::class.java) { SuperRunnerPaths.storageFolder(root, bad) }
        }
    }

    @Test
    fun notesInListsNotesOnly() {
        val work = File(root, "Note/Work/Sub").apply { mkdirs() }
        File(root, "Note/Work/A.note").writeText("a")
        File(work, "B.note").writeText("b")
        File(root, "Note/Work/c.pdf").writeText("c")
        val dir = File(root, "Note/Work")
        assertEquals(listOf("A.note", "B.note"), SuperRunnerPaths.notesIn(dir, true).map { it.name })
        assertEquals(listOf("A.note"), SuperRunnerPaths.notesIn(dir, false).map { it.name })
    }

    @Test
    fun outputFilesStayInTheirFolder() {
        File(root, "Outputs/keyword-index").mkdirs()
        assertEquals(File(root.canonicalFile, "Outputs/keyword-index/index.csv"), paths.outputFile("keyword-index", "index.csv"))
        for ((folder, name) in listOf("../Logs" to "x.txt", "a/b" to "x.txt", "x" to "../x.txt", "x" to "noext", "x" to "a.toolongext12", "x" to ".hidden.txt", "x" to "a/b.txt", " x" to "a.txt", "" to "a.txt")) {
            assertThrows(SecurityException::class.java) { paths.outputFile(folder, name) }
        }
    }

    @Test
    fun undoJournalNames() {
        File(root, "Undo").mkdirs()
        assertEquals(File(root.canonicalFile, "Undo/2026-11-29_1126_standardize-keywords.json"), paths.undoFile("2026-11-29_1126_standardize-keywords.json"))
        for (bad in listOf("../x.json", "x.json", "2026-11-29_1126_X.json", "2026-11-29_1126_a.log")) {
            assertThrows(SecurityException::class.java) { paths.undoFile(bad) }
        }
    }
}
