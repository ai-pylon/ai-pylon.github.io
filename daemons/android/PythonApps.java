package org.pylon.bridge;

import android.content.Context;
import com.chaquo.python.Python;
import com.chaquo.python.android.AndroidPlatform;
import org.json.*;

final class PythonApps {
    static synchronized void initialize(Context context) {
        if (!Python.isStarted()) Python.start(new AndroidPlatform(context.getApplicationContext()));
    }
    static synchronized JSONObject invoke(Context context, String app, String op,
                                          JSONObject args, JSONObject snapshot) throws JSONException {
        if (!Python.isStarted()) Python.start(new AndroidPlatform(context.getApplicationContext()));
        if ("android/packages".equals(app) && "stage".equals(op)) return PackageReview.stage(context, args);
        String text = Python.getInstance().getModule("pylon_runtime")
            .callAttr("invoke", app, op, args.toString(), snapshot.toString(),
                    new java.io.File(context.getFilesDir(), "packages").getAbsolutePath()).toString();
        JSONObject result = new JSONObject(text);
        PackageReview item = PackageReview.current();
        if (item != null && "android/packages".equals(app) && "list".equals(op))
            result.put("pending", item.info);
        return result;
    }
}
