package com.fgdrivo.customer;

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.widget.FrameLayout;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        window.setStatusBarColor(Color.parseColor("#241052"));
        window.setNavigationBarColor(Color.parseColor("#FFFFFF"));

        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(true);
        }

        View content = findViewById(android.R.id.content);
        if (content != null) {
            // Keep app/keyboard padding background white so keyboard transitions never expose a dark purple blanket
            content.setBackgroundColor(Color.parseColor("#FFFFFF"));
        }

        if (Build.VERSION.SDK_INT < 35) {
            // Let Android's native adjustResize handle IME resizing cleanly once without double bottom padding
            WindowCompat.setDecorFitsSystemWindows(window, true);
            return;
        }

        WindowCompat.setDecorFitsSystemWindows(window, false);
        View decorView = window.getDecorView();
        View statusBarScrim = new View(this);
        statusBarScrim.setBackgroundColor(Color.parseColor("#241052"));
        if (decorView instanceof ViewGroup) {
            ((ViewGroup) decorView).addView(
                statusBarScrim,
                new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, Gravity.TOP)
            );
        }

        if (content != null) {
            ViewCompat.setOnApplyWindowInsetsListener(content, (v, windowInsets) -> {
                Insets sysBars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                    | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());

                ViewGroup.LayoutParams lp = statusBarScrim.getLayoutParams();
                if (lp != null && lp.height != sysBars.top) {
                    lp.height = sysBars.top;
                    statusBarScrim.setLayoutParams(lp);
                }

                int fullHeight = getWindowManager().getCurrentWindowMetrics().getBounds().height();
                int rootHeight = v.getRootView() != null ? v.getRootView().getHeight() : 0;
                boolean rootAlreadyResized = fullHeight > 0 && rootHeight > 0 && (fullHeight - rootHeight) >= (ime.bottom / 2);
                int imeBottom = (ime.bottom > 0 && !rootAlreadyResized) ? ime.bottom : 0;
                int bottom = Math.max(sysBars.bottom, imeBottom);

                v.setPadding(sysBars.left, sysBars.top, sysBars.right, bottom);
                return WindowInsetsCompat.CONSUMED;
            });
        }
    }
}
