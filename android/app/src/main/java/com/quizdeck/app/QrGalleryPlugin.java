package com.quizdeck.app;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.net.Uri;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.MultiFormatReader;
import com.google.zxing.RGBLuminanceSource;
import com.google.zxing.Result;
import com.google.zxing.common.HybridBinarizer;

import java.io.InputStream;
import java.util.EnumMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 从本地相册 / 文件选择一张图片并识别其中的二维码（ZXing，纯离线，无需存储权限）。
 */
@CapacitorPlugin(name = "QrGallery")
public class QrGalleryPlugin extends Plugin {

    private static final int MAX_DIMENSION = 1400;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void pickAndDecode(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
        intent.setType("image/*");
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        startActivityForResult(call, intent, "handlePickResult");
    }

    @ActivityCallback
    public void handlePickResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.reject("已取消选择图片");
            return;
        }
        final Uri uri = result.getData().getData();
        executor.execute(() -> {
            try {
                Bitmap bitmap = decodeScaledBitmap(uri);
                if (bitmap == null) {
                    call.reject("无法读取所选图片");
                    return;
                }
                String text = decodeQr(bitmap);
                if (text == null || text.trim().isEmpty()) {
                    call.reject("未在图片中识别到二维码，请选择更清晰的图片或改用相机扫码");
                    return;
                }
                JSObject ret = new JSObject();
                ret.put("text", text.trim());
                call.resolve(ret);
            } catch (Exception e) {
                String msg = e.getMessage();
                call.reject("识别图片失败" + (msg != null && !msg.isEmpty() ? "：" + msg : ""));
            }
        });
    }

    /** 读取图片并按需缩小到合适分辨率，避免大图导致内存占用过高 */
    private Bitmap decodeScaledBitmap(Uri uri) throws Exception {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        try (InputStream in = getContext().getContentResolver().openInputStream(uri)) {
            if (in == null) {
                return null;
            }
            BitmapFactory.decodeStream(in, null, bounds);
        }
        int w = bounds.outWidth;
        int h = bounds.outHeight;
        if (w <= 0 || h <= 0) {
            return null;
        }
        int sample = 1;
        while (Math.max(w, h) / (sample * 2) >= MAX_DIMENSION) {
            sample *= 2;
        }
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inSampleSize = sample;
        opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
        Bitmap raw;
        try (InputStream in = getContext().getContentResolver().openInputStream(uri)) {
            if (in == null) {
                return null;
            }
            raw = BitmapFactory.decodeStream(in, null, opts);
        }
        if (raw == null) {
            return null;
        }
        int max = Math.max(raw.getWidth(), raw.getHeight());
        if (max > MAX_DIMENSION) {
            float scale = (float) MAX_DIMENSION / max;
            int nw = Math.max(1, Math.round(raw.getWidth() * scale));
            int nh = Math.max(1, Math.round(raw.getHeight() * scale));
            return Bitmap.createScaledBitmap(raw, nw, nh, true);
        }
        return raw;
    }

    /** 尝试 0/90/180/270 度旋转解码（照片可能带旋转方向） */
    private String decodeQr(Bitmap bitmap) {
        Bitmap current = bitmap;
        for (int angle = 0; angle < 360; angle += 90) {
            String text = tryDecode(current);
            if (text != null) {
                return text;
            }
            Matrix matrix = new Matrix();
            matrix.postRotate(90);
            Bitmap next = Bitmap.createBitmap(current, 0, 0, current.getWidth(), current.getHeight(), matrix, true);
            if (next == current) {
                break;
            }
            current = next;
        }
        return null;
    }

    private String tryDecode(Bitmap bitmap) {
        int w = bitmap.getWidth();
        int h = bitmap.getHeight();
        int[] pixels = new int[w * h];
        bitmap.getPixels(pixels, 0, w, 0, 0, w, h);
        RGBLuminanceSource source = new RGBLuminanceSource(w, h, pixels);
        BinaryBitmap binary = new BinaryBitmap(new HybridBinarizer(source));
        Map<DecodeHintType, Object> hints = new EnumMap<>(DecodeHintType.class);
        hints.put(DecodeHintType.TRY_HARDER, Boolean.TRUE);
        hints.put(DecodeHintType.CHARACTER_SET, "UTF-8");
        try {
            Result result = new MultiFormatReader().decode(binary, hints);
            return result != null ? result.getText() : null;
        } catch (Exception e) {
            return null;
        }
    }
}
