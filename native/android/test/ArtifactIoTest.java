package app.artefakthub.android;

import com.sun.net.httpserver.HttpServer;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URL;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Random;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/** Run with: npm run test:native */
public final class ArtifactIoTest {

    private interface Action {
        void run() throws IOException;
    }

    public static void main(String[] args) throws Exception {
        File dir = Files.createTempDirectory("artifact-io").toFile();
        byte[] payload = new byte[3 * 1024 * 1024];
        new Random(1).nextBytes(payload);
        File zip = new File(dir, "source.zip");
        try (ZipOutputStream out = new ZipOutputStream(new FileOutputStream(zip))) {
            out.putNextEntry(new ZipEntry("out/"));
            out.putNextEntry(new ZipEntry("out/app.apk"));
            out.write(payload);
            out.putNextEntry(new ZipEntry("notes.txt"));
            out.write("ok".getBytes());
        }
        byte[] zipBytes = Files.readAllBytes(zip.toPath());

        AtomicReference<String> apiAuth = new AtomicReference<>();
        AtomicReference<String> storageAuth = new AtomicReference<>("unset");
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        String base = "http://127.0.0.1:" + server.getAddress().getPort();
        server.createContext("/api", ex -> {
            apiAuth.set(ex.getRequestHeaders().getFirst("Authorization"));
            ex.getResponseHeaders().add("Location", "/storage");
            ex.sendResponseHeaders(302, -1);
            ex.close();
        });
        server.createContext("/storage", ex -> {
            storageAuth.set(ex.getRequestHeaders().getFirst("Authorization"));
            ex.sendResponseHeaders(200, zipBytes.length);
            ex.getResponseBody().write(zipBytes);
            ex.close();
        });
        server.createContext("/gone", ex -> {
            ex.sendResponseHeaders(410, -1);
            ex.close();
        });
        server.createContext("/blocked", ex -> {
            ex.getResponseHeaders().add("Location", base + "/forbidden");
            ex.sendResponseHeaders(302, -1);
            ex.close();
        });
        server.start();

        ArtifactIo.UrlPolicy policy = new ArtifactIo.UrlPolicy() {
            @Override
            public boolean isAllowed(URL url) {
                return !url.getPath().equals("/forbidden");
            }

            @Override
            public boolean mayReceiveToken(URL url) {
                return url.getPath().equals("/api");
            }
        };

        try {
            File target = new File(dir, "nested/a.zip");
            AtomicLong last = new AtomicLong();
            ArtifactIo.download(base + "/api", "secret", null, target, policy, new AtomicBoolean(), (r, t) -> last.set(r));
            check(Arrays.equals(zipBytes, Files.readAllBytes(target.toPath())), "downloaded bytes match");
            check("Bearer secret".equals(apiAuth.get()), "API receives the token");
            check(storageAuth.get() == null, "storage does not receive the token");
            check(last.get() == zipBytes.length, "progress reaches the total");

            byte[] hash = java.security.MessageDigest.getInstance("SHA-256").digest(zipBytes);
            ArtifactIo.verifySha256(target, String.format("%064X", new java.math.BigInteger(1, hash)));
            check(target.isFile(), "a matching file stays");
            File damaged = new File(dir, "damaged");
            Files.write(damaged.toPath(), new byte[] { 1, 2, 3 });
            fails(() -> ArtifactIo.verifySha256(damaged, "00"), "checksum");
            check(!damaged.exists(), "a file with a wrong checksum is deleted");

            fails(() -> ArtifactIo.download(base + "/gone", null, null, new File(dir, "g"), policy, null, null), "HTTP 410");
            fails(() -> ArtifactIo.download(base + "/blocked", null, null, new File(dir, "b"), policy, null, null), "not allowed");
            File cancelled = new File(dir, "c");
            fails(() -> ArtifactIo.download(base + "/storage", null, null, cancelled, policy, new AtomicBoolean(true), null), "cancelled");
            check(!cancelled.exists() && !new File(dir, "c.part").exists(), "cancel leaves no files");

            check(ArtifactIo.listZip(target).size() == 2, "directories are skipped");
            File apk = new File(dir, "x/app.apk");
            ArtifactIo.extract(target, "out/app.apk", apk, ArtifactIo.MAX_EXTRACTED_BYTES);
            check(Arrays.equals(payload, Files.readAllBytes(apk.toPath())), "extracted bytes match");
            fails(() -> ArtifactIo.extract(target, "out/app.apk", new File(dir, "big"), 1000), "too large");
            fails(() -> ArtifactIo.extract(target, "missing", new File(dir, "m"), 1000), "no such entry");

            fails(() -> ArtifactIo.resolveInside(dir, "../evil"), "outside");
            fails(() -> ArtifactIo.resolveInside(dir, ""), "empty");

            check(ArtifactIo.GITHUB_POLICY.mayReceiveToken(new URL("https://api.github.com/x")), "GitHub API gets token");
            check(!ArtifactIo.GITHUB_POLICY.mayReceiveToken(new URL("https://api.github.com.evil.io/x")), "lookalike host");
            check(!ArtifactIo.GITHUB_POLICY.isAllowed(new URL("http://api.github.com/x")), "plain http refused");

            ArtifactIo.prune(dir, -1000);
            String[] left = dir.list();
            check(left != null && left.length == 0, "prune removes old files");
        } finally {
            server.stop(0);
        }
        System.out.println("ArtifactIoTest: OK");
    }

    private static void check(boolean condition, String label) {
        if (!condition) {
            throw new AssertionError(label);
        }
    }

    private static void fails(Action action, String expected) {
        try {
            action.run();
        } catch (IOException e) {
            check(String.valueOf(e.getMessage()).contains(expected), "expected '" + expected + "', got " + e);
            return;
        }
        throw new AssertionError("expected failure: " + expected);
    }
}
