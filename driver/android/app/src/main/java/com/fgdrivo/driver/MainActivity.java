package com.fgdrivo.driver;

import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.drawable.Drawable;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final int COLOR_STATUS_PURPLE = Color.parseColor("#241052");
    private static final int COLOR_CANVAS_LAVENDER = Color.parseColor("#F6F3FC");
    private static final int COLOR_CANVAS_WHITE = Color.parseColor("#FFFFFF");

    private void applyDecorBandBackground() {
        Window window = getWindow();
        if (window == null) return;
        View decorView = window.getDecorView();
        if (decorView == null) return;

        // Paint ONLY the status-bar inset band (#241052) and keep the rest light (#F6F3FC)
        // Capacitor SystemBars already handles systemBars + IME padding on decorView once;
        // never attach a second IME padding listener to android.R.id.content.
        decorView.post(() -> {
            window.setStatusBarColor(COLOR_STATUS_PURPLE);
            window.setNavigationBarColor(COLOR_CANVAS_WHITE);
            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decorView);
            if (controller != null) {
                controller.setAppearanceLightStatusBars(false);
                controller.setAppearanceLightNavigationBars(true);
            }
            Drawable bandDrawable = new Drawable() {
                private final Paint paint = new Paint();

                @Override
                public void draw(Canvas canvas) {
                    Rect b = getBounds();
                    int top = Math.max(0, decorView.getPaddingTop());
                    if (top > 0) {
                        paint.setColor(COLOR_STATUS_PURPLE);
                        canvas.drawRect(b.left, b.top, b.right, b.top + top, paint);
                    }
                    paint.setColor(COLOR_CANVAS_LAVENDER);
                    canvas.drawRect(b.left, b.top + top, b.right, b.bottom, paint);
                }

                @Override
                public void setAlpha(int alpha) {}

                @Override
                public void setColorFilter(ColorFilter colorFilter) {}

                @Override
                @SuppressWarnings("deprecation")
                public int getOpacity() {
                    return PixelFormat.OPAQUE;
                }
            };
            decorView.setBackground(bandDrawable);
        });
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.setStatusBarColor(COLOR_STATUS_PURPLE);
        window.setNavigationBarColor(COLOR_CANVAS_WHITE);

        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(true);
        }

        View content = findViewById(android.R.id.content);
        if (content != null) {
            content.setBackgroundColor(COLOR_CANVAS_LAVENDER);
            content.setPadding(0, 0, 0, 0);
        }

        applyDecorBandBackground();
    }

    @Override
    public void onResume() {
        super.onResume();
        applyDecorBandBackground();
    }
}
