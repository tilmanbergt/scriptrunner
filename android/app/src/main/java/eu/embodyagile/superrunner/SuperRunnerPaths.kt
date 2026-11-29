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
        const val MAX_POLICY_BYTES = 16L * 1024
        val PLUGIN_ID = Regex("^[a-z0-9]{8,32}$")

        /**
         * The runner policy's file in the plugin host's private folder (technical-design-0.2.md D7):
         * <filesDir>/plugin-data/<pluginID>/runner-policy.json, outside the plugin's bundle folder
         * (files/plugins/<pluginID>), which a plugin update may replace.
         */
        /**
         * A folder below `Note/` from a storage-relative path ("Note/Work"), canonical, or
         * SecurityException: no `..`, no absolute path, no symlink out of Note/.
         */
        fun noteFolder(storage: File, relative: String): File {
            val segments = relative.split('/')
            if (segments.isEmpty() || segments[0] != "Note" || segments.any { it.isEmpty() || it == "." || it == ".." }) {
                throw SecurityException("not a folder below Note/: $relative")
            }
            val notes = File(storage.canonicalFile, "Note").canonicalFile
            val dir = File(storage.canonicalFile, relative).canonicalFile
            if (dir != notes && !dir.path.startsWith(notes.path + File.separator)) throw SecurityException("outside Note/: $relative")
            return dir
        }

        fun policyFile(filesDir: File, pluginId: String): File {
            if (!PLUGIN_ID.matches(pluginId)) throw SecurityException("not a plugin ID: $pluginId")
            val dir = File(filesDir.canonicalFile, "plugin-data/$pluginId")
            val file = File(dir, "runner-policy.json").canonicalFile
            if (file.parentFile != dir.canonicalFile) throw SecurityException("policy file outside its folder")
            return file
        }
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
