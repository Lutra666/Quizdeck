package com.quizdeck.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * App 内自更新：从电脑主机下载新版 APK（校验 SHA-256）并调起系统安装界面。
 * 下载在后台线程执行；安装到应用缓存目录，通过 FileProvider 授权给系统安装器。
 */
@CapacitorPlugin(name = "ApkUpdater")
public class ApkUpdaterPlugin extends Plugin {

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.US, "%02x", b));
        }
        return sb.toString();
    }

    @PluginMethod
    public void download(PluginCall call) {
        final String urlStr = call.getString("url");
        final String fileName = call.getString("fileName", "quizdeck-update.apk");
        final String expectedSha = call.getString("sha256");
        if (urlStr == null || urlStr.isEmpty()) {
            call.reject("缺少下载地址");
            return;
        }
        executor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                File dir = new File(getContext().getCacheDir(), "updates");
                if (!dir.exists() && !dir.mkdirs()) {
                    throw new IllegalStateException("无法创建缓存目录");
                }
                File[] old = dir.listFiles();
                if (old != null) {
                    for (File f : old) {
                        if (!f.getName().equals(fileName)) {
                            //noinspection ResultOfMethodCallIgnored
                            f.delete();
                        }
                    }
                }
                File out = new File(dir, fileName);
                File tmp = new File(dir, fileName + ".part");
                conn = (HttpURLConnection) new URL(urlStr).openConnection();
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(30000);
                conn.setInstanceFollowRedirects(true);
                int code = conn.getResponseCode();
                if (code != HttpURLConnection.HTTP_OK) {
                    throw new IllegalStateException("HTTP " + code);
                }
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                long total = 0;
                byte[] buf = new byte[65536];
                try (InputStream in = conn.getInputStream(); FileOutputStream fos = new FileOutputStream(tmp)) {
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        fos.write(buf, 0, n);
                        md.update(buf, 0, n);
                        total += n;
                    }
                }
                String actual = toHex(md.digest());
                if (expectedSha != null && !expectedSha.isEmpty() && !actual.equalsIgnoreCase(expectedSha)) {
                    //noinspection ResultOfMethodCallIgnored
                    tmp.delete();
                    throw new IllegalStateException("安装包校验失败（SHA-256 不一致）");
                }
                if (out.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    out.delete();
                }
                if (!tmp.renameTo(out)) {
                    throw new IllegalStateException("保存安装包失败");
                }
                JSObject ret = new JSObject();
                ret.put("path", out.getAbsolutePath());
                ret.put("size", total);
                ret.put("sha256", actual);
                call.resolve(ret);
            } catch (Exception e) {
                String msg = e.getMessage();
                call.reject("下载安装包失败" + (msg != null && !msg.isEmpty() ? "：" + msg : ""));
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        });
    }

    @PluginMethod
    public void install(PluginCall call) {
        final String path = call.getString("path");
        if (path == null || path.isEmpty()) {
            call.reject("缺少安装包路径");
            return;
        }
        File file = new File(path);
        if (!file.exists()) {
            call.reject("安装包不存在，请重新下载");
            return;
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getContext().getPackageManager().canRequestPackageInstalls()) {
                Intent settingsIntent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName())
                );
                settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(settingsIntent);
                JSObject ret = new JSObject();
                ret.put("started", false);
                ret.put("needPermission", true);
                call.resolve(ret);
                return;
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("started", true);
            ret.put("needPermission", false);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("无法启动安装：" + (e.getMessage() != null ? e.getMessage() : e.toString()));
        }
    }
}
