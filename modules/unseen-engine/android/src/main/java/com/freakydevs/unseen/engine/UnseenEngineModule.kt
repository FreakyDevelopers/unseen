package com.freakydevs.unseen.engine

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import androidx.core.content.FileProvider
import androidx.exifinterface.media.ExifInterface
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.face.FaceDetection
import com.google.mlkit.vision.face.FaceDetectorOptions
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.TextRecognizer
import com.google.mlkit.vision.text.devanagari.DevanagariTextRecognizerOptions
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import java.io.FileInputStream
import java.io.InputStream
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** A region to hide, in 0..1 coordinates of the upright image. */
class Region : Record {
  @Field var x: Double = 0.0
  @Field var y: Double = 0.0
  @Field var w: Double = 0.0
  @Field var h: Double = 0.0
  @Field var shape: String = "rect"
}

class RenderOptions : Record {
  /** blur | pixelate | solid | emoji */
  @Field var mode: String = "blur"
  /** 1 (light) .. 5 (max) */
  @Field var strength: Int = 3
  @Field var color: String = "#15171C"
  @Field var emoji: String = "\uD83D\uDE42"
  /** Longest side in pixels; 0 = original (capped for memory). */
  @Field var maxSize: Int = 0
  @Field var quality: Int = 92
  /** jpeg | png */
  @Field var format: String = "jpeg"
  /** preview files replace each other; final files are kept until clearWorkFiles. */
  @Field var preview: Boolean = false
}

class EngineException(message: String, cause: Throwable? = null) :
  CodedException("ERR_UNSEEN", message, cause)

class UnseenEngineModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val workDir: File
    get() = File(context.cacheDir, "unseen").apply { mkdirs() }

  // Decoding a big photo is the slow part, so keep the last two decodes around.
  private val cache = LinkedHashMap<String, Bitmap>()
  private var previewCounter = 0

  override fun definition() = ModuleDefinition {
    Name("UnseenEngine")

    AsyncFunction("analyze") { uri: String ->
      try {
        analyzeImpl(uri)
      } catch (e: Throwable) {
        throw EngineException("analyze: " + e.stackTraceToString().take(1800), e)
      }
    }

    AsyncFunction("render") { uri: String, regions: List<Region>, options: RenderOptions ->
      renderImpl(uri, regions, options)
    }

    AsyncFunction("readMetadata") { uri: String ->
      readMetadata(uri).toMap()
    }

    /** True only for the copy installed by the Play Store. Test copies get a Pro switch instead. */
    Function("installedFromPlay") {
      try {
        val pm = context.packageManager
        val pkg = context.packageName
        val installer = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
          pm.getInstallSourceInfo(pkg).installingPackageName
        } else {
          @Suppress("DEPRECATION")
          pm.getInstallerPackageName(pkg)
        }
        installer == "com.android.vending"
      } catch (e: Exception) {
        false
      }
    }

    Function("canSaveToGallery") {
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
    }

    AsyncFunction("saveToGallery") { fileUri: String -> saveToGalleryImpl(fileUri) }

    AsyncFunction("shareMany") { fileUris: List<String> -> shareManyImpl(fileUris) }

    /** Delete every copy this app made. Nothing lingers on the phone. */
    Function("clearWorkFiles") {
      cache.clear()
      workDir.deleteRecursively()
      Unit
    }
  }

  /** One thing found in the photo, in 0..1 coordinates of the upright image. */
  private data class Det(val l: Double, val t: Double, val r: Double, val b: Double, val kind: String, val text: String = "") {
    val w get() = r - l
    val h get() = b - t
    val area get() = max(0.0, w) * max(0.0, h)
    fun overlap(o: Det): Double = max(0.0, min(r, o.r) - max(l, o.l)) * max(0.0, min(b, o.b) - max(t, o.t))
    fun union(o: Det, kind: String = this.kind, text: String = this.text) =
      Det(min(l, o.l), min(t, o.t), max(r, o.r), max(b, o.b), kind, text)
  }

  /** A piece of the big photo, so small faces and far-away text look bigger to the models. */
  private data class Tile(val bmp: Bitmap, val x: Double, val y: Double, val w: Double, val h: Double)

  private fun tilesOf(bmp: Bitmap): List<Tile> {
    val cols = if (bmp.width >= bmp.height) 3 else 2
    val rows = if (bmp.width >= bmp.height) 2 else 3
    val overlap = 0.22
    val tw = 1.0 / cols * (1 + overlap)
    val th = 1.0 / rows * (1 + overlap)
    val out = ArrayList<Tile>()
    for (r in 0 until rows) for (c in 0 until cols) {
      val x = min(1.0 - tw, c * (1.0 - tw) / max(1, cols - 1))
      val y = min(1.0 - th, r * (1.0 - th) / max(1, rows - 1))
      val px = (x * bmp.width).roundToInt()
      val py = (y * bmp.height).roundToInt()
      val pw = min(bmp.width - px, (tw * bmp.width).roundToInt())
      val ph = min(bmp.height - py, (th * bmp.height).roundToInt())
      if (pw < 64 || ph < 64) continue
      out.add(Tile(Bitmap.createBitmap(bmp, px, py, pw, ph), px.toDouble() / bmp.width, py.toDouble() / bmp.height, pw.toDouble() / bmp.width, ph.toDouble() / bmp.height))
    }
    return out
  }

  private fun analyzeImpl(uri: String): Map<String, Any> {
    val meta = readMetadata(uri)
    val bmp = decode(uri, DETECT_SIZE)
    val image = InputImage.fromBitmap(bmp, 0)
    // Big photos are also checked in overlapping pieces at higher resolution.
    val tiles = if (max(meta.width, meta.height) >= 1600) tilesOf(decode(uri, TILE_SOURCE)) else emptyList()

    // ---- faces ----
    val faceDetector = FaceDetection.getClient(
      FaceDetectorOptions.Builder()
        .setPerformanceMode(FaceDetectorOptions.PERFORMANCE_MODE_ACCURATE)
        .setMinFaceSize(0.03f)
        .build()
    )
    val rawFaces = ArrayList<Det>()
    try {
      fun detect(img: Bitmap, ox: Double, oy: Double, sw: Double, sh: Double) {
        val fw = img.width.toDouble(); val fh = img.height.toDouble()
        for (f in Tasks.await(faceDetector.process(InputImage.fromBitmap(img, 0)))) {
          val b = f.boundingBox
          rawFaces.add(Det(ox + b.left / fw * sw, oy + b.top / fh * sh, ox + b.right / fw * sw, oy + b.bottom / fh * sh, "face"))
        }
      }
      detect(bmp, 0.0, 0.0, 1.0, 1.0)
      for (t in tiles) detect(t.bmp, t.x, t.y, t.w, t.h)
    } finally {
      faceDetector.close()
    }
    val faces = mergeFaces(rawFaces).map { d ->
      // Grow the box so hair, chin and ears are covered too.
      padded(d.l, d.t, d.w, d.h, 0.18, 0.28) + ("kind" to "face")
    }

    // ---- text: English-style letters, then Hindi and other Devanagari text ----
    val rawTexts = ArrayList<Det>()
    fun read(recognizer: TextRecognizer, img: Bitmap, ox: Double, oy: Double, sw: Double, sh: Double) {
      val fw = img.width.toDouble(); val fh = img.height.toDouble()
      val result = Tasks.await(recognizer.process(InputImage.fromBitmap(img, 0)))
      for (block in result.textBlocks) for (line in block.lines) {
        val b = line.boundingBox ?: continue
        val text = line.text.trim()
        if (text.isEmpty()) continue
        rawTexts.add(Det(ox + b.left / fw * sw, oy + b.top / fh * sh, ox + b.right / fw * sw, oy + b.bottom / fh * sh, classify(text), text))
      }
    }
    val latin = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
    try {
      read(latin, bmp, 0.0, 0.0, 1.0, 1.0)
      for (t in tiles) read(latin, t.bmp, t.x, t.y, t.w, t.h)
    } finally {
      latin.close()
    }
    val devanagari = TextRecognition.getClient(DevanagariTextRecognizerOptions.Builder().build())
    try {
      read(devanagari, bmp, 0.0, 0.0, 1.0, 1.0)
    } catch (e: Exception) {
      // Hindi reading is a bonus: the rest still works without it.
    } finally {
      devanagari.close()
    }

    // ---- QR codes and barcodes: they can hold links, Wi-Fi passwords and contact cards ----
    val scanner = BarcodeScanning.getClient()
    try {
      for (code in Tasks.await(scanner.process(image))) {
        val b = code.boundingBox ?: continue
        rawTexts.add(Det(b.left / bmp.width.toDouble(), b.top / bmp.height.toDouble(), b.right / bmp.width.toDouble(), b.bottom / bmp.height.toDouble(), "code", code.rawValue ?: ""))
      }
    } catch (e: Exception) {
      // A failed code scan should never block the rest.
    } finally {
      scanner.close()
    }
    tiles.forEach { it.bmp.recycle() }

    val texts = joinPlates(mergeTexts(rawTexts)).map { d ->
      // Codes get a quiet zone around them; text lines get room for the first and last letters.
      val (px, py) = if (d.kind == "code") Pair(d.w * 0.08, d.h * 0.08) else Pair(max(d.w * 0.04, d.h * 0.6), d.h * 0.3)
      val x0 = max(0.0, d.l - px); val y0 = max(0.0, d.t - py)
      val x1 = min(1.0, d.r + px); val y1 = min(1.0, d.b + py)
      mapOf("x" to x0, "y" to y0, "w" to (x1 - x0), "h" to (y1 - y0), "kind" to d.kind, "text" to d.text)
    }

    return mapOf(
      "width" to meta.width,
      "height" to meta.height,
      "faces" to faces,
      "texts" to texts,
      "meta" to meta.toMap()
    )
  }

  /** The same face found by the whole-photo pass and by a piece: keep one box that covers both. */
  private fun mergeFaces(all: List<Det>): List<Det> {
    val out = ArrayList<Det>()
    for (d in all.sortedByDescending { it.area }) {
      val i = out.indexOfFirst { o -> val ov = d.overlap(o); ov > 0.45 * min(d.area, o.area) }
      if (i >= 0) {
        // Keep the bigger box, but never let a face grow into a crowd.
        if (d.area > out[i].area) out[i] = d
      } else {
        out.add(d)
      }
    }
    return out
  }

  /** The same line read twice (whole photo, a piece, or two alphabets): keep the most telling reading. */
  private fun mergeTexts(all: List<Det>): List<Det> {
    val out = ArrayList<Det>()
    for (d in all.sortedWith(compareByDescending<Det> { PRIORITY[it.kind] ?: 0 }.thenByDescending { it.text.length })) {
      val i = out.indexOfFirst { o -> d.overlap(o) > 0.55 * min(d.area, o.area) }
      if (i >= 0) {
        val o = out[i]
        out[i] = o.union(d, o.kind, o.text)
      } else {
        out.add(d)
      }
    }
    return out
  }

  /** Two-row plates (bikes, trucks) are read as two short lines: join them into one plate. */
  private fun joinPlates(all: List<Det>): List<Det> {
    val list = all.toMutableList()
    var changed = true
    while (changed) {
      changed = false
      loop@ for (i in list.indices) for (j in list.indices) {
        if (i == j) continue
        val a = list[i]; val b = list[j]
        if (a.kind != "plate" && b.kind != "plate") continue
        if (!looksPlatePart(a.text) || !looksPlatePart(b.text)) continue
        val xOverlap = min(a.r, b.r) - max(a.l, b.l)
        val gap = b.t - a.b
        if (xOverlap > 0.5 * min(a.w, b.w) && gap >= -0.2 * a.h && gap < 0.9 * max(a.h, b.h)) {
          list[i] = a.union(b, "plate", a.text + " " + b.text)
          list.removeAt(j)
          changed = true
          break@loop
        }
      }
    }
    return list
  }

  private fun looksPlatePart(t: String): Boolean {
    val c = t.replace(Regex("[\\s.-]"), "")
    return c.length in 2..8 && c.all { it.isLetterOrDigit() }
  }

  private fun renderImpl(uri: String, regions: List<Region>, options: RenderOptions): Map<String, Any> {
      val cap = if (options.maxSize > 0) options.maxSize else ORIGINAL_CAP
      val src = try {
        decode(uri, cap)
      } catch (e: OutOfMemoryError) {
        cache.clear()
        decode(uri, 3072)
      }
      val out = src.copy(Bitmap.Config.ARGB_8888, true)
      val canvas = Canvas(out)
      val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)

      for (r in regions) {
        val rect = Rect(
          (r.x * out.width).roundToInt().coerceIn(0, out.width - 1),
          (r.y * out.height).roundToInt().coerceIn(0, out.height - 1),
          ((r.x + r.w) * out.width).roundToInt().coerceIn(1, out.width),
          ((r.y + r.h) * out.height).roundToInt().coerceIn(1, out.height)
        )
        if (rect.width() < 2 || rect.height() < 2) continue

        canvas.save()
        // Every style stays inside its own box (a plain fill would otherwise paint the whole photo).
        canvas.clipRect(rect)
        if (r.shape == "oval") {
          canvas.clipPath(Path().apply { addOval(RectF(rect), Path.Direction.CW) })
        }
        when (options.mode) {
          "solid" -> canvas.drawColor(parseColor(options.color))
          "emoji" -> {
            // Blur underneath first, so nothing shows around the edges of the emoji.
            val crop = Bitmap.createBitmap(src, rect.left, rect.top, rect.width(), rect.height())
            canvas.drawBitmap(blur(crop, 5), null, rect, paint)
            canvas.restore()
            canvas.save()
            drawEmoji(canvas, rect, options.emoji, r.shape == "oval")
          }
          else -> {
            val crop = Bitmap.createBitmap(src, rect.left, rect.top, rect.width(), rect.height())
            val effect = if (options.mode == "pixelate") pixelate(crop, options.strength) else blur(crop, options.strength)
            canvas.drawBitmap(effect, null, rect, paint)
          }
        }
        canvas.restore()
      }

      val png = options.format == "png"
      val name = if (options.preview) {
        // Keep only the newest older preview (still on screen), drop the rest.
        workDir.listFiles()
          ?.filter { it.name.startsWith("preview-") }
          ?.sortedByDescending { it.lastModified() }
          ?.drop(1)
          ?.forEach { it.delete() }
        "preview-${System.nanoTime()}.jpg"
      } else {
        "unseen-${System.currentTimeMillis()}-${(previewCounter++)}.${if (png) "png" else "jpg"}"
      }
      val file = File(workDir, name)
      // A bitmap written fresh carries no EXIF at all: no location, no device, no date.
      file.outputStream().use { os ->
        if (png && !options.preview) {
          out.compress(Bitmap.CompressFormat.PNG, 100, os)
        } else {
          out.compress(Bitmap.CompressFormat.JPEG, options.quality.coerceIn(40, 100), os)
        }
      }
      return mapOf("uri" to Uri.fromFile(file).toString(), "width" to out.width, "height" to out.height, "bytes" to file.length())
  }

  private fun saveToGalleryImpl(fileUri: String): String {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
        throw EngineException("Saving needs Android 10 or newer. Use Share instead.")
      }
      val file = File(Uri.parse(fileUri).path ?: throw EngineException("Bad file"))
      val mime = if (file.name.endsWith(".png")) "image/png" else "image/jpeg"
      val values = ContentValues().apply {
        put(MediaStore.Images.Media.DISPLAY_NAME, file.name)
        put(MediaStore.Images.Media.MIME_TYPE, mime)
        put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/Unseen")
        put(MediaStore.Images.Media.IS_PENDING, 1)
      }
      val resolver = context.contentResolver
      val target = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
        ?: throw EngineException("Could not create the gallery file")
      resolver.openOutputStream(target)?.use { os -> file.inputStream().use { it.copyTo(os) } }
      values.clear()
      values.put(MediaStore.Images.Media.IS_PENDING, 0)
      resolver.update(target, values, null, null)
      return target.toString()
  }

  /** Share several cleaned files at once (the JS share sheet only takes one). */
  private fun shareManyImpl(fileUris: List<String>) {
      val authority = context.packageName + ".SharingFileProvider"
      val uris = ArrayList(fileUris.map { u ->
        FileProvider.getUriForFile(context, authority, File(Uri.parse(u).path!!))
      })
      val intent = Intent(Intent.ACTION_SEND_MULTIPLE).apply {
        type = "image/*"
        putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      val chooser = Intent.createChooser(intent, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      (appContext.currentActivity ?: context).startActivity(chooser)
  }

  // ---------- image effects ----------

  /** Smooth blur: shrink through halving steps, then grow back with filtering. */
  private fun blur(src: Bitmap, strength: Int): Bitmap {
    val target = intArrayOf(28, 18, 12, 8, 5)[strength.coerceIn(1, 5) - 1]
    val longSide = max(src.width, src.height)
    if (longSide <= target) return src
    var cur = src
    var cw = src.width
    var ch = src.height
    while (max(cw, ch) / 2 >= target) {
      cw = max(1, cw / 2); ch = max(1, ch / 2)
      cur = Bitmap.createScaledBitmap(cur, cw, ch, true)
    }
    val scale = target.toDouble() / max(cw, ch)
    cur = Bitmap.createScaledBitmap(cur, max(1, (cw * scale).roundToInt()), max(1, (ch * scale).roundToInt()), true)
    // Grow back up in doubling steps, which reads as a soft blur instead of blocks.
    while (cur.width * 2 < src.width && cur.height * 2 < src.height) {
      cur = Bitmap.createScaledBitmap(cur, cur.width * 2, cur.height * 2, true)
    }
    return Bitmap.createScaledBitmap(cur, src.width, src.height, true)
  }

  private fun pixelate(src: Bitmap, strength: Int): Bitmap {
    val cells = intArrayOf(18, 13, 9, 6, 4)[strength.coerceIn(1, 5) - 1]
    val longSide = max(src.width, src.height)
    val s = cells.toDouble() / longSide
    val small = Bitmap.createScaledBitmap(src, max(1, (src.width * s).roundToInt()), max(1, (src.height * s).roundToInt()), true)
    return Bitmap.createScaledBitmap(small, src.width, src.height, false)
  }

  /** One emoji per face; wide text boxes get a row of them. */
  private fun drawEmoji(canvas: Canvas, rect: Rect, emoji: String, oval: Boolean) {
    val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { textAlign = Paint.Align.CENTER }
    val h = rect.height().toFloat()
    val w = rect.width().toFloat()
    val size = if (oval) min(w, h) * 1.05f else h * 0.95f
    p.textSize = size
    val glyph = max(1f, p.measureText(emoji))
    val count = if (oval) 1 else max(1, (w / glyph).roundToInt())
    val step = w / count
    if (!oval && glyph > step) p.textSize = size * step / glyph
    val baseline = rect.exactCenterY() - (p.descent() + p.ascent()) / 2
    for (i in 0 until count) canvas.drawText(emoji, rect.left + step * (i + 0.5f), baseline, p)
  }

  private fun parseColor(c: String): Int = try { Color.parseColor(c) } catch (e: Exception) { Color.BLACK }

  // ---------- decoding ----------

  private fun open(uri: String): InputStream {
    val u = Uri.parse(uri)
    return when (u.scheme) {
      "content" -> context.contentResolver.openInputStream(u) ?: throw EngineException("Cannot open photo")
      "file" -> FileInputStream(File(u.path!!))
      else -> FileInputStream(File(uri))
    }
  }

  private fun orientation(uri: String): Int = try {
    open(uri).use { ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL) }
  } catch (e: Exception) {
    ExifInterface.ORIENTATION_NORMAL
  }

  /** Decode upright, with the longest side at most [maxSide]. */
  private fun decode(uri: String, maxSide: Int): Bitmap {
    val key = "$uri@$maxSide"
    cache[key]?.let { return it }

    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    open(uri).use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0) throw EngineException("This file is not a photo Unseen can read")
    var sample = 1
    while (max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= maxSide) sample *= 2
    val opts = BitmapFactory.Options().apply {
      inSampleSize = sample
      inPreferredConfig = Bitmap.Config.ARGB_8888
    }
    var bmp = open(uri).use { BitmapFactory.decodeStream(it, null, opts) }
      ?: throw EngineException("This file is not a photo Unseen can read")

    val m = Matrix()
    when (orientation(uri)) {
      ExifInterface.ORIENTATION_ROTATE_90 -> m.postRotate(90f)
      ExifInterface.ORIENTATION_ROTATE_180 -> m.postRotate(180f)
      ExifInterface.ORIENTATION_ROTATE_270 -> m.postRotate(270f)
      ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> m.postScale(-1f, 1f)
      ExifInterface.ORIENTATION_FLIP_VERTICAL -> m.postScale(1f, -1f)
      ExifInterface.ORIENTATION_TRANSPOSE -> { m.postRotate(90f); m.postScale(-1f, 1f) }
      ExifInterface.ORIENTATION_TRANSVERSE -> { m.postRotate(270f); m.postScale(-1f, 1f) }
    }
    val longSide = max(bmp.width, bmp.height)
    if (longSide > maxSide) {
      val s = maxSide.toFloat() / longSide
      m.postScale(s, s)
    }
    if (!m.isIdentity) {
      bmp = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, m, true)
    }

    cache[key] = bmp
    while (cache.size > 2) cache.remove(cache.keys.first())
    return bmp
  }

  // ---------- metadata ----------

  data class Meta(
    val width: Int,
    val height: Int,
    val latitude: Double?,
    val longitude: Double?,
    val altitude: Double?,
    val takenAt: String?,
    val make: String?,
    val model: String?,
    val lens: String?,
    val software: String?,
    val owner: String?,
    val bytes: Long,
    val tagCount: Int
  ) {
    // Missing values are left out: the JS side reads them as undefined.
    fun toMap(): Map<String, Any> = mapOf(
      "width" to width, "height" to height,
      "latitude" to latitude, "longitude" to longitude, "altitude" to altitude,
      "takenAt" to takenAt, "make" to make, "model" to model, "lens" to lens,
      "software" to software, "owner" to owner, "bytes" to bytes, "tagCount" to tagCount
    ).filterValues { it != null }.mapValues { it.value!! }
  }

  private fun readMetadata(uri: String): Meta {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    open(uri).use { BitmapFactory.decodeStream(it, null, bounds) }
    val bytes = try {
      open(uri).use { s -> var n = 0L; val buf = ByteArray(64 * 1024); while (true) { val r = s.read(buf); if (r < 0) break; n += r }; n }
    } catch (e: Exception) { 0L }

    return try {
      open(uri).use { s ->
        val exif = ExifInterface(s)
        val ll = exif.latLong
        val rotated = exif.rotationDegrees == 90 || exif.rotationDegrees == 270
        val owner = listOf(ExifInterface.TAG_ARTIST, ExifInterface.TAG_CAMERA_OWNER_NAME, ExifInterface.TAG_COPYRIGHT)
          .mapNotNull { exif.getAttribute(it)?.trim()?.takeIf { v -> v.isNotEmpty() } }
          .firstOrNull()
        val count = ALL_TAGS.count { exif.getAttribute(it) != null }
        Meta(
          width = if (rotated) bounds.outHeight else bounds.outWidth,
          height = if (rotated) bounds.outWidth else bounds.outHeight,
          latitude = ll?.get(0),
          longitude = ll?.get(1),
          altitude = exif.getAltitude(Double.NaN).takeIf { !it.isNaN() && exif.getAttribute(ExifInterface.TAG_GPS_ALTITUDE) != null },
          takenAt = exif.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL) ?: exif.getAttribute(ExifInterface.TAG_DATETIME),
          make = exif.getAttribute(ExifInterface.TAG_MAKE)?.trim(),
          model = exif.getAttribute(ExifInterface.TAG_MODEL)?.trim(),
          lens = exif.getAttribute(ExifInterface.TAG_LENS_MODEL)?.trim(),
          software = exif.getAttribute(ExifInterface.TAG_SOFTWARE)?.trim(),
          owner = owner,
          bytes = bytes,
          tagCount = count
        )
      }
    } catch (e: Exception) {
      Meta(bounds.outWidth, bounds.outHeight, null, null, null, null, null, null, null, null, null, bytes, 0)
    }
  }

  // ---------- helpers ----------

  private fun padded(x: Double, y: Double, w: Double, h: Double, padX: Double, padY: Double): Map<String, Any> {
    val nx = max(0.0, x - w * padX)
    val ny = max(0.0, y - h * padY)
    val nw = min(1.0 - nx, w * (1 + 2 * padX))
    val nh = min(1.0 - ny, h * (1 + 2 * padY))
    return mapOf("x" to nx, "y" to ny, "w" to nw, "h" to nh)
  }

  /** Guess which text is personal: plates, phone or card numbers, emails, handles, links, addresses. */
  private fun classify(text: String): String {
    val t = text.trim()
    val lower = t.lowercase()
    val compact = t.replace(Regex("[\\s.\\-]"), "")
    val digits = compact.count { it.isDigit() }
    val letters = compact.count { it.isLetter() }
    return when {
      // Emails, UPI ids (name@okbank) and @handles.
      Regex("[\\w.+-]+@[\\w-]+(\\.[\\w.]+)?").containsMatchIn(t) -> "contact"
      Regex("(^|\\s)@[A-Za-z0-9_.]{3,}").containsMatchIn(t) -> "contact"
      // Links can point straight to a profile.
      Regex("(https?://|www\\.)|\\b[a-z0-9-]+\\.(com|in|net|org|io|me|co|app|link)\\b").containsMatchIn(lower) -> "contact"
      // Phone, card, ID and account numbers, even with a word in front ("Call 98765 43210").
      digits >= 7 && Regex("""\d[\d\s().+-]{5,}\d""").containsMatchIn(t) -> "number"
      isPlate(compact) -> "plate"
      isAddress(lower, digits) -> "address"
      else -> "text"
    }
  }

  /** Number plates: Indian formats first (MH 12 AB 1234, 22 BH 1234 AA), then any short mix of capitals and digits. */
  private fun isPlate(compact: String): Boolean {
    if (compact.length !in 4..11 || !compact.all { it.isLetterOrDigit() && it.code < 128 }) return false
    val up = compact.uppercase()
    // Readers often swap O and 0, I and 1 on plates, so check a version with those fixed too.
    val fixed = up.take(2) + up.substring(2).replace('O', '0').replace('I', '1')
    val india = Regex("^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{3,4}$")
    val indian = india.matches(up) || india.matches(fixed) || Regex("^[0-9]{2}BH[0-9]{4}[A-Z]{1,2}$").matches(up)
    if (indian) return true
    val digits = up.count { it.isDigit() }
    val letters = up.count { it.isLetter() }
    return compact == up && digits >= 2 && letters >= 1 && compact.length in 5..10
  }

  private fun isAddress(lower: String, digits: Int): Boolean {
    // A 6-digit Indian PIN or a 5-digit ZIP next to a place word, or a house number with a street word.
    if (Regex("\\b\\d{6}\\b").containsMatchIn(lower) && Regex("[a-z]{3,}").containsMatchIn(lower)) return true
    val words = ADDRESS_WORDS.any { Regex("\\b$it\\b").containsMatchIn(lower) }
    return words && digits >= 1
  }

  companion object {
    private const val DETECT_SIZE = 2048
    private const val TILE_SOURCE = 3072

    private val PRIORITY = mapOf("code" to 6, "contact" to 5, "number" to 4, "plate" to 3, "address" to 2, "text" to 0)

    private val ADDRESS_WORDS = listOf(
      "road", "rd", "street", "st", "lane", "ln", "avenue", "ave", "nagar", "colony", "sector", "flat", "apt",
      "apartment", "house", "floor", "block", "marg", "chowk", "near", "opp", "pin", "plot", "society", "tower", "phase"
    )
    private const val ORIGINAL_CAP = 6144

    private val ALL_TAGS = listOf(
      ExifInterface.TAG_GPS_LATITUDE, ExifInterface.TAG_GPS_LONGITUDE, ExifInterface.TAG_GPS_ALTITUDE,
      ExifInterface.TAG_GPS_TIMESTAMP, ExifInterface.TAG_GPS_DATESTAMP, ExifInterface.TAG_DATETIME,
      ExifInterface.TAG_DATETIME_ORIGINAL, ExifInterface.TAG_DATETIME_DIGITIZED, ExifInterface.TAG_OFFSET_TIME,
      ExifInterface.TAG_MAKE, ExifInterface.TAG_MODEL, ExifInterface.TAG_LENS_MAKE, ExifInterface.TAG_LENS_MODEL,
      ExifInterface.TAG_SOFTWARE, ExifInterface.TAG_ARTIST, ExifInterface.TAG_COPYRIGHT,
      ExifInterface.TAG_CAMERA_OWNER_NAME, ExifInterface.TAG_BODY_SERIAL_NUMBER, ExifInterface.TAG_LENS_SERIAL_NUMBER,
      ExifInterface.TAG_IMAGE_UNIQUE_ID, ExifInterface.TAG_USER_COMMENT, ExifInterface.TAG_IMAGE_DESCRIPTION,
      ExifInterface.TAG_F_NUMBER, ExifInterface.TAG_EXPOSURE_TIME, ExifInterface.TAG_ISO_SPEED_RATINGS,
      ExifInterface.TAG_FOCAL_LENGTH, ExifInterface.TAG_FLASH, ExifInterface.TAG_WHITE_BALANCE
    )
  }
}
