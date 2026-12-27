package com.personal.myexpensetracker

import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.net.URLDecoder

class UpiIntentModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "UpiIntentModule"

  @ReactMethod
  fun getInstalledUpiApps(promise: Promise) {
    try {
      val pm = reactContext.packageManager
      val intent = Intent(Intent.ACTION_VIEW, Uri.parse("upi://pay"))
      val resolved = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        pm.queryIntentActivities(intent, PackageManager.ResolveInfoFlags.of(0))
      } else {
        @Suppress("DEPRECATION")
        pm.queryIntentActivities(intent, 0)
      }

      val arr = Arguments.createArray()
      val seen = HashSet<String>()
      for (info in resolved) {
        val pkg = info.activityInfo?.packageName ?: continue
        if (!seen.add(pkg)) continue
        val label = info.loadLabel(pm)?.toString() ?: pkg
        val map = Arguments.createMap()
        map.putString("packageName", pkg)
        map.putString("appName", label)
        map.putBoolean("isGooglePay", pkg == GPAY_PACKAGE)
        arr.pushMap(map)
      }
      promise.resolve(arr)
    } catch (e: Exception) {
      promise.resolve(Arguments.createArray())
    }
  }

  @ReactMethod
  fun launchUpiPayment(upiUriString: String, packageName: String?, promise: Promise) {
    val activity = currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "Active Android screen not found. Please retry.")
      return
    }
    if (pendingPromise != null) {
      pendingPromise?.reject("SUPERSEDED", "Previous payment session was replaced.")
      pendingPromise = null
    }

    try {
      val uri = Uri.parse(upiUriString)
      val intent = Intent(Intent.ACTION_VIEW, uri)
      if (!packageName.isNullOrBlank()) {
        intent.setPackage(packageName)
      }

      val pm = reactContext.packageManager
      if (intent.resolveActivity(pm) == null) {
        if (!packageName.isNullOrBlank()) {
          // Fallback without forcing package so user can choose any UPI app
          val chooser = Intent.createChooser(Intent(Intent.ACTION_VIEW, uri), "Pay with UPI App")
          pendingPromise = promise
          activity.startActivityForResult(chooser, REQUEST_CODE_UPI_PAY)
          return
        }
        promise.reject("NO_UPI_APP", "No UPI payment app is installed on this device.")
        return
      }

      pendingPromise = promise
      activity.startActivityForResult(intent, REQUEST_CODE_UPI_PAY)
    } catch (e: Exception) {
      pendingPromise = null
      promise.reject("UPI_LAUNCH_ERROR", e.message ?: "Could not open UPI payment app.")
    }
  }

  companion object {
    const val REQUEST_CODE_UPI_PAY = 42077
    const val GPAY_PACKAGE = "com.google.android.apps.nbu.paisa.user"

    @Volatile
    private var pendingPromise: Promise? = null

    fun handleActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
      if (requestCode != REQUEST_CODE_UPI_PAY) return
      val promise = pendingPromise ?: return
      pendingPromise = null

      val rawResponse = data?.getStringExtra("response")
        ?: data?.getStringExtra("Response")
        ?: data?.dataString
        ?: ""

      val result = Arguments.createMap()
      result.putInt("resultCode", resultCode)
      result.putString("rawResponse", rawResponse)

      val parsed = parseResponse(rawResponse)
      val statusExtra = parsed["status"]
        ?: data?.getStringExtra("Status")
        ?: data?.getStringExtra("status")
        ?: if (resultCode == Activity.RESULT_CANCELED && rawResponse.isBlank()) "CANCELLED" else "UNKNOWN"

      result.putString("status", statusExtra)
      result.putString("txnId", parsed["txnid"] ?: data?.getStringExtra("txnId") ?: "")
      result.putString("txnRef", parsed["txnref"] ?: data?.getStringExtra("txnRef") ?: "")
      result.putString("approvalRefNo", parsed["approvalrefno"] ?: "")
      result.putString("responseCode", parsed["responsecode"] ?: data?.getStringExtra("responseCode") ?: "")
      promise.resolve(result)
    }

    private fun parseResponse(raw: String): Map<String, String> {
      val map = HashMap<String, String>()
      if (raw.isBlank()) return map
      val query = if (raw.contains("?")) raw.substringAfter("?") else raw
      for (part in query.split("&")) {
        val idx = part.indexOf("=")
        if (idx <= 0) continue
        val key = part.substring(0, idx).trim().lowercase()
        val value = try {
          URLDecoder.decode(part.substring(idx + 1).trim(), "UTF-8")
        } catch (_: Exception) {
          part.substring(idx + 1).trim()
        }
        if (key.isNotEmpty() && value.isNotEmpty()) {
          map[key] = value
        }
      }
      return map
    }
  }
}
