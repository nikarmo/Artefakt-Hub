package app.artefakthub.android;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Checks the tracked repositories about once an hour and announces new builds and releases. */
public class NewBuildJobService extends JobService {

    static final String SESSION_KEY = "github-session";
    private static final String PREFS = "artefakthub-notifications";
    private static final String KEY_REPOS = "repos";
    private static final String KEY_SEEN = "seen";
    private static final String KEY_TRACKS = "tracks";
    private static final String CHANNEL_ID = "new-builds";
    private static final int JOB_ID = 4101;
    private static final long PERIOD_MS = 60 * 60 * 1000L;
    private static final int MAX_REPOS = 25;

    private volatile Thread worker;

    static boolean isEnabled(Context context) {
        return scheduler(context).getPendingJob(JOB_ID) != null;
    }

    /**
     * seen maps repo -> {artifact, release}: newest artifact and release asset ids already shown.
     * tracks maps repo -> "actions" or "releases" when only one of them is wanted.
     */
    static void configure(Context context, boolean enabled, JSONArray repos, JSONObject seen, JSONObject tracks) {
        JobScheduler scheduler = scheduler(context);
        if (!enabled) {
            scheduler.cancel(JOB_ID);
            prefs(context).edit().clear().commit();
            return;
        }
        synchronized (NewBuildJobService.class) {
            keepKnownIds(context, repos, seen);
            prefs(context)
                .edit()
                .putString(KEY_REPOS, repos.toString())
                .putString(KEY_SEEN, seen.toString())
                .putString(KEY_TRACKS, tracks.toString())
                .commit();
        }
        if (scheduler.getPendingJob(JOB_ID) == null) {
            scheduler.schedule(
                new JobInfo.Builder(JOB_ID, new ComponentName(context, NewBuildJobService.class))
                    .setPeriodic(PERIOD_MS)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPersisted(true)
                    .build()
            );
        }
    }

    /** A repository the app could not refresh this time keeps its previous baseline. */
    private static void keepKnownIds(Context context, JSONArray repos, JSONObject seen) {
        try {
            JSONObject known = new JSONObject(prefs(context).getString(KEY_SEEN, "{}"));
            for (int i = 0; i < repos.length(); i++) {
                String repo = repos.optString(i);
                if (!seen.has(repo) && known.has(repo)) {
                    seen.put(repo, known.get(repo));
                }
            }
        } catch (JSONException e) {
            // Without a baseline the next check only records the newest ids.
        }
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        worker = new Thread(() -> {
            try {
                checkAll();
            } finally {
                jobFinished(params, false);
            }
        });
        worker.start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        Thread current = worker;
        if (current != null) {
            current.interrupt();
        }
        return false;
    }

    private void checkAll() {
        try {
            JSONArray repos = new JSONArray(prefs(this).getString(KEY_REPOS, "[]"));
            JSONObject tracks = new JSONObject(prefs(this).getString(KEY_TRACKS, "{}"));
            String token = readToken();
            for (int i = 0; i < Math.min(repos.length(), MAX_REPOS); i++) {
                if (Thread.currentThread().isInterrupted()) {
                    return;
                }
                try {
                    String repo = repos.getString(i);
                    checkRepo(repo, tracks.optString(repo), token);
                } catch (IOException | JSONException e) {
                    // One unreachable repository must not stop the others.
                }
            }
        } catch (JSONException e) {
            // Rewritten by the app on its next refresh.
        }
    }

    private void checkRepo(String repo, String track, String token) throws IOException, JSONException {
        String base = "https://api.github.com/repos/" + repo;
        long newestArtifact = 0;
        String artifactName = null;
        JSONArray artifacts = "releases".equals(track)
            ? null
            : new JSONObject(get(base + "/actions/artifacts?per_page=30", token)).optJSONArray("artifacts");
        for (int i = 0; artifacts != null && i < artifacts.length(); i++) {
            JSONObject item = artifacts.getJSONObject(i);
            if (!item.optBoolean("expired") && item.getLong("id") > newestArtifact) {
                newestArtifact = item.getLong("id");
                artifactName = item.optString("name");
            }
        }

        long newestRelease = 0;
        String releaseName = null;
        JSONArray releases = "actions".equals(track)
            ? new JSONArray()
            : new JSONArray(get(base + "/releases?per_page=5", token));
        for (int i = 0; i < releases.length(); i++) {
            JSONObject item = releases.getJSONObject(i);
            JSONArray assets = item.optJSONArray("assets");
            for (int j = 0; !item.optBoolean("draft") && assets != null && j < assets.length(); j++) {
                long id = assets.getJSONObject(j).getLong("id");
                if (id > newestRelease) {
                    newestRelease = id;
                    releaseName = item.optString("tag_name");
                }
            }
        }

        boolean hasNewArtifact;
        boolean hasNewRelease;
        synchronized (NewBuildJobService.class) {
            // Read again: the app may have refreshed the list in the meantime.
            JSONObject seen = new JSONObject(prefs(this).getString(KEY_SEEN, "{}"));
            JSONObject known = seen.optJSONObject(repo);
            // An unknown repository only sets the baseline.
            hasNewArtifact = known != null && newestArtifact > known.optLong("artifact");
            hasNewRelease = known != null && newestRelease > known.optLong("release");
            JSONObject next = new JSONObject();
            next.put("artifact", Math.max(newestArtifact, known == null ? 0 : known.optLong("artifact")));
            next.put("release", Math.max(newestRelease, known == null ? 0 : known.optLong("release")));
            seen.put(repo, next);
            prefs(this).edit().putString(KEY_SEEN, seen.toString()).commit();
        }

        if (hasNewRelease) {
            notifyUser(repo, "Nowe wydanie: " + releaseName);
        } else if (hasNewArtifact) {
            notifyUser(repo, "Nowy build: " + artifactName);
        }
    }

    private String readToken() {
        String session = new SecretStore(this).get(SESSION_KEY);
        if (session == null) {
            return null;
        }
        try {
            JSONObject parsed = new JSONObject(session);
            long expiresAt = parsed.optLong("expiresAt", 0);
            // An expired token is renewed by the app; until then only public repositories work.
            return expiresAt > 0 && expiresAt < System.currentTimeMillis()
                ? null
                : parsed.optString("accessToken", null);
        } catch (JSONException e) {
            return null;
        }
    }

    private static String get(String address, String token) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(15_000);
            connection.setReadTimeout(20_000);
            connection.setRequestProperty("Accept", "application/vnd.github+json");
            connection.setRequestProperty("X-GitHub-Api-Version", "2022-11-28");
            connection.setRequestProperty("User-Agent", "ArtefaktHub-Android");
            if (token != null) {
                connection.setRequestProperty("Authorization", "Bearer " + token);
            }
            if (connection.getResponseCode() != 200) {
                throw new IOException("HTTP " + connection.getResponseCode());
            }
            try (InputStream in = connection.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buffer = new byte[16 * 1024];
                int read;
                while ((read = in.read(buffer)) != -1) {
                    out.write(buffer, 0, read);
                }
                return new String(out.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally {
            connection.disconnect();
        }
    }

    private void notifyUser(String repo, String text) {
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(
            new NotificationChannel(CHANNEL_ID, "Nowe buildy", NotificationManager.IMPORTANCE_DEFAULT)
        );
        Intent launch = new Intent(this, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Notification notification = new Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setContentTitle(repo)
            .setContentText(text)
            .setAutoCancel(true)
            .setContentIntent(
                PendingIntent.getActivity(
                    this,
                    0,
                    launch,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                )
            )
            .build();
        manager.notify(repo, 1, notification);
    }

    private static JobScheduler scheduler(Context context) {
        return context.getSystemService(JobScheduler.class);
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
