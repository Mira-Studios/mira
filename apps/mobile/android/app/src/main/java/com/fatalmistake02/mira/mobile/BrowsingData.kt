package com.fatalmistake02.mira.mobile

import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.WebStorage
import android.webkit.WebView
import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

class BrowsingDataModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName(): String = NAME

  @ReactMethod
  fun clear(siteData: Boolean, cache: Boolean, promise: Promise) {
    UiThreadUtil.runOnUiThread {
      try {
        // The cache is shared by the whole app, but only a WebView can clear it.
        if (cache) WebView(context).run { clearCache(true); destroy() }
        if (siteData) {
          WebStorage.getInstance().deleteAllData()
          GeolocationPermissions.getInstance().clearAll()
          CookieManager.getInstance().removeAllCookies {
            CookieManager.getInstance().flush()
            promise.resolve(null)
          }
        } else {
          promise.resolve(null)
        }
      } catch (error: Exception) { // WebView is missing or being updated.
        promise.reject("clear_failed", error)
      }
    }
  }

  companion object {
    const val NAME = "MiraBrowsingData"
  }
}

class BrowsingDataPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
    if (name == BrowsingDataModule.NAME) BrowsingDataModule(reactContext) else null

  override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
    mapOf(BrowsingDataModule.NAME to ReactModuleInfo(
      BrowsingDataModule.NAME, BrowsingDataModule::class.java.name, false, false, false, false))
  }
}
