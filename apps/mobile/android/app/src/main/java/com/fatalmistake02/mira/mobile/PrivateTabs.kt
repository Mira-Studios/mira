package com.fatalmistake02.mira.mobile

import android.content.Context
import android.webkit.WebSettings
import android.webkit.WebView
import androidx.webkit.Profile
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.facebook.react.uimanager.ReactStylesDiffMap
import com.facebook.react.uimanager.StateWrapper
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.ViewManager
import com.reactnativecommunity.webview.RNCWebViewManager
import com.reactnativecommunity.webview.RNCWebViewPackage
import com.reactnativecommunity.webview.RNCWebViewWrapper
import java.util.Collections
import java.util.WeakHashMap

/**
 * Keeps private tabs in their own WebView profile, so they share no cookies or storage with normal
 * tabs. react-native-webview's own incognito mode deletes the cookies of the whole app instead.
 *
 * Android stores profiles on disk. The private one is emptied when the last private tab closes, and
 * deleted at the next start in case the app was stopped before that. Call everything on the UI thread.
 */
object PrivateProfile {
  private const val NAME = "private"
  private const val PREFERENCES = "mira.private"
  private const val USED = "used"
  private var profile: Profile? = null
  private val attached = Collections.newSetFromMap(WeakHashMap<WebView, Boolean>())

  fun isSupported(): Boolean = WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)

  /** Must run before the WebView loads anything. Returns false when the WebView cannot be private. */
  fun attach(webView: WebView): Boolean {
    if (webView in attached) return true
    if (!isSupported()) return false
    try {
      open(webView.context)
      WebViewCompat.setProfile(webView, NAME)
    } catch (_: IllegalStateException) {
      return false // The WebView was already used.
    }
    attached.add(webView)
    webView.settings.cacheMode = WebSettings.LOAD_NO_CACHE
    @Suppress("DEPRECATION")
    webView.settings.saveFormData = false
    return true
  }

  fun clear() {
    val current = profile ?: return
    current.cookieManager.removeAllCookies(null)
    current.cookieManager.flush()
    current.webStorage.deleteAllData()
    current.geolocationPermissions.clearAll()
  }

  /** Deletes what an earlier run left behind. Costs nothing if private tabs were never used. */
  fun deleteLeftovers(context: Context) {
    val preferences = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
    if (profile != null || !preferences.getBoolean(USED, false) || !isSupported()) return
    try {
      ProfileStore.getInstance().deleteProfile(NAME)
      preferences.edit().putBoolean(USED, false).apply()
    } catch (_: IllegalStateException) {
      // Already in use. It is tried again at the next start.
    }
  }

  private fun open(context: Context) {
    if (profile != null) return
    deleteLeftovers(context)
    // Saved before anything is stored, so a crash cannot leave data that is never deleted.
    context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE).edit().putBoolean(USED, true).commit()
    profile = ProfileStore.getInstance().getOrCreateProfile(NAME)
  }
}

class MiraWebViewManager : RNCWebViewManager() {
  private var createPrivate = false

  override fun createViewInstance(
      tag: Int, context: ThemedReactContext, props: ReactStylesDiffMap?, state: StateWrapper?,
  ): RNCWebViewWrapper {
    createPrivate = props?.getBoolean("incognito", false) == true
    return super.createViewInstance(tag, context, props, state)
  }

  /** Switches the profile before any other property can use the WebView. */
  override fun createViewInstance(context: ThemedReactContext): RNCWebViewWrapper =
    super.createViewInstance(context).also { if (createPrivate) PrivateProfile.attach(it.webView) }

  override fun setIncognito(view: RNCWebViewWrapper, value: Boolean) {
    if (!value || !PrivateProfile.attach(view.webView)) super.setIncognito(view, value)
  }
}

class PrivateTabsModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName(): String = NAME

  /** Older versions of Android System WebView have no profiles. */
  @ReactMethod
  fun isSupported(promise: Promise) {
    UiThreadUtil.runOnUiThread { promise.resolve(PrivateProfile.isSupported()) }
  }

  @ReactMethod
  fun clear() {
    UiThreadUtil.runOnUiThread { PrivateProfile.clear() }
  }

  companion object {
    const val NAME = "MiraPrivateTabs"
  }
}

/** Takes the place of react-native-webview's own package. */
class MiraWebViewPackage : RNCWebViewPackage() {
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
    listOf(MiraWebViewManager())

  override fun getModule(name: String, context: ReactApplicationContext): NativeModule? =
    if (name == PrivateTabsModule.NAME) PrivateTabsModule(context) else super.getModule(name, context)

  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider {
    val webView = super.getReactModuleInfoProvider()
    return ReactModuleInfoProvider {
      webView.getReactModuleInfos() + (PrivateTabsModule.NAME to ReactModuleInfo(
        PrivateTabsModule.NAME, PrivateTabsModule::class.java.name, false, false, false, false))
    }
  }
}
