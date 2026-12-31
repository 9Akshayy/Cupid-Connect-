# CupidConnect Release ProGuard / R8 Rules
# Keep Capacitor core bridge & plugins intact during release minification
-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
    @com.getcapacitor.PluginMethod public void *(com.getcapacitor.PluginCall);
}
-keep class com.cupidconnect.app.MainActivity { *; }
-keep class androidx.webkit.** { *; }
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod

# Strip verbose debug logs in production release APK
-assumenosideeffects class android.util.Log {
    public static int d(...);
    public static int v(...);
}
