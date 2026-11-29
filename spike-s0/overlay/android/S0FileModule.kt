package __PACKAGE__

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File

/**
 * SuperRunner S0 spike - throwaway native file access. Every write is root-locked to
 * EXPORT/SuperRunner (a first try of design §3.5); probeList is the only unlocked call and only
 * lists names, to see whether the host blocks native reads without FILE:READ (P2a).
 */
class S0FileModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {

  override fun getName(): String = "S0File"

  private val root: File = File("/storage/emulated/0/EXPORT/SuperRunner").canonicalFile

  private fun inRoot(path: String): File {
    val file = File(path).canonicalFile
    if (file != root && !file.path.startsWith(root.path + File.separator)) {
      throw SecurityException("outside EXPORT/SuperRunner: $path")
    }
    return file
  }

  @ReactMethod
  fun probeList(path: String, promise: Promise) {
    try {
      val names = Arguments.createArray()
      (File(path).list() ?: throw IllegalStateException("list() returned null for $path")).sorted().forEach { names.pushString(it) }
      promise.resolve(names)
    } catch (e: Exception) {
      promise.reject("S0_PROBE", e.message ?: e.toString(), e)
    }
  }

  @ReactMethod
  fun ensureDir(path: String, promise: Promise) {
    try {
      val dir = inRoot(path)
      promise.resolve(dir.isDirectory || dir.mkdirs())
    } catch (e: Exception) {
      promise.reject("S0_DIR", e.message ?: e.toString(), e)
    }
  }

  @ReactMethod
  fun listDir(path: String, promise: Promise) {
    try {
      val names = Arguments.createArray()
      (inRoot(path).list() ?: emptyArray()).sorted().forEach { names.pushString(it) }
      promise.resolve(names)
    } catch (e: Exception) {
      promise.reject("S0_LIST", e.message ?: e.toString(), e)
    }
  }

  @ReactMethod
  fun readText(path: String, promise: Promise) {
    try {
      val file = inRoot(path)
      if (!file.isFile) {
        promise.resolve(null)
        return
      }
      if (file.length() > 256 * 1024) throw IllegalStateException("larger than 256 KB: $path")
      promise.resolve(file.readText(Charsets.UTF_8))
    } catch (e: Exception) {
      promise.reject("S0_READ", e.message ?: e.toString(), e)
    }
  }

  @ReactMethod
  fun writeText(path: String, content: String, promise: Promise) {
    try {
      val file = inRoot(path)
      file.parentFile?.mkdirs()
      file.writeText(content, Charsets.UTF_8)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("S0_WRITE", e.message ?: e.toString(), e)
    }
  }

  @ReactMethod
  fun appendText(path: String, content: String, promise: Promise) {
    try {
      val file = inRoot(path)
      file.parentFile?.mkdirs()
      file.appendText(content, Charsets.UTF_8)
      promise.resolve(file.length().toDouble())
    } catch (e: Exception) {
      promise.reject("S0_APPEND", e.message ?: e.toString(), e)
    }
  }
}
