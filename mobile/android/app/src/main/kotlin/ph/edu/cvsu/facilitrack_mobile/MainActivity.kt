package ph.edu.cvsu.facilitrack_mobile

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        // Opens a link outside the app through Android's "Open with" chooser,
        // so the user picks the browser every time (lib/core/open_external.dart)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "facilitrack/open")
            .setMethodCallHandler { call, result ->
                if (call.method != "chooser") {
                    result.notImplemented()
                    return@setMethodCallHandler
                }
                val url = call.argument<String>("url")
                val title = call.argument<String>("title") ?: "Open with"
                if (url == null) {
                    result.success(false)
                    return@setMethodCallHandler
                }
                try {
                    val view = Intent(Intent.ACTION_VIEW, Uri.parse(url))
                        .addCategory(Intent.CATEGORY_BROWSABLE)
                    startActivity(Intent.createChooser(view, title))
                    result.success(true)
                } catch (e: ActivityNotFoundException) {
                    result.success(false)
                }
            }
    }
}
