package __PACKAGE__

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File

/**
 * SuperRunner I0 spike (0.2.0 device checks) - throwaway native helpers. Writes stay inside
 * EXPORT/SuperRunner (report, backup copy test) or are a single probe file in a private folder
 * (I0-5). Note files are only read (listing, copy source).
 */
class I2FileModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {

  override fun getName(): String = "I2File"

  private val storage: File = File("/storage/emulated/0").canonicalFile
  private val root: File = File(storage, "EXPORT/SuperRunner").canonicalFile
  private val notes: File = File(storage, "Note").canonicalFile
  private val spikeBackups: File = File(root, "Backups/spike-i2")

  private fun inside(dir: File, file: File): Boolean =
      file == dir || file.path.startsWith(dir.path + File.separator)

  private fun inRoot(path: String): File {
    val file = File(path).canonicalFile
    if (!inside(root, file)) throw SecurityException("outside EXPORT/SuperRunner: $path")
    return file
  }

  @ReactMethod
  fun appendText(path: String, content: String, promise: Promise) {
    try {
      val file = inRoot(path)
      file.parentFile?.mkdirs()
      file.appendText(content, Charsets.UTF_8)
      promise.resolve(file.length().toDouble())
    } catch (e: Exception) {
      promise.reject("I2_APPEND", e.message ?: e.toString(), e)
    }
  }

  /** I0-7: every .note below Note/ (or a subfolder), with size and date, and how long the walk took. */
  @ReactMethod
  fun listNotes(folder: String, promise: Promise) {
    try {
      val start = System.nanoTime()
      val dir = File(storage, folder).canonicalFile
      if (!inside(notes, dir)) throw SecurityException("not below Note/: $folder")
      val list = Arguments.createArray()
      var dirs = 0
      dir.walkTopDown().onEnter { dirs++; true }.forEach { f ->
        if (f.isFile && f.name.endsWith(".note", ignoreCase = true)) {
          val m = Arguments.createMap()
          m.putString("path", f.path)
          m.putDouble("size", f.length().toDouble())
          m.putDouble("mtimeMs", f.lastModified().toDouble())
          list.pushMap(m)
        }
      }
      val result = Arguments.createMap()
      result.putArray("notes", list)
      result.putInt("dirs", dirs)
      result.putDouble("ms", (System.nanoTime() - start) / 1e6)
      promise.resolve(result)
    } catch (e: Exception) {
      promise.reject("I2_LIST", e.message ?: e.toString(), e)
    }
  }

  /** I0-5: the folders Kotlin can see, and whether a small file can be written and read in each. */
  @ReactMethod
  fun privateDirs(jsPluginDir: String?, promise: Promise) {
    try {
      val result = Arguments.createMap()
      val candidates = linkedMapOf(
          "filesDir" to context.filesDir,
          "noBackupFilesDir" to context.noBackupFilesDir,
          "dataDir" to File(context.applicationInfo.dataDir),
          "externalFilesDir" to context.getExternalFilesDir(null),
          "jsPluginDir" to jsPluginDir?.let { File(it) },
      )
      for ((key, dir) in candidates) {
        val m = Arguments.createMap()
        m.putString("path", dir?.path ?: "null")
        try {
          if (dir != null) {
            dir.mkdirs()
            val probe = File(dir, "superrunner-i0-probe.txt")
            probe.writeText("probe", Charsets.UTF_8)
            m.putString("writeRead", if (probe.readText(Charsets.UTF_8) == "probe") "ok" else "read back differs")
            probe.delete()
          }
        } catch (e: Exception) {
          m.putString("writeRead", "failed: ${e.message}")
        }
        result.putMap(key, m)
      }
      result.putString("packageName", context.packageName)
      promise.resolve(result)
    } catch (e: Exception) {
      promise.reject("I2_DIRS", e.message ?: e.toString(), e)
    }
  }

  /** I0-10: copies a note below Note/ into EXPORT/SuperRunner/Backups/spike-i2/ and times it. */
  @ReactMethod
  fun copyNoteTest(path: String, promise: Promise) {
    try {
      val src = File(path).canonicalFile
      if (!inside(notes, src) || !src.name.endsWith(".note", ignoreCase = true)) throw SecurityException("not a note below Note/: $path")
      spikeBackups.mkdirs()
      val dest = File(spikeBackups, src.name)
      val start = System.nanoTime()
      src.copyTo(dest, overwrite = true)
      val ms = (System.nanoTime() - start) / 1e6
      val result = Arguments.createMap()
      result.putDouble("bytes", dest.length().toDouble())
      result.putDouble("ms", ms)
      result.putBoolean("sameSize", dest.length() == src.length())
      result.putDouble("freeBytes", root.usableSpace.toDouble())
      promise.resolve(result)
    } catch (e: Exception) {
      promise.reject("I2_COPY", e.message ?: e.toString(), e)
    }
  }

  /** Removes the spike's copies again (only Backups/spike-i2). */
  @ReactMethod
  fun deleteSpikeBackups(promise: Promise) {
    try {
      promise.resolve(if (spikeBackups.exists()) spikeBackups.deleteRecursively() else true)
    } catch (e: Exception) {
      promise.reject("I2_CLEAN", e.message ?: e.toString(), e)
    }
  }
}
