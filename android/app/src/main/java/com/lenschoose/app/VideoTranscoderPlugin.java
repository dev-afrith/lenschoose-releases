package com.lenschoose.app;

import android.content.Context;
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
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.UUID;

/**
 * Lightweight native Android video transcoder powered by AndroidX Media3 Transformer.
 * Converts incompatible inputs (HEVC/VP9/AV1/MOV/MKV/WebM) to MP4 (H.264 + AAC-LC)
 * preserving audio, orientation, aspect ratio, and duration using hardware MediaCodec.
 * Always deletes temporary files after completion, cancellation, or error.
 */
@CapacitorPlugin(name = "VideoTranscoder")
public class VideoTranscoderPlugin extends Plugin {
    private static final String TAG = "VideoTranscoder";
    private static final long MAX_OUTPUT_BYTES = 50L * 1024L * 1024L; // 50 MiB

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private Transformer activeTransformer;
    private File activeInputFile;
    private File activeOutputFile;
    private Runnable progressPoller;
    private boolean cancelled = false;

    @PluginMethod
    public void transcodeToMp4H264(final PluginCall call) {
        final String base64Input = call.getString("base64Data");
        final String fileExt = sanitizeExt(call.getString("fileExt", "mp4"));

        if (base64Input == null || base64Input.isEmpty()) {
            call.reject("Missing video data for conversion.");
            return;
        }

        final Context context = getContext();
        final File workDir = new File(context.getCacheDir(), "lenschoose_transcode");
        if (!workDir.exists() && !workDir.mkdirs()) {
            call.reject("Unable to create temporary storage for video conversion.");
            return;
        }

        final String jobId = UUID.randomUUID().toString();
        final File inputFile = new File(workDir, "in_" + jobId + "." + fileExt);
        final File outputFile = new File(workDir, "out_" + jobId + ".mp4");

        // Decode input off the UI thread
        new Thread(() -> {
            try {
                byte[] decoded = Base64.decode(base64Input, Base64.DEFAULT);
                if (decoded.length == 0) {
                    call.reject("Selected video file is empty.");
                    return;
                }

                // Require at least 3x input size free in cache dir before transcoding
                StatFs statFs = new StatFs(workDir.getAbsolutePath());
                long availableBytes = statFs.getAvailableBytes();
                long requiredBytes = Math.max(20L * 1024L * 1024L, (long) decoded.length * 3L);
                if (availableBytes < requiredBytes) {
                    call.reject("Not enough storage space on this device to convert the video.");
                    return;
                }

                try (FileOutputStream fos = new FileOutputStream(inputFile)) {
                    fos.write(decoded);
                    fos.flush();
                }

                mainHandler.post(() -> startTransformer(call, context, inputFile, outputFile));
            } catch (Exception e) {
                safeDelete(inputFile);
                safeDelete(outputFile);
                Log.w(TAG, "Failed preparing input video for transcode", e);
                call.reject("Could not read this video for automatic conversion.");
            }
        }).start();
    }

    private void startTransformer(
        final PluginCall call,
        final Context context,
        final File inputFile,
        final File outputFile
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
                    if (cancelled) {
                        cleanupActiveFiles();
                        call.reject("Video conversion was cancelled.");
                        return;
                    }
                    new Thread(() -> {
                        try {
                            long outLen = outputFile.length();
                            if (outLen <= 0) {
                                call.reject("Video conversion produced an empty file.");
                                return;
                            }
                            if (outLen > MAX_OUTPUT_BYTES) {
                                call.reject("Converted video exceeds the 50 MB upload limit. Please use a shorter video.");
                                return;
                            }
                            byte[] outBytes = readFileBytes(outputFile);
                            String outB64 = Base64.encodeToString(outBytes, Base64.NO_WRAP);
                            JSObject result = new JSObject();
                            result.put("base64Data", outB64);
                            result.put("mimeType", "video/mp4");
                            result.put("sizeBytes", outLen);
                            call.resolve(result);
                        } catch (Exception e) {
                            Log.w(TAG, "Failed reading converted MP4", e);
                            call.reject("Unable to read the converted video.");
                        } finally {
                            cleanupActiveFiles();
                        }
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
                    call.reject(
                        "This video format could not be converted automatically on this device ("
                            + exportException.getErrorCodeName()
                            + "). Please choose a standard MP4 (H.264) video."
                    );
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

    private static byte[] readFileBytes(File file) throws IOException {
        try (FileInputStream fis = new FileInputStream(file);
             ByteArrayOutputStream bos = new ByteArrayOutputStream((int) file.length())) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = fis.read(buf)) != -1) {
                bos.write(buf, 0, n);
            }
            return bos.toByteArray();
        }
    }

    private static String sanitizeExt(String raw) {
        if (raw == null) return "mp4";
        String clean = raw.toLowerCase().replaceAll("[^a-z0-9]", "");
        if (clean.isEmpty() || clean.length() > 8) return "mp4";
        return clean;
    }
}
