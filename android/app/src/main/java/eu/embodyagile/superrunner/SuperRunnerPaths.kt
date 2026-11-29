package eu.embodyagile.superrunner

import java.io.File

/**
 * The root lock of the SuperRunnerFile module (docs/dev/history/technical-design-mvp.md §3.5,
 * layer L3), free of Android types so a JVM unit test covers it (SuperRunnerPathsTest).
 *
 * Callers pass file NAMES. A name must match its pattern, and the path built from it must still
 * resolve (canonically, symlinks followed) inside its folder; anything else is refused.
 */
class SuperRunnerPaths(root: File) {
    val root: File = root.canonicalFile
    val scripts: File = File(this.root, "Scripts")
    val logs: File = File(this.root, "Logs")

    companion object {
        val SCRIPT_NAME = Regex("^[A-Za-z0-9 ._-]{1,80}\\.js$")
        val LOG_NAME = Regex("^\\d{4}-\\d{2}-\\d{2}_\\d{4}_[a-z0-9-]{1,60}\\.log$")
        const val MAX_SCRIPT_BYTES = 256L * 1024
        const val MAX_LOG_BYTES = 1_000_000L
        const val MAX_SETTINGS_BYTES = 64L * 1024
    }

    /** Scripts/<name>, or SecurityException. */
    fun scriptFile(name: String): File = inside(scripts, name, SCRIPT_NAME, "script")

    /** Logs/<name>, or SecurityException. */
    fun logFile(name: String): File = inside(logs, name, LOG_NAME, "log")

    /** settings.json in the root (a fixed name), or SecurityException if it resolves elsewhere. */
    fun settingsFile(): File {
        val canonical = File(root, "settings.json").canonicalFile
        if (canonical.parentFile != root) throw SecurityException("settings.json outside SuperRunner's folder")
        return canonical
    }

    private fun inside(folder: File, name: String, pattern: Regex, what: String): File {
        if (!pattern.matches(name) || name == "." || name == ".." || name.startsWith(".")) {
            throw SecurityException("not a $what file name SuperRunner accepts: $name")
        }
        val file = File(folder, name)
        val canonicalFolder = folder.canonicalFile
        val canonical = file.canonicalFile
        if (canonical.parentFile != canonicalFolder) {
            throw SecurityException("$what file outside its folder: $name")
        }
        return canonical
    }
}
