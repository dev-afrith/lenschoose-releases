package com.lenschoose.app;

import android.content.Context;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.StatFs;
import android.util.Base64;
import android.util.Log;
import androidx.annotation.NonNull;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.transformer.Composition;
import androidx.media3.transformer.ExportException;
import androidx.media3.transformer.ExportResult;
import androidx.media3.transformer.ProgressHolder;
import androidx.media3.transformer.Transformer;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Memory-efficient native Android video transcoder and uploader powered by AndroidX Media3.
 * Streams video chunks into private app cache (avoiding full-file Base64 in memory),
 * transcodes incompatible inputs to MP4 (H.264 + AAC-LC) preserving audio and orientation,
 * and streams the converted MP4 directly to the authenticated upload endpoint.
 */
@CapacitorPlugin(name = "VideoTranscoder")
public class VideoTranscoderPlugin extends Plugin {
    private static final String TAG = "VideoTranscoder";
    private static final long MAX_OUTPUT_BYTES = 50L * 1024L * 1024L; // 50 MiB

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Map<String, File> stagedInputs = new ConcurrentHashMap<>();
    private final Map<String, File> completedOutputs = new ConcurrentHashMap<>();

    private Transformer activeTransformer;
    private File activeInputFile;
    private File activeOutputFile;
    private Runnable progressPoller;
    private volatile boolean cancelled = false;

    private File getWorkDir() throws IOException {
        File workDir = new File(getContext().getCacheDir(), "lenschoose_transcode");
        if (!workDir.exists() && !workDir.mkdirs()) {
            throw new IOException("Unable to create temporary storage.");
        }
        return workDir;
    }

    @PluginMethod
    public void beginInput(PluginCall call) {
        final String fileExt = sanitizeExt(call.getString("fileExt", "mp4"));
        final long expectedBytes = Math.max(0L, call.getLong("expectedBytes", 0L));

        try {
            File workDir = getWorkDir();
            StatFs statFs = new StatFs(workDir.getAbsolutePath());
            long availableBytes = statFs.getAvailableBytes();
            long requiredBytes = Math.max(20L * 1024L * 1024L, expectedBytes * 3L);
            if (availableBytes < requiredBytes) {
                call.reject("Not enough storage space.");
                return;
            }

            String token = UUID.randomUUID().toString();
            File inputFile = new File(workDir, "in_" + token + "." + fileExt);
            stagedInputs.put(token, inputFile);

            JSObject ret = new JSObject();
            ret.put("inputToken", token);
            call.resolve(ret);
        } catch (Exception e) {
            Log.w(TAG, "beginInput failed", e);
            call.reject("Unable to prepare video for conversion.");
        }
    }

    @PluginMethod
    public void appendInputChunk(PluginCall call) {
        final String token = call.getString("inputToken");
        final String chunkBase64 = call.getString("chunkBase64");
        if (token == null || chunkBase64 == null) {
            call.reject("Invalid video chunk.");
            return;
        }
        final File inputFile = stagedInputs.get(token);
        if (inputFile == null) {
            call.reject("Video session expired.");
            return;
        }

        new Thread(() -> {
            try {
                byte[] bytes = Base64.decode(chunkBase64, Base64.DEFAULT);
                try (FileOutputStream fos = new FileOutputStream(inputFile, true)) {
                    fos.write(bytes);
                }
                call.resolve();
            } catch (Exception e) {
                Log.w(TAG, "appendInputChunk failed", e);
                call.reject("Failed while reading video file.");
            }
        }).start();
    }

    @PluginMethod
    public void startTranscode(final PluginCall call) {
        final String token = call.getString("inputToken");
        if (token == null) {
            call.reject("Missing video input token.");
            return;
        }
        final File inputFile = stagedInputs.remove(token);
        if (inputFile == null || !inputFile.exists() || inputFile.length() == 0) {
            safeDelete(inputFile);
            call.reject("Selected video file is empty or missing.");
            return;
        }

        try {
            File workDir = getWorkDir();
            final String outToken = UUID.randomUUID().toString();
            final File outputFile = new File(workDir, "out_" + outToken + ".mp4");
            mainHandler.post(() -> startTransformer(call, getContext(), inputFile, outputFile, outToken));
        } catch (Exception e) {
            safeDelete(inputFile);
            call.reject("Unable to start video conversion.");
        }
    }

    private void startTransformer(
        final PluginCall call,
        final Context context,
        final File inputFile,
        final File outputFile,
        final String outToken
    ) {
        cancelled = false;
        activeInputFile = inputFile;
        activeOutputFile = outputFile;

        final Transformer transformer = new Transformer.Builder(context)
            .setVideoMimeType(MimeTypes.VIDEO_H264)
            .setAudioMimeType(MimeTypes.AUDIO_AAC)
            .addListener(new Transformer.Listener() {
                @Override
                public void onCompleted(@NonNull Composition composition, @NonNull ExportResult exportResult) {
                    stopProgressPolling();
                    safeDelete(inputFile);
                    activeInputFile = null;
                    activeTransformer = null;

                    if (cancelled) {
                        safeDelete(outputFile);
                        activeOutputFile = null;
                        call.reject("Video conversion was cancelled.");
                        return;
                    }

                    new Thread(() -> {
                        long outLen = outputFile.length();
                        if (outLen <= 0) {
                            safeDelete(outputFile);
                            call.reject("Video conversion produced an empty file.");
                            return;
                        }
                        if (outLen > MAX_OUTPUT_BYTES) {
                            safeDelete(outputFile);
                            call.reject("Video exceeds the 50 MB limit.");
                            return;
                        }

                        int width = 0;
                        int height = 0;
                        double durationSeconds = 0;
                        MediaMetadataRetriever mmr = new MediaMetadataRetriever();
                        try {
                            mmr.setDataSource(outputFile.getAbsolutePath());
                            String wStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH);
                            String hStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT);
                            String dStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
                            if (wStr != null) width = Integer.parseInt(wStr);
                            if (hStr != null) height = Integer.parseInt(hStr);
                            if (dStr != null) durationSeconds = Math.round((Double.parseDouble(dStr) / 1000.0) * 10.0) / 10.0;
                        } catch (Exception ignored) {
                            // Non-fatal metadata extraction failure
                        } finally {
                            try {
                                mmr.release();
                            } catch (Exception ignored) {
                                // ignore
                            }
                        }

                        completedOutputs.put(outToken, outputFile);
                        activeOutputFile = null;

                        JSObject result = new JSObject();
                        result.put("outputToken", outToken);
                        result.put("mimeType", "video/mp4");
                        result.put("sizeBytes", outLen);
                        if (width > 0) result.put("width", width);
                        if (height > 0) result.put("height", height);
                        if (durationSeconds > 0) result.put("durationSeconds", durationSeconds);
                        call.resolve(result);
                    }).start();
                }

                @Override
                public void onError(
                    @NonNull Composition composition,
                    @NonNull ExportResult exportResult,
                    @NonNull ExportException exportException
                ) {
                    stopProgressPolling();
                    cleanupActiveFiles();
                    Log.w(TAG, "Media3 Transformer error: " + exportException.getErrorCodeName(), exportException);
                    call.reject("This video format is not supported on this device.");
                }
            })
            .build();

        activeTransformer = transformer;
        MediaItem mediaItem = MediaItem.fromUri(Uri.fromFile(inputFile));
        transformer.start(mediaItem, outputFile.getAbsolutePath());

        final ProgressHolder holder = new ProgressHolder();
        progressPoller = new Runnable() {
            @Override
            public void run() {
                if (activeTransformer == null || cancelled) return;
                int state = activeTransformer.getProgress(holder);
                if (state == Transformer.PROGRESS_STATE_AVAILABLE) {
                    JSObject ev = new JSObject();
                    ev.put("progress", holder.progress);
                    notifyListeners("transcodeProgress", ev);
                }
                if (state != Transformer.PROGRESS_STATE_NOT_STARTED) {
                    mainHandler.postDelayed(this, 250);
                }
            }
        };
        mainHandler.postDelayed(progressPoller, 200);
    }

    /**
     * Streams the converted MP4 file directly from private cache to the authenticated upload endpoint
     * using FixedLengthStreamingMode so zero full-file copies are held in memory.
     */
    @PluginMethod
    public void uploadOutput(final PluginCall call) {
        final String outToken = call.getString("outputToken");
        final String uploadUrl = call.getString("uploadUrl");
        final String idToken = call.getString("idToken");
        final String brandId = call.getString("brandId");
        final String mediaId = call.getString("mediaId");
        final String mediaType = call.getString("mediaType", "video");
        final String mimeType = call.getString("mimeType", "video/mp4");

        if (outToken == null || uploadUrl == null || idToken == null || brandId == null || mediaId == null) {
            call.reject("Missing upload parameters.");
            return;
        }
        final File outputFile = completedOutputs.get(outToken);
        if (outputFile == null || !outputFile.exists()) {
            call.reject("Converted video file is no longer available.");
            return;
        }

        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                long totalBytes = outputFile.length();
                URL url = new URL(uploadUrl);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setDoOutput(true);
                conn.setConnectTimeout(20000);
                conn.setReadTimeout(120000);
                conn.setFixedLengthStreamingMode(totalBytes);
                conn.setRequestProperty("Authorization", "Bearer " + idToken);
                conn.setRequestProperty("X-Brand-Id", brandId);
                conn.setRequestProperty("X-Media-Id", mediaId);
                conn.setRequestProperty("X-Media-Type", mediaType);
                conn.setRequestProperty("Content-Type", mimeType);

                try (InputStream in = new BufferedInputStream(new FileInputStream(outputFile));
                     OutputStream out = new BufferedOutputStream(conn.getOutputStream())) {
                    byte[] buf = new byte[16384];
                    long sent = 0;
                    int lastReportedPct = -1;
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        if (cancelled) {
                            throw new IOException("Upload cancelled.");
                        }
                        out.write(buf, 0, read);
                        sent += read;
                        if (totalBytes > 0) {
                            int pct = (int) Math.min(100, (sent * 100L) / totalBytes);
                            if (pct - lastReportedPct >= 4 || pct == 100) {
                                lastReportedPct = pct;
                                JSObject ev = new JSObject();
                                ev.put("progress", pct);
                                notifyListeners("uploadProgress", ev);
                            }
                        }
                    }
                    out.flush();
                }

                int status = conn.getResponseCode();
                InputStream respStream = status >= 200 && status < 300 ? conn.getInputStream() : conn.getErrorStream();
                String body = respStream != null ? readStreamString(respStream) : "";
                if (status < 200 || status >= 300) {
                    Log.w(TAG, "Native upload failed HTTP " + status + ": " + body);
                    call.reject("Upload failed. Please try again.");
                    return;
                }

                JSObject ret = new JSObject();
                ret.put("responseText", body);
                call.resolve(ret);
            } catch (Exception e) {
                Log.w(TAG, "uploadOutput error", e);
                call.reject("Upload failed. Please try again.");
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    @PluginMethod
    public void readOutputChunk(final PluginCall call) {
        final String outToken = call.getString("outputToken");
        final long offset = Math.max(0L, call.getLong("offset", 0L));
        final int length = Math.max(1, Math.min(1024 * 1024, call.getInt("length", 512 * 1024)));
        final File outputFile = outToken != null ? completedOutputs.get(outToken) : null;
        if (outputFile == null || !outputFile.exists()) {
            call.reject("Converted video is no longer available.");
            return;
        }
        new Thread(() -> {
            try (FileInputStream fis = new FileInputStream(outputFile)) {
                long skipped = fis.skip(offset);
                while (skipped < offset) {
                    long s = fis.skip(offset - skipped);
                    if (s <= 0) break;
                    skipped += s;
                }
                byte[] buf = new byte[length];
                int n = fis.read(buf);
                if (n <= 0) {
                    JSObject ret = new JSObject();
                    ret.put("chunkBase64", "");
                    ret.put("eof", true);
                    call.resolve(ret);
                    return;
                }
                String b64 = Base64.encodeToString(buf, 0, n, Base64.NO_WRAP);
                JSObject ret = new JSObject();
                ret.put("chunkBase64", b64);
                ret.put("eof", offset + n >= outputFile.length());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Failed reading converted video.");
            }
        }).start();
    }

    @PluginMethod
    public void releaseOutput(PluginCall call) {
        final String outToken = call.getString("outputToken");
        if (outToken != null) {
            safeDelete(completedOutputs.remove(outToken));
        }
        call.resolve();
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        mainHandler.post(() -> {
            cancelled = true;
            stopProgressPolling();
            if (activeTransformer != null) {
                try {
                    activeTransformer.cancel();
                } catch (Exception ignored) {
                    // ignore
                }
                activeTransformer = null;
            }
            cleanupActiveFiles();
            for (File f : stagedInputs.values()) safeDelete(f);
            stagedInputs.clear();
            for (File f : completedOutputs.values()) safeDelete(f);
            completedOutputs.clear();

            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            call.resolve(ret);
        });
    }

    private void stopProgressPolling() {
        if (progressPoller != null) {
            mainHandler.removeCallbacks(progressPoller);
            progressPoller = null;
        }
    }

    private void cleanupActiveFiles() {
        safeDelete(activeInputFile);
        safeDelete(activeOutputFile);
        activeInputFile = null;
        activeOutputFile = null;
        activeTransformer = null;
    }

    private static void safeDelete(File f) {
        if (f != null && f.exists()) {
            //noinspection ResultOfMethodCallIgnored
            f.delete();
        }
    }

    private static String readStreamString(InputStream is) throws IOException {
        try (ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = is.read(buf)) != -1) {
                bos.write(buf, 0, n);
            }
            return bos.toString("UTF-8");
        }
    }

    private static String sanitizeExt(String raw) {
        if (raw == null) return "mp4";
        String clean = raw.toLowerCase().replaceAll("[^a-z0-9]", "");
        if (clean.isEmpty() || clean.length() > 8) return "mp4";
        return clean;
    }
}
