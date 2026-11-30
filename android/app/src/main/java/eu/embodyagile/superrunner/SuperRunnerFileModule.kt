package eu.embodyagile.superrunner

import android.util.Log
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import java.io.File
import java.io.FileOutputStream

/**
 * SuperRunner's only native file access (docs/dev/history/technical-design-mvp.md §3.5, layer L3).
 *
 * Root-locked: it takes file names, never paths, and only touches Scripts/, Logs/ and
 * settings.json below EXPORT/SuperRunner (SuperRunnerPaths), plus the runner policy in the plugin host's
 * private folder (plugin-data/<pluginID>/runner-policy.json). It holds no delete and no general write;
 * writeExample writes only the bundled examples into Scripts/Examples and Data/Examples. The one call that
 * takes a path, statNote, only reads a .note file's size and date. listFiles and readTextFile only read,
 * in the standard folders, through SuperRunnerPaths' checks (design-script-parameters.md §7). listOwnFiles and
 * readOwnFile only read, in Data/ and Outputs/ (technical-design-files-on-device.md §7).
 *
 * The host checks the plugin's FILE:READ/WRITE grants for this code too (S0 §10); the JS side
 * (src/supernote/superRunnerFile.ts) checks them before every call as well.
 */
class SuperRunnerFileModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val NAME = "SuperRunnerFile"
        private const val TAG = "SuperRunnerFile"
        val STORAGE = File("/storage/emulated/0")
        val ROOT = File(STORAGE, "EXPORT/SuperRunner")
    }

    private val paths by lazy { SuperRunnerPaths(ROOT) }

    override fun getName(): String = NAME

    @ReactMethod
    fun ensureFolders(promise: Promise) {
        try {
            val ok = (paths.scripts.isDirectory || paths.scripts.mkdirs()) && (paths.logs.isDirectory || paths.logs.mkdirs()) &&
                (paths.data.isDirectory || paths.data.mkdirs())
            Log.d(TAG, "ensureFolders: $ok")
            promise.resolve(ok)
        } catch (e: Throwable) {
            Log.e(TAG, "ensureFolders failed", e)
            promise.reject("E_FOLDERS", e.message ?: e.toString(), e)
        }
    }

    /** The scripts in Scripts/ and in Scripts/Examples/ (named "Examples/<name>"); no other subfolder. */
    @ReactMethod
    fun listScripts(promise: Promise) {
        try {
            val list = Arguments.createArray()
            fun add(dir: File, prefix: String) {
                val files = dir.listFiles() ?: emptyArray()
                for (f in files.sortedBy { it.name.lowercase() }) {
                    if (!f.isFile || !SuperRunnerPaths.SCRIPT_NAME.matches(f.name) || f.name.startsWith(".")) continue
                    val entry = Arguments.createMap()
                    entry.putString("name", prefix + f.name)
                    entry.putDouble("size", f.length().toDouble())
                    entry.putDouble("mtimeMs", f.lastModified().toDouble())
                    list.pushMap(entry)
                }
            }
            add(paths.scripts, "")
            val examples = try { paths.scriptExamples() } catch (e: SecurityException) { null }
            if (examples != null && examples.isDirectory) add(examples, "${SuperRunnerPaths.EXAMPLES}/")
            promise.resolve(list)
        } catch (e: Throwable) {
            Log.e(TAG, "listScripts failed", e)
            promise.reject("E_LIST", e.message ?: e.toString(), e)
        }
    }

    @ReactMethod
    fun readScript(name: String, promise: Promise) {
        try {
            val file = paths.scriptFile(name)
            if (!file.isFile) throw IllegalStateException("no such script: $name")
            if (file.length() > SuperRunnerPaths.MAX_SCRIPT_BYTES) throw IllegalStateException("$name is larger than 256 KB")
            promise.resolve(file.readText(Charsets.UTF_8))
        } catch (e: Throwable) {
            Log.e(TAG, "readScript failed: $name", e)
            promise.reject("E_READ", e.message ?: e.toString(), e)
        }
    }

    @ReactMethod
    fun appendLog(name: String, text: String, promise: Promise) {
        try {
            val file = paths.logFile(name)
            file.parentFile?.mkdirs()
            val bytes = text.toByteArray(Charsets.UTF_8)
            if (file.exists() && file.length() + bytes.size > SuperRunnerPaths.MAX_LOG_BYTES) {
                throw IllegalStateException("$name would grow beyond 1 MB")
            }
            FileOutputStream(file, true).use { it.write(bytes) }
            promise.resolve(file.length().toDouble())
        } catch (e: Throwable) {
            Log.e(TAG, "appendLog failed: $name", e)
            promise.reject("E_LOG", e.message ?: e.toString(), e)
        }
    }

    /**
     * Writes (replaces) one bundled example: Scripts/Examples/<name> (`kind` "script") or
     * Data/Examples/<name> (`kind` "data"), creating the folder; returns the bytes written
     * (technical-design-examples-and-parsing.md §5.2). Nothing else can be reached through it.
     */
    @ReactMethod
    fun writeExample(kind: String, name: String, text: String, promise: Promise) {
        try {
            val bytes = text.toByteArray(Charsets.UTF_8)
            if (bytes.size > SuperRunnerPaths.MAX_SCRIPT_BYTES) throw IllegalStateException("$name would be larger than 256 KB")
            val file = paths.exampleFile(kind, name)
            file.parentFile?.mkdirs()
            FileOutputStream(file, false).use { it.write(bytes) }
            promise.resolve(bytes.size.toDouble())
        } catch (e: Throwable) {
            Log.e(TAG, "writeExample failed: $kind/$name", e)
            promise.reject("E_EXAMPLE", e.message ?: e.toString(), e)
        }
    }

    /** settings.json's text, or null when there is none yet. */
    @ReactMethod
    fun readSettings(promise: Promise) {
        try {
            val file = paths.settingsFile()
            if (!file.isFile) {
                promise.resolve(null)
                return
            }
            if (file.length() > SuperRunnerPaths.MAX_SETTINGS_BYTES) throw IllegalStateException("settings.json is larger than 64 KB")
            promise.resolve(file.readText(Charsets.UTF_8))
        } catch (e: Throwable) {
            Log.e(TAG, "readSettings failed", e)
            promise.reject("E_SETTINGS", e.message ?: e.toString(), e)
        }
    }

    /** Replaces settings.json with `text`. */
    @ReactMethod
    fun writeSettings(text: String, promise: Promise) {
        try {
            val bytes = text.toByteArray(Charsets.UTF_8)
            if (bytes.size > SuperRunnerPaths.MAX_SETTINGS_BYTES) throw IllegalStateException("settings would be larger than 64 KB")
            paths.root.mkdirs()
            FileOutputStream(paths.settingsFile(), false).use { it.write(bytes) }
            promise.resolve(true)
        } catch (e: Throwable) {
            Log.e(TAG, "writeSettings failed", e)
            promise.reject("E_SETTINGS", e.message ?: e.toString(), e)
        }
    }

    /** Writes (replaces) EXPORT/SuperRunner/Undo/<name>, the undo journal of one apply. */
    @ReactMethod
    fun writeUndo(name: String, text: String, promise: Promise) {
        try {
            val bytes = text.toByteArray(Charsets.UTF_8)
            if (bytes.size > SuperRunnerPaths.MAX_UNDO_BYTES) throw IllegalStateException("the undo journal would be larger than 1 MB")
            paths.undo.mkdirs()
            FileOutputStream(paths.undoFile(name), false).use { it.write(bytes) }
            promise.resolve(true)
        } catch (e: Throwable) {
            Log.e(TAG, "writeUndo failed: $name", e)
            promise.reject("E_UNDO", e.message ?: e.toString(), e)
        }
    }

    /** Writes (replaces) EXPORT/SuperRunner/Outputs/<folder>/<name>; returns the bytes written. */
    @ReactMethod
    fun writeOutput(folder: String, name: String, text: String, promise: Promise) {
        try {
            val bytes = text.toByteArray(Charsets.UTF_8)
            if (bytes.size > SuperRunnerPaths.MAX_OUTPUT_BYTES) throw IllegalStateException("$name would be larger than 5 MB")
            File(paths.outputs, folder).mkdirs()
            val file = paths.outputFile(folder, name)
            FileOutputStream(file, false).use { it.write(bytes) }
            promise.resolve(bytes.size.toDouble())
        } catch (e: Throwable) {
            Log.e(TAG, "writeOutput failed: $folder/$name", e)
            promise.reject("E_OUTPUT", e.message ?: e.toString(), e)
        }
    }

    /** Every .note below a folder of the standard folders (read only), as {path, mtimeMs, size}. */
    @ReactMethod
    fun listNotes(relative: String, recursive: Boolean, promise: Promise) {
        try {
            val dir = SuperRunnerPaths.storageFolder(STORAGE, relative)
            val list = Arguments.createArray()
            if (dir.isDirectory) {
                for (f in SuperRunnerPaths.notesIn(dir, recursive)) {
                    val m = Arguments.createMap()
                    m.putString("path", f.path)
                    m.putDouble("mtimeMs", f.lastModified().toDouble())
                    m.putDouble("size", f.length().toDouble())
                    list.pushMap(m)
                }
            }
            promise.resolve(list)
        } catch (e: Throwable) {
            Log.e(TAG, "listNotes failed: $relative", e)
            promise.reject("E_NOTES", e.message ?: e.toString(), e)
        }
    }

    /**
     * Names of the subfolders of a folder in the standard folders (read only; for choosing folders in
     * Settings). An empty path lists the standard folders that exist.
     */
    @ReactMethod
    fun listFolders(relative: String, promise: Promise) {
        try {
            if (relative.isEmpty()) {
                val roots = Arguments.createArray()
                SuperRunnerPaths.STORAGE_ROOTS.filter { File(STORAGE, it).isDirectory }.forEach { roots.pushString(it) }
                promise.resolve(roots)
                return
            }
            val dir = SuperRunnerPaths.storageFolder(STORAGE, relative)
            val names = Arguments.createArray()
            (dir.listFiles() ?: emptyArray())
                .filter { it.isDirectory && !it.name.startsWith(".") }
                .map { it.name }
                .sortedWith(String.CASE_INSENSITIVE_ORDER)
                .take(2000)
                .forEach { names.pushString(it) }
            promise.resolve(names)
        } catch (e: Throwable) {
            Log.e(TAG, "listFolders failed: $relative", e)
            promise.reject("E_FOLDERS", e.message ?: e.toString(), e)
        }
    }

    /**
     * Files directly in a folder of the standard folders whose extension is one of `exts`, as
     * {name, size, mtimeMs} (read only; the parameter pickers, design-script-parameters.md §7).
     */
    @ReactMethod
    fun listFiles(relative: String, exts: ReadableArray, promise: Promise) {
        try {
            val dir = SuperRunnerPaths.storageFolder(STORAGE, relative)
            val wanted = (0 until exts.size()).mapNotNull { exts.getString(it) }
            val list = Arguments.createArray()
            if (dir.isDirectory) {
                for (f in SuperRunnerPaths.filesIn(dir, wanted)) {
                    val m = Arguments.createMap()
                    m.putString("name", f.name)
                    m.putDouble("size", f.length().toDouble())
                    m.putDouble("mtimeMs", f.lastModified().toDouble())
                    list.pushMap(m)
                }
            }
            promise.resolve(list)
        } catch (e: Throwable) {
            Log.e(TAG, "listFiles failed: $relative", e)
            promise.reject("E_FILES", e.message ?: e.toString(), e)
        }
    }

    /** One text file's content, UTF-8, at most MAX_TEXT_FILE_BYTES (a `file` parameter's text()). */
    @ReactMethod
    fun readTextFile(relative: String, promise: Promise) {
        try {
            val file = SuperRunnerPaths.textFile(STORAGE, relative)
            if (!file.isFile) throw IllegalStateException("$relative doesn't exist")
            if (file.length() > SuperRunnerPaths.MAX_TEXT_FILE_BYTES) throw IllegalStateException("$relative is larger than 1 MB")
            promise.resolve(file.readText(Charsets.UTF_8))
        } catch (e: Throwable) {
            Log.e(TAG, "readTextFile failed: $relative", e)
            promise.reject("E_TEXT", e.message ?: e.toString(), e)
        }
    }

    /**
     * The files of Data/ or Outputs/ for the Data and Outputs tabs (read only,
     * technical-design-files-on-device.md §7): {files: [{path, size, mtimeMs}], more}.
     */
    @ReactMethod
    fun listOwnFiles(area: String, promise: Promise) {
        try {
            val (files, more) = SuperRunnerPaths.ownFilesIn(paths.ownArea(area))
            val list = Arguments.createArray()
            for ((rel, f) in files) {
                val m = Arguments.createMap()
                m.putString("path", rel)
                m.putDouble("size", f.length().toDouble())
                m.putDouble("mtimeMs", f.lastModified().toDouble())
                list.pushMap(m)
            }
            val result = Arguments.createMap()
            result.putArray("files", list)
            result.putInt("more", more)
            promise.resolve(result)
        } catch (e: Throwable) {
            Log.e(TAG, "listOwnFiles failed: $area", e)
            promise.reject("E_OWN", e.message ?: e.toString(), e)
        }
    }

    /**
     * The start of one file of Data/ or Outputs/, at most `maxBytes` (≤ 1 MB), decoded as UTF-8 with
     * replacement characters: {text, size, mtimeMs, truncated, binary}. Any extension: the viewer shows text.
     */
    @ReactMethod
    fun readOwnFile(area: String, path: String, maxBytes: Double, promise: Promise) {
        try {
            val file = paths.ownAreaFile(area, path)
            if (!file.isFile) throw IllegalStateException("no such file: $path")
            val limit = maxBytes.toLong().coerceIn(0L, SuperRunnerPaths.MAX_VIEW_BYTES.toLong()).toInt()
            val size = file.length()
            val bytes = ByteArray(minOf(size, limit.toLong()).toInt())
            file.inputStream().use { input ->
                var read = 0
                while (read < bytes.size) {
                    val n = input.read(bytes, read, bytes.size - read)
                    if (n < 0) break
                    read += n
                }
            }
            val head = bytes.copyOf(minOf(bytes.size, 8192))
            val result = Arguments.createMap()
            result.putString("text", String(bytes, Charsets.UTF_8))
            result.putDouble("size", size.toDouble())
            result.putDouble("mtimeMs", file.lastModified().toDouble())
            result.putBoolean("truncated", size > bytes.size)
            result.putBoolean("binary", head.any { it.toInt() == 0 })
            promise.resolve(result)
        } catch (e: Throwable) {
            Log.e(TAG, "readOwnFile failed: $area/$path", e)
            promise.reject("E_OWN", e.message ?: e.toString(), e)
        }
    }

    /** The runner policy's text, or null when there is none yet (technical-design-0.2.md D7). */
    @ReactMethod
    fun readPolicy(pluginId: String, promise: Promise) {
        try {
            val file = SuperRunnerPaths.policyFile(reactApplicationContext.filesDir, pluginId)
            if (!file.isFile) {
                promise.resolve(null)
                return
            }
            if (file.length() > SuperRunnerPaths.MAX_POLICY_BYTES) throw IllegalStateException("runner-policy.json is larger than 16 KB")
            promise.resolve(file.readText(Charsets.UTF_8))
        } catch (e: Throwable) {
            Log.e(TAG, "readPolicy failed", e)
            promise.reject("E_POLICY", e.message ?: e.toString(), e)
        }
    }

    /** Replaces the runner policy, atomically (a temporary file, then a rename). */
    @ReactMethod
    fun writePolicy(pluginId: String, text: String, promise: Promise) {
        try {
            val bytes = text.toByteArray(Charsets.UTF_8)
            if (bytes.size > SuperRunnerPaths.MAX_POLICY_BYTES) throw IllegalStateException("the policy would be larger than 16 KB")
            val file = SuperRunnerPaths.policyFile(reactApplicationContext.filesDir, pluginId)
            file.parentFile?.mkdirs()
            val tmp = File(file.parentFile, "runner-policy.json.tmp")
            FileOutputStream(tmp, false).use { it.write(bytes) }
            if (!tmp.renameTo(file)) {
                file.delete()
                if (!tmp.renameTo(file)) throw IllegalStateException("couldn't replace runner-policy.json")
            }
            promise.resolve(true)
        } catch (e: Throwable) {
            Log.e(TAG, "writePolicy failed", e)
            promise.reject("E_POLICY", e.message ?: e.toString(), e)
        }
    }

    @ReactMethod
    fun statNote(path: String, promise: Promise) {
        try {
            if (!path.endsWith(".note", ignoreCase = true)) throw SecurityException("not a .note file: $path")
            val file = File(path)
            val map = Arguments.createMap()
            map.putBoolean("exists", file.isFile)
            map.putDouble("mtimeMs", if (file.isFile) file.lastModified().toDouble() else 0.0)
            map.putDouble("size", if (file.isFile) file.length().toDouble() else 0.0)
            promise.resolve(map)
        } catch (e: Throwable) {
            Log.e(TAG, "statNote failed: $path", e)
            promise.reject("E_STAT", e.message ?: e.toString(), e)
        }
    }
}
