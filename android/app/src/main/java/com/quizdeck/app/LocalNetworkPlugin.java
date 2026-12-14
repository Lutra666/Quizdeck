package com.quizdeck.app;

import android.Manifest;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Android 17（API 37）起，targetSdk 37 的应用访问局域网（如电脑主机 10.x.x.x:47800）需要
 * ACCESS_LOCAL_NETWORK（附近设备权限组）运行时权限，否则系统会静默丢弃局域网数据包。
 * 更低版本系统无需该权限，直接视为已授权。
 */
@CapacitorPlugin(
        name = "LocalNetwork",
        permissions = {
                @Permission(alias = "localNetwork", strings = { Manifest.permission.ACCESS_LOCAL_NETWORK })
        }
)
public class LocalNetworkPlugin extends Plugin {

    private static final int LOCAL_NETWORK_API = 37;

    private boolean isRequired() {
        return Build.VERSION.SDK_INT >= LOCAL_NETWORK_API;
    }

    @PluginMethod
    public void check(PluginCall call) {
        boolean required = isRequired();
        boolean granted = !required || getPermissionState("localNetwork") == PermissionState.GRANTED;
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        ret.put("required", required);
        call.resolve(ret);
    }

    @PluginMethod
    public void request(PluginCall call) {
        boolean required = isRequired();
        if (!required || getPermissionState("localNetwork") == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            ret.put("required", required);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("localNetwork", call, "localNetworkPermCallback");
    }

    @PermissionCallback
    private void localNetworkPermCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", getPermissionState("localNetwork") == PermissionState.GRANTED);
        ret.put("required", isRequired());
        call.resolve(ret);
    }
}
