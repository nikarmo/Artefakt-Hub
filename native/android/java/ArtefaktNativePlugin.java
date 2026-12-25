package app.artefakthub.android;

import android.Manifest;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.IOException;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/** Native side of src/lib/nativeBridge.ts. All file paths are relative to the app cache. */
@CapacitorPlugin(
    name = "ArtefaktNative",
    permissions = @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
)
public class ArtefaktNativePlugin extends Plugin {

    private static final long CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000L;

    private final ExecutorService executor = Executors.newFixedThreadPool(3);
    private final Map<String, AtomicBoolean> downloads = new ConcurrentHashMap<>();
    private String sharedText;

    @Override
    public void load() {
        rememberSharedText(getActivity().getIntent());
        executor.execute(() -> {
            ArtifactIo.prune(new File(getContext().getCacheDir(), "downloads"), CACHE_MAX_AGE_MS);
            // Folder used by versions before 1.5.
            ArtifactIo.prune(new File(getContext().getCacheDir(), "apk-install"), 0);
        });
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (rememberSharedText(intent)) {
            notifyListeners("textShared", new JSObject());
        }
    }

    private synchronized boolean rememberSharedText(Intent intent) {
        // Reopening from the recent apps list repeats the old intent.
        if (
            intent == null ||
            !Intent.ACTION_SEND.equals(intent.getAction()) ||
            (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0
        ) {
            return false;
        }
        CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        intent.removeExtra(Intent.EXTRA_TEXT);
        if (text == null) {
            return false;
        }
        sharedText = text.toString();
        return true;
    }

    @PluginMethod
    public synchronized void takeSharedText(PluginCall call) {
        JSObject result = new JSObject();
        result.put("text", sharedText == null ? JSObject.NULL : sharedText);
        sharedText = null;
        call.resolve(result);
    }

    @Override
    protected void handleOnDestroy() {
        for (AtomicBoolean cancelled : downloads.values()) {
            cancelled.set(true);
        }
        executor.shutdown();
    }

    /** Paints the area behind the status and navigation bars. */
    @PluginMethod
    public void setBarsColor(PluginCall call) {
        final int color;
        try {
            color = Color.parseColor(call.getString("color", ""));
        } catch (IllegalArgumentException | StringIndexOutOfBoundsException e) {
            call.reject("Nieprawidłowy kolor.");
            return;
        }
        getActivity().runOnUiThread(() -> {
            getActivity().findViewById(android.R.id.content).setBackgroundColor(color);
            call.resolve();
        });
    }

    // --- Secrets ---

    @PluginMethod
    public void secureSet(PluginCall call) {
        try {
            new SecretStore(getContext()).put(call.getString("key"), call.getString("value"));
            call.resolve();
        } catch (Exception e) {
            call.reject("Nie udało się bezpiecznie zapisać danych logowania.", e);
        }
    }

    @PluginMethod
    public void secureGet(PluginCall call) {
        JSObject result = new JSObject();
        String value = new SecretStore(getContext()).get(call.getString("key"));
        result.put("value", value == null ? JSObject.NULL : value);
        call.resolve(result);
    }

    @PluginMethod
    public void secureRemove(PluginCall call) {
        new SecretStore(getContext()).remove(call.getString("key"));
        call.resolve();
    }

    // --- Files ---

    @PluginMethod
    public void download(PluginCall call) {
        String id = call.getString("id", "");
        AtomicBoolean cancelled = new AtomicBoolean(false);
        if (downloads.putIfAbsent(id, cancelled) != null) {
            call.reject("Ten plik jest już pobierany.", "BUSY");
            return;
        }
        executor.execute(() -> {
            try {
                File target = cacheFile(call.getString("path"));
                if (!target.isFile()) {
                    ArtifactIo.download(
                        call.getString("url"),
                        call.getString("token"),
                        call.getString("accept"),
                        target,
                        ArtifactIo.GITHUB_POLICY,
                        cancelled,
                        (received, total) -> {
                            JSObject event = new JSObject();
                            event.put("id", id);
                            event.put("received", received);
                            event.put("total", total);
                            notifyListeners("downloadProgress", event);
                        }
                    );
                }
                String sha256 = call.getString("sha256");
                if (sha256 != null) {
                    ArtifactIo.verifySha256(target, sha256);
                }
                JSObject result = new JSObject();
                result.put("verified", sha256 != null);
                result.put("size", target.length());
                call.resolve(result);
            } catch (ArtifactIo.CancelledException e) {
                call.reject("Anulowano pobieranie.", "CANCELLED");
            } catch (ArtifactIo.ChecksumException e) {
                call.reject("Błędna suma kontrolna.", "CHECKSUM");
            } catch (ArtifactIo.HttpStatusException e) {
                call.reject("HTTP " + e.status, "HTTP_" + e.status);
            } catch (Exception e) {
                call.reject("Pobieranie nie powiodło się: " + e.getMessage(), "IO");
            } finally {
                downloads.remove(id);
            }
        });
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        AtomicBoolean cancelled = downloads.get(call.getString("id", ""));
        if (cancelled != null) {
            cancelled.set(true);
        }
        call.resolve();
    }

    @PluginMethod
    public void listZip(PluginCall call) {
        executor.execute(() -> {
            try {
                List<ArtifactIo.Entry> entries = ArtifactIo.listZip(cacheFile(call.getString("path")));
                boolean truncated = entries.size() > ArtifactIo.MAX_ZIP_ENTRIES;
                JSArray list = new JSArray();
                for (int i = 0; i < Math.min(entries.size(), ArtifactIo.MAX_ZIP_ENTRIES); i++) {
                    ArtifactIo.Entry entry = entries.get(i);
                    JSObject item = new JSObject();
                    item.put("path", entry.path);
                    item.put("size", entry.size);
                    item.put("compressedSize", entry.compressedSize);
                    list.put(item);
                }
                JSObject result = new JSObject();
                result.put("entries", list);
                result.put("truncated", truncated);
                call.resolve(result);
            } catch (Exception e) {
                call.reject("Nie udało się odczytać archiwum ZIP.", e);
            }
        });
    }

    @PluginMethod
    public void extractZipEntry(PluginCall call) {
        executor.execute(() -> {
            try {
                ArtifactIo.extract(
                    cacheFile(call.getString("path")),
                    call.getString("entry"),
                    cacheFile(call.getString("target")),
                    ArtifactIo.MAX_EXTRACTED_BYTES
                );
                call.resolve();
            } catch (Exception e) {
                call.reject("Nie udało się rozpakować pliku z archiwum ZIP.", e);
            }
        });
    }

    @PluginMethod
    public void shareText(PluginCall call) {
        try {
            Intent send = new Intent(Intent.ACTION_SEND)
                .setType("text/plain")
                .putExtra(Intent.EXTRA_SUBJECT, call.getString("subject", ""))
                .putExtra(Intent.EXTRA_TEXT, call.getString("text", ""));
            Intent chooser = Intent.createChooser(send, null);
            // ArtefaktHub accepts text too, but sending it to itself makes no sense.
            chooser.putExtra(
                Intent.EXTRA_EXCLUDE_COMPONENTS,
                new ComponentName[] { getActivity().getComponentName() }
            );
            getActivity().startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject("Nie udało się otworzyć okna udostępniania.", e);
        }
    }

    @PluginMethod
    public void shareFile(PluginCall call) {
        try {
            Uri uri = shareableUri(existingCacheFile(call.getString("path")));
            Intent send = new Intent(Intent.ACTION_SEND)
                .setType(call.getString("mime", "application/octet-stream"))
                .putExtra(Intent.EXTRA_STREAM, uri)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(ClipData.newRawUri("", uri));
            getActivity().startActivity(Intent.createChooser(send, null));
            call.resolve();
        } catch (Exception e) {
            call.reject("Nie udało się otworzyć okna udostępniania.", e);
        }
    }

    // --- Apps ---

    @PluginMethod
    public void installApk(PluginCall call) {
        try {
            File apk = existingCacheFile(call.getString("path"));
            if (!apk.getName().toLowerCase().endsWith(".apk")) {
                call.reject("Dozwolone są wyłącznie pliki .apk.");
                return;
            }
            JSObject result = new JSObject();
            if (!getContext().getPackageManager().canRequestPackageInstalls()) {
                getActivity().startActivity(
                    new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName())
                    )
                );
                result.put("needsPermission", true);
                call.resolve(result);
                return;
            }
            getActivity().startActivity(
                new Intent(Intent.ACTION_VIEW)
                    .setDataAndType(shareableUri(apk), "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            );
            result.put("needsPermission", false);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Nie udało się uruchomić systemowego instalatora APK.", e);
        }
    }

    @PluginMethod
    public void getApkInfo(PluginCall call) {
        try {
            File apk = existingCacheFile(call.getString("path"));
            PackageInfo info = getContext()
                .getPackageManager()
                .getPackageArchiveInfo(apk.getPath(), 0);
            if (info == null) {
                call.reject("Plik nie jest poprawnym APK.");
                return;
            }
            call.resolve(describe(info));
        } catch (Exception e) {
            call.reject("Nie udało się odczytać pliku APK.", e);
        }
    }

    @PluginMethod
    public void getInstalledApp(PluginCall call) {
        JSObject result;
        try {
            result = describe(
                getContext().getPackageManager().getPackageInfo(call.getString("packageName", ""), 0)
            );
            result.put("installed", true);
        } catch (PackageManager.NameNotFoundException e) {
            result = new JSObject();
            result.put("installed", false);
        }
        call.resolve(result);
    }

    @PluginMethod
    public void getDeviceAbis(PluginCall call) {
        JSArray abis = new JSArray();
        for (String abi : Build.SUPPORTED_ABIS) {
            abis.put(abi);
        }
        JSObject result = new JSObject();
        result.put("abis", abis);
        call.resolve(result);
    }

    @PluginMethod
    public void listApps(PluginCall call) {
        executor.execute(() -> {
            PackageManager packages = getContext().getPackageManager();
            Intent launcher = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
            Set<String> seen = new HashSet<>();
            JSArray apps = new JSArray();
            for (ResolveInfo info : packages.queryIntentActivities(launcher, 0)) {
                String packageName = info.activityInfo.packageName;
                if (!seen.add(packageName)) {
                    continue;
                }
                try {
                    JSObject app = describe(packages.getPackageInfo(packageName, 0));
                    app.put("label", info.activityInfo.applicationInfo.loadLabel(packages).toString());
                    apps.put(app);
                } catch (PackageManager.NameNotFoundException e) {
                    // Uninstalled in the meantime.
                }
            }
            JSObject result = new JSObject();
            result.put("apps", apps);
            call.resolve(result);
        });
    }

    private static JSObject describe(PackageInfo info) {
        JSObject result = new JSObject();
        result.put("packageName", info.packageName);
        result.put("versionName", info.versionName == null ? "" : info.versionName);
        result.put("lastUpdateTime", info.lastUpdateTime);
        result.put("versionCode", PackageInfoCompat.getLongVersionCode(info));
        return result;
    }

    // --- Notifications ---

    @PluginMethod
    public void configureNotifications(PluginCall call) {
        if (Boolean.TRUE.equals(call.getBoolean("enabled", false)) && !mayNotify()) {
            if (Boolean.TRUE.equals(call.getBoolean("askPermission", false))) {
                requestPermissionForAlias("notifications", call, "onNotificationPermission");
            } else {
                resolveNotifications(call, false);
            }
            return;
        }
        applyNotifications(call);
    }

    @PermissionCallback
    private void onNotificationPermission(PluginCall call) {
        if (mayNotify()) {
            applyNotifications(call);
        } else {
            resolveNotifications(call, false);
        }
    }

    private void applyNotifications(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        NewBuildJobService.configure(
            getContext(),
            enabled,
            call.getArray("repos", new JSArray()),
            call.getObject("seen", new JSObject()),
            call.getObject("tracks", new JSObject())
        );
        resolveNotifications(call, NewBuildJobService.isEnabled(getContext()));
    }

    private void resolveNotifications(PluginCall call, boolean enabled) {
        JSObject result = new JSObject();
        result.put("enabled", enabled);
        call.resolve(result);
    }

    private boolean mayNotify() {
        return (
            Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            getPermissionState("notifications") == PermissionState.GRANTED
        );
    }

    // --- Helpers ---

    private File cacheFile(String relativePath) throws IOException {
        return ArtifactIo.resolveInside(getContext().getCacheDir(), relativePath);
    }

    private File existingCacheFile(String relativePath) throws IOException {
        File file = cacheFile(relativePath);
        if (!file.isFile()) {
            throw new IOException("file not found");
        }
        return file;
    }

    private Uri shareableUri(File file) {
        return FileProvider.getUriForFile(
            getContext(),
            getContext().getPackageName() + ".fileprovider",
            file
        );
    }
}
