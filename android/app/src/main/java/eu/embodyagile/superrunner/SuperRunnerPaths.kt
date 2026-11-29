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
    val outputs: File = File(this.root, "Outputs")
    val undo: File = File(this.root, "Undo")
    /** The person's input files for `file` parameters (design-script-parameters.md PA-R3); SuperRunner never writes into it. */
    val data: File = File(this.root, "Data")

    companion object {
        val SCRIPT_NAME = Regex("^[A-Za-z0-9 ._-]{1,80}\\.js$")
        val LOG_NAME = Regex("^\\d{4}-\\d{2}-\\d{2}_\\d{4}_[a-z0-9-]{1,60}\\.log$")
        const val MAX_SCRIPT_BYTES = 256L * 1024
        const val MAX_LOG_BYTES = 1_000_000L
        const val MAX_SETTINGS_BYTES = 64L * 1024
        const val MAX_POLICY_BYTES = 16L * 1024
        const val MAX_OUTPUT_BYTES = 5L * 1024 * 1024
        const val MAX_UNDO_BYTES = 1_000_000L
        val UNDO_NAME = Regex("^\\d{4}-\\d{2}-\\d{2}_\\d{4}_[a-z0-9-]{1,60}\\.json$")
        // Same patterns as src/domain/limits.ts.
        val OUTPUT_FOLDER = Regex("^[A-Za-z0-9 _-]{1,60}$")
        val OUTPUT_NAME = Regex("^[A-Za-z0-9 _-][A-Za-z0-9 ._-]{0,79}\\.(txt|md|csv|json)$")
        val PLUGIN_ID = Regex("^[a-z0-9]{8,32}$")

        /**
         * The runner policy's file in the plugin host's private folder (technical-design-0.2.md D7):
         * <filesDir>/plugin-data/<pluginID>/runner-policy.json, outside the plugin's bundle folder
         * (files/plugins/<pluginID>), which a plugin update may replace.
         */
        /** The standard top-level folders rights may name (same list as src/domain/limits.ts). */
        val STORAGE_ROOTS = listOf("Note", "Document", "INBOX", "EXPORT", "SCREENSHOT", "MyStyle")
        const val MAX_LISTED_NOTES = 5000

        /** Files a `file` parameter may read (same list and size as src/domain/limits.ts). */
        val TEXT_FILE_TYPES = listOf("txt", "md", "csv", "json")
        const val MAX_TEXT_FILE_BYTES = 1024L * 1024
        const val MAX_LISTED_FILES = 2000

        /**
         * One text file from a storage-relative path ("EXPORT/SuperRunner/Data/map.csv"), canonical,
         * directly in a folder that storageFolder accepts, with an extension from TEXT_FILE_TYPES, or
         * SecurityException: no `..`, no absolute path, no symlink pointing elsewhere.
         */
        fun textFile(storage: File, relative: String): File {
            val at = relative.lastIndexOf('/')
            if (at <= 0) throw SecurityException("not a file in a folder: $relative")
            val name = relative.substring(at + 1)
            val ext = name.substringAfterLast('.', "").lowercase()
            if (name.isEmpty() || name.startsWith(".") || ext !in TEXT_FILE_TYPES) {
                throw SecurityException("not a text file SuperRunner reads (${TEXT_FILE_TYPES.joinToString()}): $relative")
            }
            val dir = storageFolder(storage, relative.substring(0, at))
            val file = File(dir, name).canonicalFile
            if (file.parentFile != dir) throw SecurityException("file outside its folder: $relative")
            return file
        }

        /** Files directly in `dir` whose extension is one of `exts`, by name, at most MAX_LISTED_FILES. */
        fun filesIn(dir: File, exts: List<String>): List<File> {
            val wanted = exts.map { it.lowercase() }.filter { it in TEXT_FILE_TYPES || it == "note" }.toSet()
            return (dir.listFiles() ?: emptyArray())
                .filter { it.isFile && !it.name.startsWith(".") && it.name.substringAfterLast('.', "").lowercase() in wanted }
                .sortedWith(compareBy(String.CASE_INSENSITIVE_ORDER) { it.name })
                .take(MAX_LISTED_FILES)
        }

        /**
         * A folder from a storage-relative path ("Note/Work", "Document"), canonical, inside one of
         * STORAGE_ROOTS, or SecurityException: no `..`, no absolute path, no symlink out of its root.
         */
        fun storageFolder(storage: File, relative: String): File {
            val segments = relative.split('/')
            if (segments.isEmpty() || segments[0] !in STORAGE_ROOTS || segments.any { it.isEmpty() || it == "." || it == ".." }) {
                throw SecurityException("not a folder in ${STORAGE_ROOTS.joinToString()}: $relative")
            }
            val root = File(storage.canonicalFile, segments[0]).canonicalFile
            val dir = File(storage.canonicalFile, relative).canonicalFile
            if (dir != root && !dir.path.startsWith(root.path + File.separator)) throw SecurityException("outside ${segments[0]}/: $relative")
            return dir
        }

        /** Every .note file below `dir` (recursive or not), at most MAX_LISTED_NOTES, symlinks not followed out of `dir`. */
        fun notesIn(dir: File, recursive: Boolean): List<File> {
            val base = dir.canonicalFile
            val out = ArrayList<File>()
            val walk = if (recursive) base.walkTopDown() else base.walkTopDown().maxDepth(1)
            for (f in walk.onEnter { d -> d.canonicalFile.let { it == base || it.path.startsWith(base.path + File.separator) } }) {
                if (f.isFile && f.name.endsWith(".note", ignoreCase = true)) {
                    out.add(f)
                    if (out.size >= MAX_LISTED_NOTES) break
                }
            }
            return out.sortedBy { it.path }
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

    /** Undo/<name>, or SecurityException (the undo journal of one apply, technical-design-0.2.md §7.7). */
    fun undoFile(name: String): File = inside(undo, name, UNDO_NAME, "undo journal")

    /** Outputs/<folder>/<name>, or SecurityException: one folder level, fixed name patterns. */
    fun outputFile(folder: String, name: String): File {
        if (!OUTPUT_FOLDER.matches(folder) || folder.isBlank() || folder.trim() != folder) {
            throw SecurityException("not an output folder name SuperRunner accepts: $folder")
        }
        return inside(File(outputs, folder), name, OUTPUT_NAME, "output")
    }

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
