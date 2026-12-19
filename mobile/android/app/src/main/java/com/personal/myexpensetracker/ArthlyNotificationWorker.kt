package com.personal.myexpensetracker

import android.content.Context
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class ArthlyNotificationWorker(
  private val appContext: Context,
  workerParams: WorkerParameters
) : Worker(appContext, workerParams) {

  override fun doWork(): Result {
    val prefs = appContext.getSharedPreferences(ArthlyNotificationModule.PREFS_NAME, Context.MODE_PRIVATE)
    val enabled = prefs.getBoolean(ArthlyNotificationModule.KEY_BG_ENABLED, false)
    val apiBase = prefs.getString(ArthlyNotificationModule.KEY_API_URL, null)
    val token = prefs.getString(ArthlyNotificationModule.KEY_ACCESS_TOKEN, null)

    if (!enabled || apiBase.isNullOrBlank() || token.isNullOrBlank()) {
      return Result.success()
    }

    var postedAny = false
    try {
      // 1. Trigger smart reminder evaluation (daily summary, recurring bills, goal pace, AI tip)
      httpCall("$apiBase/notifications/check-reminders", "POST", token)

      // 2. Fetch unread notifications for current authenticated user
      val body = httpCall("$apiBase/notifications?unread_only=true&limit=8", "GET", token)
      if (!body.isNullOrBlank()) {
        val json = JSONObject(body)
        val items = json.optJSONArray("items")
        if (items != null) {
          for (i in 0 until items.length()) {
            val item = items.getJSONObject(i)
            val id = item.optString("id")
            val title = item.optString("title", "Arthly Alert")
            val message = item.optString("message", "")
            val nType = item.optString("notification_type", "")
            val actionUrl = item.optString("action_url", "/notifications")

            val channel = when (nType) {
              "BUDGET_WARNING", "BUDGET_EXCEEDED", "UNUSUAL_SPENDING", "SMART_CAPTURE" ->
                ArthlyNotificationModule.CHANNEL_ALERTS
              "MONTHLY_SUMMARY", "DAILY_SUMMARY" ->
                ArthlyNotificationModule.CHANNEL_SUMMARIES
              else -> ArthlyNotificationModule.CHANNEL_REMINDERS
            }

            if (id.isNotBlank() && !ArthlyNotificationModule.hasBeenShown(appContext, id)) {
              ArthlyNotificationModule.displayNotification(
                appContext,
                title,
                message,
                channel,
                actionUrl,
                id
              )
              postedAny = true
            }
          }
        }
      }
    } catch (_: Exception) {
      // Fall back gracefully if backend is unreachable while offline
    }

    // Gentle local daily logging prompt if evening hour passed & no server alert fired today
    if (!postedAny) {
      val todayKey = "daily_log_prompt_" + SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
      val hourNow = java.util.Calendar.getInstance().get(java.util.Calendar.HOUR_OF_DAY)
      val prefHour = prefs.getInt(ArthlyNotificationModule.KEY_DAILY_HOUR, 20)
      if (hourNow >= prefHour && !ArthlyNotificationModule.hasBeenShown(appContext, todayKey)) {
        ArthlyNotificationModule.displayNotification(
          appContext,
          "Daily Arthly Check-In",
          "Remember to log today's expenses or tap to ask Arthly AI for your daily summary.",
          ArthlyNotificationModule.CHANNEL_REMINDERS,
          "/ai-assistant",
          todayKey
        )
      }
    }

    return Result.success()
  }

  private fun httpCall(urlStr: String, method: String, token: String): String? {
    val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
      requestMethod = method
      connectTimeout = 8000
      readTimeout = 8000
      setRequestProperty("Authorization", "Bearer $token")
      setRequestProperty("Accept", "application/json")
      if (method == "POST") {
        doOutput = true
        setRequestProperty("Content-Type", "application/json")
      }
    }
    return try {
      if (method == "POST") {
        conn.outputStream.use { it.write(ByteArray(0)) }
      }
      val code = conn.responseCode
      if (code in 200..299) {
        BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
      } else {
        null
      }
    } finally {
      conn.disconnect()
    }
  }
}
