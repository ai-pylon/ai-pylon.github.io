package org.pylon.bridge;

import android.content.Context;
import android.os.SystemClock;
import android.util.Base64;
import com.chaquo.python.Python;
import java.io.*;
import java.security.*;
import java.security.spec.X509EncodedKeySpec;
import org.json.*;

final class PackageReview {
    private static volatile PackageReview pending;
    final JSONObject info;
    private final String bundle;
    private final long expires = SystemClock.elapsedRealtime() + 600000;

    private PackageReview(JSONObject info, String bundle) {
        this.info = info;
        this.bundle = bundle;
    }

    long secondsLeft() { return Math.max(0, (expires - SystemClock.elapsedRealtime()) / 1000); }

    static PackageReview current() {
        PackageReview item = pending;
        return item != null && item.expires > SystemClock.elapsedRealtime() ? item : null;
    }

    private static JSONObject check(Context context, String data, boolean install) throws JSONException {
        String root = new File(context.getFilesDir(), "packages").getAbsolutePath();
        return new JSONObject(Python.getInstance().getModule("pylon_bundles")
            .callAttr("review", root, data, install).toString());
    }

    static synchronized JSONObject stage(Context context, JSONObject args) throws JSONException {
        String bundle = args.optString("bundle"), signature = args.optString("signature");
        if (bundle.length() > 65536 || signature.length() > 128)
            return error("Package too large");
        try (InputStream in = context.getAssets().open("package-public.der")) {
            byte[] key = new byte[in.available()];
            new DataInputStream(in).readFully(key);
            Signature verifier = Signature.getInstance("SHA256withECDSA");
            verifier.initVerify(KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(key)));
            verifier.update(Base64.decode(bundle, Base64.NO_WRAP));
            if (!verifier.verify(Base64.decode(signature, Base64.NO_WRAP)))
                return error("Package signature rejected");
        } catch (Exception e) { return error("Package signature rejected or key unavailable"); }
        try {
            JSONObject info = check(context, bundle, false);
            PackageReview old = current();
            if (old != null && !old.bundle.equals(bundle)) return error("Review the existing request first");
            if (old == null) pending = new PackageReview(info, bundle);
            return new JSONObject().put("ok", true).put("pending", info);
        } catch (RuntimeException e) { return error("Invalid bundle or version already installed"); }
    }

    private static JSONObject error(String text) throws JSONException {
        return new JSONObject().put("ok",false).put("error",text);
    }

    static synchronized void reject(PackageReview item) {
        if (pending == item) pending = null;
    }

    static synchronized boolean approve(Context context, PackageReview item) {
        if (current() != item || item == null) return false;
        pending = null;
        try {
            check(context, item.bundle, true);
            return true;
        } catch (Exception e) { return false; }
    }
}
