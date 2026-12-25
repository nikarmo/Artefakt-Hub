package app.artefakthub.android;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * Streams downloads and ZIP entries straight to disk, so file size is not limited by app memory.
 * Plain Java on purpose: npm run test:native runs it without an Android device.
 */
final class ArtifactIo {

    static final int MAX_ZIP_ENTRIES = 1000;
    static final long MAX_EXTRACTED_BYTES = 2L * 1024 * 1024 * 1024;
    private static final int BUFFER_SIZE = 64 * 1024;
    private static final int MAX_REDIRECTS = 5;

    interface Progress {
        void onProgress(long received, long total);
    }

    /** Decides which addresses may be contacted and which may see the GitHub token. */
    interface UrlPolicy {
        boolean isAllowed(URL url);

        boolean mayReceiveToken(URL url);
    }

    static final UrlPolicy GITHUB_POLICY = new UrlPolicy() {
        @Override
        public boolean isAllowed(URL url) {
            return "https".equals(url.getProtocol());
        }

        @Override
        public boolean mayReceiveToken(URL url) {
            return isAllowed(url)
                && "api.github.com".equalsIgnoreCase(url.getHost())
                && (url.getPort() == -1 || url.getPort() == 443);
        }
    };

    static final class HttpStatusException extends IOException {
        final int status;

        HttpStatusException(int status) {
            super("HTTP " + status);
            this.status = status;
        }
    }

    static final class ChecksumException extends IOException {
        ChecksumException() {
            super("checksum mismatch");
        }
    }

    static final class CancelledException extends IOException {
        CancelledException() {
            super("cancelled");
        }
    }

    static final class Entry {
        final String path;
        final long size;
        final long compressedSize;

        Entry(String path, long size, long compressedSize) {
            this.path = path;
            this.size = size;
            this.compressedSize = compressedSize;
        }
    }

    private ArtifactIo() {}

    /** Resolves a path inside root and rejects anything that escapes it. */
    static File resolveInside(File root, String relativePath) throws IOException {
        if (relativePath == null || relativePath.trim().isEmpty()) {
            throw new IOException("empty path");
        }
        File base = root.getCanonicalFile();
        File file = new File(base, relativePath).getCanonicalFile();
        if (!file.getPath().startsWith(base.getPath() + File.separator)) {
            throw new IOException("path outside of the allowed directory");
        }
        return file;
    }

    static void download(
        String address,
        String token,
        String accept,
        File target,
        UrlPolicy policy,
        AtomicBoolean cancelled,
        Progress progress
    ) throws IOException {
        File parent = target.getParentFile();
        if (parent != null && !parent.isDirectory() && !parent.mkdirs()) {
            throw new IOException("cannot create " + parent);
        }
        File partial = new File(target.getPath() + ".part");
        HttpURLConnection connection = open(new URL(address), token, accept, policy);
        try {
            long total = connection.getContentLengthLong();
            long received;
            try (
                InputStream in = new BufferedInputStream(connection.getInputStream(), BUFFER_SIZE);
                OutputStream out = new FileOutputStream(partial)
            ) {
                received = copy(in, out, Long.MAX_VALUE, total, cancelled, progress);
            }
            if (total >= 0 && received != total) {
                throw new IOException("incomplete download: " + received + " of " + total);
            }
            moveInto(partial, target);
        } finally {
            connection.disconnect();
            deleteQuietly(partial);
        }
    }

    /** Deletes the file and fails when its SHA-256 differs from the published one. */
    static void verifySha256(File file, String expectedHex) throws IOException {
        MessageDigest digest;
        try {
            digest = MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IOException(e);
        }
        try (InputStream in = new FileInputStream(file)) {
            byte[] buffer = new byte[BUFFER_SIZE];
            int read;
            while ((read = in.read(buffer)) != -1) {
                digest.update(buffer, 0, read);
            }
        }
        StringBuilder actual = new StringBuilder();
        for (byte value : digest.digest()) {
            actual.append(Character.forDigit((value >> 4) & 0xf, 16)).append(Character.forDigit(value & 0xf, 16));
        }
        if (!actual.toString().equalsIgnoreCase(expectedHex)) {
            deleteQuietly(file);
            throw new ChecksumException();
        }
    }

    private static HttpURLConnection open(URL url, String token, String accept, UrlPolicy policy)
        throws IOException {
        URL current = url;
        for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
            if (!policy.isAllowed(current)) {
                throw new IOException("address not allowed");
            }
            HttpURLConnection connection = (HttpURLConnection) current.openConnection();
            // Redirects are followed by hand: storage hosts must never receive the token.
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(20_000);
            connection.setReadTimeout(60_000);
            connection.setRequestProperty("User-Agent", "ArtefaktHub-Android");
            // Without this Android transparently gunzips and hides the real length.
            connection.setRequestProperty("Accept-Encoding", "identity");
            if (accept != null && hop == 0) {
                connection.setRequestProperty("Accept", accept);
            }
            if (token != null && !token.isEmpty() && policy.mayReceiveToken(current)) {
                connection.setRequestProperty("Authorization", "Bearer " + token);
            }
            int status = connection.getResponseCode();
            if (status >= 300 && status < 400 && status != 304) {
                String location = connection.getHeaderField("Location");
                connection.disconnect();
                if (location == null) {
                    throw new HttpStatusException(status);
                }
                current = new URL(current, location);
                continue;
            }
            if (status != 200) {
                connection.disconnect();
                throw new HttpStatusException(status);
            }
            return connection;
        }
        throw new IOException("too many redirects");
    }

    /** Reads the file list from the ZIP directory without unpacking anything. */
    static List<Entry> listZip(File zip) throws IOException {
        List<Entry> result = new ArrayList<>();
        try (ZipFile file = new ZipFile(zip)) {
            Enumeration<? extends ZipEntry> entries = file.entries();
            // One extra entry lets the caller see that the list was cut.
            while (entries.hasMoreElements() && result.size() <= MAX_ZIP_ENTRIES) {
                ZipEntry entry = entries.nextElement();
                if (!entry.isDirectory()) {
                    result.add(new Entry(entry.getName(), entry.getSize(), entry.getCompressedSize()));
                }
            }
        }
        return result;
    }

    static void extract(File zip, String entryPath, File target, long maxBytes) throws IOException {
        File parent = target.getParentFile();
        if (parent != null && !parent.isDirectory() && !parent.mkdirs()) {
            throw new IOException("cannot create " + parent);
        }
        File partial = new File(target.getPath() + ".part");
        try (ZipFile file = new ZipFile(zip)) {
            ZipEntry entry = file.getEntry(entryPath);
            if (entry == null || entry.isDirectory()) {
                throw new IOException("no such entry");
            }
            try (
                InputStream in = file.getInputStream(entry);
                OutputStream out = new FileOutputStream(partial)
            ) {
                copy(in, out, maxBytes, entry.getSize(), null, null);
            }
            moveInto(partial, target);
        } finally {
            deleteQuietly(partial);
        }
    }

    private static long copy(
        InputStream in,
        OutputStream out,
        long maxBytes,
        long total,
        AtomicBoolean cancelled,
        Progress progress
    ) throws IOException {
        byte[] buffer = new byte[BUFFER_SIZE];
        long done = 0;
        long lastReport = 0;
        int read;
        while ((read = in.read(buffer)) != -1) {
            if (cancelled != null && cancelled.get()) {
                throw new CancelledException();
            }
            done += read;
            if (done > maxBytes) {
                throw new IOException("file too large");
            }
            out.write(buffer, 0, read);
            long now = System.nanoTime();
            if (progress != null && (now - lastReport > 200_000_000L || done == total)) {
                lastReport = now;
                progress.onProgress(done, total);
            }
        }
        return done;
    }

    private static void moveInto(File partial, File target) throws IOException {
        deleteQuietly(target);
        if (!partial.renameTo(target)) {
            throw new IOException("cannot rename to " + target);
        }
    }

    /** Removes files older than maxAgeMs, so finished downloads do not pile up in the cache. */
    static void prune(File directory, long maxAgeMs) {
        File[] files = directory.listFiles();
        if (files == null) {
            return;
        }
        long limit = System.currentTimeMillis() - maxAgeMs;
        for (File file : files) {
            if (file.isDirectory()) {
                prune(file, maxAgeMs);
                deleteQuietly(file); // only succeeds when empty
            } else if (file.lastModified() < limit) {
                deleteQuietly(file);
            }
        }
    }

    private static void deleteQuietly(File file) {
        if (file.exists() && !file.delete()) {
            // Left for the next prune.
            return;
        }
    }
}
