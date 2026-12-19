package com.personal.myexpensetracker

import android.net.Uri
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.io.File

class ArthlyOcrModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "ArthlyOcrModule"

  @ReactMethod
  fun extractTextFromImage(uriString: String, promise: Promise) {
    try {
      val uri = Uri.parse(uriString)
      val image = InputImage.fromFilePath(reactContext, uri)
      val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
      recognizer.process(image)
        .addOnSuccessListener { visionText ->
          promise.resolve(visionText.text ?: "")
        }
        .addOnFailureListener { e ->
          promise.reject("OCR_FAILED", e.message ?: "On-device OCR could not read image.")
        }
    } catch (e: Exception) {
      promise.reject("OCR_ERROR", e.message ?: "Unable to process image for OCR.")
    }
  }

  @ReactMethod
  fun cleanupTempFile(uriString: String?) {
    if (uriString.isNullOrBlank()) return
    try {
      val uri = Uri.parse(uriString)
      val path = uri.path ?: return
      if (path.contains("shared_payment_") && path.contains(reactContext.cacheDir.absolutePath)) {
        val f = File(path)
        if (f.exists()) f.delete()
      }
    } catch (_: Exception) {
    }
  }
}
