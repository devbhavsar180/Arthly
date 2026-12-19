package com.personal.myexpensetracker

import android.app.Activity
import android.content.Intent
import android.speech.RecognizerIntent
import android.speech.tts.TextToSpeech
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.util.Locale

class ArthlySpeechModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext), TextToSpeech.OnInitListener {

  private var speechPromise: Promise? = null
  private var tts: TextToSpeech? = null
  private var ttsReady = false

  private val activityEventListener: ActivityEventListener = object : BaseActivityEventListener() {
    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
      if (requestCode != SPEECH_REQUEST_CODE) return
      val promise = speechPromise ?: return
      speechPromise = null

      if (resultCode == Activity.RESULT_OK && data != null) {
        val matches = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
        val bestText = matches?.firstOrNull()?.trim().orEmpty()
        if (bestText.isNotEmpty()) {
          val map = Arguments.createMap().apply {
            putString("text", bestText)
            putBoolean("available", true)
          }
          promise.resolve(map)
        } else {
          promise.reject("NO_SPEECH", "No speech was recognized. Please try typing or speaking again.")
        }
      } else {
        promise.reject("CANCELLED", "Voice input cancelled.")
      }
    }
  }

  init {
    reactContext.addActivityEventListener(activityEventListener)
    try {
      tts = TextToSpeech(reactContext, this)
    } catch (_: Exception) {
      ttsReady = false
    }
  }

  override fun getName(): String = "ArthlySpeechModule"

  override fun onInit(status: Int) {
    ttsReady = (status == TextToSpeech.SUCCESS)
  }

  @ReactMethod
  fun isSpeechRecognitionAvailable(promise: Promise) {
    try {
      val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
      val resolved = intent.resolveActivity(reactContext.packageManager)
      promise.resolve(resolved != null)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun startVoiceRecognition(languageTag: String?, promptText: String?, promise: Promise) {
    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "Active screen unavailable for voice input.")
      return
    }
    if (speechPromise != null) {
      promise.reject("BUSY", "Voice recognition is already active.")
      return
    }

    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
      putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
      val locale = when ((languageTag ?: "gu").lowercase()) {
        "gu", "gu-in" -> "gu-IN"
        "hi", "hi-in" -> "hi-IN"
        "en", "en-in" -> "en-IN"
        else -> "gu-IN"
      }
      putExtra(RecognizerIntent.EXTRA_LANGUAGE, locale)
      putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
      putExtra(RecognizerIntent.EXTRA_PROMPT, promptText ?: "Speak in Gujarati, Hindi, or English...")
    }

    if (intent.resolveActivity(reactContext.packageManager) == null) {
      promise.reject(
        "SPEECH_UNAVAILABLE",
        "Device speech recognizer is unavailable. Use your keyboard mic or type your message."
      )
      return
    }

    speechPromise = promise
    try {
      activity.startActivityForResult(intent, SPEECH_REQUEST_CODE)
    } catch (e: Exception) {
      speechPromise = null
      promise.reject("SPEECH_ERROR", e.message ?: "Unable to open speech recognizer.")
    }
  }

  @ReactMethod
  fun speakText(text: String, languageTag: String?) {
    val engine = tts ?: return
    if (!ttsReady || text.isBlank()) return
    try {
      val locale = when ((languageTag ?: "en").lowercase()) {
        "gu", "gu-in" -> Locale("gu", "IN")
        "hi", "hi-in" -> Locale("hi", "IN")
        else -> Locale("en", "IN")
      }
      engine.language = locale
      engine.speak(text.take(400), TextToSpeech.QUEUE_FLUSH, null, "arthly-ai-tts")
    } catch (_: Exception) {
      // Fail gracefully without crashing UI
    }
  }

  @ReactMethod
  fun stopSpeaking() {
    try {
      tts?.stop()
    } catch (_: Exception) {
    }
  }

  override fun invalidate() {
    try {
      tts?.stop()
      tts?.shutdown()
    } catch (_: Exception) {
    }
    super.invalidate()
  }

  companion object {
    private const val SPEECH_REQUEST_CODE = 49102
  }
}
