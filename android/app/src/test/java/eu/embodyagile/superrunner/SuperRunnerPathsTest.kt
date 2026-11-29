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
    fun noteFolderStaysBelowNote() {
        File(root, "Note/Work").mkdirs()
        assertEquals(File(root.canonicalFile, "Note/Work"), SuperRunnerPaths.noteFolder(root, "Note/Work"))
        for (bad in listOf("Note/../EXPORT", "EXPORT", "/Note", "Note//Work", "Note/./Work", "")) {
            assertThrows(SecurityException::class.java) { SuperRunnerPaths.noteFolder(root, bad) }
        }
    }
}
