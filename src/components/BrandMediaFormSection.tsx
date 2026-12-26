import {
  Check,
  ChevronDown,
  ChevronRight,
  Film,
  Image as ImageIcon,
  Info,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useConfirm } from '../context/ConfirmationContext';
import {
  BRAND_MEDIA_MAX_IMAGE_BYTES,
  BRAND_MEDIA_MAX_VIDEO_BYTES,
  computeFileSha256Hex,
  deriveMediaTitleFromFilename,
  formatMediaBytes,
  isRemoteStorageConfigured,
  validateMediaFile,
} from '../lib/brandMediaStorage';
import type { BrandMediaItem, BrandMediaType } from '../types/lenschoose';

export interface StagedMediaAddition {
  tempId: string;
  type: BrandMediaType;
  file: File;
  verifiedMime: string;
  needsTranscode?: boolean;
  contentHash?: string | null;
  title: string;
  previewUrl: string;
}

export interface StagedMediaReplacement {
  mediaId: string;
  file: File;
  verifiedMime: string;
  needsTranscode?: boolean;
  title: string;
  previewUrl: string;
}

export interface BrandMediaDraftState {
  additions: StagedMediaAddition[];
  replacements: Record<string, StagedMediaReplacement>;
  renames: Record<string, string>;
  removedIds: string[];
}

export function createEmptyMediaDraft(): BrandMediaDraftState {
  return {
    additions: [],
    replacements: {},
    renames: {},
    removedIds: [],
  };
}

export function revokeMediaDraftPreviews(draft: BrandMediaDraftState): void {
  for (const add of draft.additions) {
    try {
      URL.revokeObjectURL(add.previewUrl);
    } catch {
      // ignore
    }
  }
  for (const rep of Object.values(draft.replacements)) {
    try {
      URL.revokeObjectURL(rep.previewUrl);
    } catch {
      // ignore
    }
  }
}

interface BrandMediaFormSectionProps {
  existingItems: BrandMediaItem[];
  draft: BrandMediaDraftState;
  onChangeDraft: React.Dispatch<React.SetStateAction<BrandMediaDraftState>>;
  uploadProgress: number | null;
  uploadStatusText: string | null;
  disabled?: boolean;
}

export function BrandMediaFormSection({
  existingItems,
  draft,
  onChangeDraft,
  uploadProgress,
  uploadStatusText,
  disabled = false,
}: BrandMediaFormSectionProps) {
  const { confirm } = useConfirm();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [replacingMediaId, setReplacingMediaId] = useState<string | null>(null);
  const [editingTitleKey, setEditingTitleKey] = useState<string | null>(null);
  const [editingTitleValue, setEditingTitleValue] = useState('');
  const [imagesOpen, setImagesOpen] = useState(true);
  const [videosOpen, setVideosOpen] = useState(true);

  const imageAddInputRef = useRef<HTMLInputElement | null>(null);
  const videoAddInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const remoteConfigured = isRemoteStorageConfigured();

  useEffect(() => {
    if (!successMsg) return;
    const t = window.setTimeout(() => setSuccessMsg(null), 3000);
    return () => window.clearTimeout(t);
  }, [successMsg]);

  const activeExisting = existingItems.filter((item) => !draft.removedIds.includes(item.id));
  const existingImages = activeExisting.filter((i) => i.type === 'image');
  const existingVideos = activeExisting.filter((i) => i.type === 'video');
  const addedImages = draft.additions.filter((i) => i.type === 'image');
  const addedVideos = draft.additions.filter((i) => i.type === 'video');

  const handleAddFiles = async (type: BrandMediaType, files: FileList | null) => {
    if (!files || files.length === 0) return;
    setErrorMsg(null);
    const validAdditions: StagedMediaAddition[] = [];
    const errors: string[] = [];

    for (const file of Array.from(files)) {
      const check = await validateMediaFile(file, type);
      if (!check.valid) {
        errors.push(check.error);
        continue;
      }
      // Materialize file bytes immediately so Android content:// picker permissions
      // cannot expire between file selection and clicking Save.
      let materializedFile: File = file;
      try {
        const bytes = await file.arrayBuffer();
        materializedFile = new File([bytes], file.name, { type: check.verifiedMime });
      } catch {
        errors.push(`Unable to read "${file.name}" from device storage. Please pick the file again.`);
        continue;
      }
      const contentHash = await computeFileSha256Hex(materializedFile);
      if (
        contentHash &&
        (draft.additions.some((a) => a.contentHash === contentHash) ||
          validAdditions.some((a) => a.contentHash === contentHash))
      ) {
        errors.push(`"${file.name}" is already added and was skipped to avoid a duplicate.`);
        continue;
      }
      const tempId = `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const previewUrl = URL.createObjectURL(materializedFile);
      validAdditions.push({
        tempId,
        type,
        file: materializedFile,
        verifiedMime: check.verifiedMime,
        needsTranscode: check.needsTranscode,
        contentHash,
        title: deriveMediaTitleFromFilename(
          file.name,
          type === 'image' ? 'Brand Image' : 'Brand Video',
        ),
        previewUrl,
      });
    }

    if (errors.length > 0) {
      setErrorMsg(errors.join(' '));
    }
    if (validAdditions.length > 0) {
      onChangeDraft((prev) => ({
        ...prev,
        additions: [...prev.additions, ...validAdditions],
      }));
      setSuccessMsg(
        `Staged ${validAdditions.length} ${type}${validAdditions.length > 1 ? 's' : ''}. Click Save to apply.`,
      );
    }
  };

  const handleReplaceTrigger = (mediaId: string) => {
    setReplacingMediaId(mediaId);
    setErrorMsg(null);
    const target = existingItems.find((i) => i.id === mediaId);
    if (!replaceInputRef.current || !target) return;
    replaceInputRef.current.accept =
      target.type === 'image'
        ? 'image/webp,image/jpeg,image/png'
        : 'video/mp4,video/webm,video/quicktime';
    replaceInputRef.current.value = '';
    replaceInputRef.current.click();
  };

  const handleReplaceFile = async (files: FileList | null) => {
    const mediaId = replacingMediaId;
    setReplacingMediaId(null);
    if (!mediaId || !files || files.length === 0) return;

    const target = existingItems.find((i) => i.id === mediaId);
    if (!target) return;

    const file = files[0];
    const check = await validateMediaFile(file, target.type);
    if (!check.valid) {
      setErrorMsg(check.error);
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    onChangeDraft((prev) => {
      const oldRep = prev.replacements[mediaId];
      if (oldRep) {
        try {
          URL.revokeObjectURL(oldRep.previewUrl);
        } catch {
          // ignore
        }
      }
      return {
        ...prev,
        replacements: {
          ...prev.replacements,
          [mediaId]: {
            mediaId,
            file,
            verifiedMime: check.verifiedMime,
            needsTranscode: check.needsTranscode,
            title: deriveMediaTitleFromFilename(file.name, target.title),
            previewUrl,
          },
        },
      };
    });
    setSuccessMsg(`Replacement staged for "${target.title}". Click Save to apply.`);
  };

  const handleRemoveExisting = async (mediaId: string) => {
    const target = existingItems.find((i) => i.id === mediaId);
    const ok = await confirm({
      title: 'Remove Media',
      message: `Remove "${target?.title || 'this item'}" when you save changes?`,
      confirmLabel: 'Remove',
      variant: 'danger',
    });
    if (!ok) return;
    onChangeDraft((prev) => {
      const nextReplacements = { ...prev.replacements };
      if (nextReplacements[mediaId]) {
        try {
          URL.revokeObjectURL(nextReplacements[mediaId].previewUrl);
        } catch {
          // ignore
        }
        delete nextReplacements[mediaId];
      }
      return {
        ...prev,
        replacements: nextReplacements,
        removedIds: prev.removedIds.includes(mediaId)
          ? prev.removedIds
          : [...prev.removedIds, mediaId],
      };
    });
  };

  const handleRemoveAddition = (tempId: string) => {
    onChangeDraft((prev) => {
      const target = prev.additions.find((a) => a.tempId === tempId);
      if (target) {
        try {
          URL.revokeObjectURL(target.previewUrl);
        } catch {
          // ignore
        }
      }
      return {
        ...prev,
        additions: prev.additions.filter((a) => a.tempId !== tempId),
      };
    });
  };

  const startRename = (key: string, currentTitle: string) => {
    setEditingTitleKey(key);
    setEditingTitleValue(currentTitle);
  };

  const cancelRename = () => {
    setEditingTitleKey(null);
    setEditingTitleValue('');
  };

  const commitRenameExisting = (item: BrandMediaItem) => {
    const trimmed = editingTitleValue.trim().slice(0, 120);
    if (!trimmed) return;
    onChangeDraft((prev) => {
      const nextRenames = { ...prev.renames };
      const nextReplacements = { ...prev.replacements };
      if (nextReplacements[item.id]) {
        nextReplacements[item.id] = { ...nextReplacements[item.id], title: trimmed };
      } else if (trimmed === item.title) {
        delete nextRenames[item.id];
      } else {
        nextRenames[item.id] = trimmed;
      }
      return { ...prev, renames: nextRenames, replacements: nextReplacements };
    });
    cancelRename();
  };

  const commitRenameAddition = (tempId: string) => {
    const trimmed = editingTitleValue.trim().slice(0, 120);
    if (!trimmed) return;
    onChangeDraft((prev) => ({
      ...prev,
      additions: prev.additions.map((a) => (a.tempId === tempId ? { ...a, title: trimmed } : a)),
    }));
    cancelRename();
  };

  const renderMediaRow = (item: BrandMediaItem) => {
    const replacement = draft.replacements[item.id];
    const displayTitle = replacement ? replacement.title : draft.renames[item.id] ?? item.title;
    const isEditingThis = editingTitleKey === `ex_${item.id}`;
    const isVideo = item.type === 'video';
    return (
      <div
        key={item.id}
        className="flex items-center justify-between gap-2 p-2 rounded-lg border border-[var(--lc-border)] bg-[var(--lc-surface-alt)]"
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="w-8 h-8 rounded bg-[var(--lc-header)] flex items-center justify-center shrink-0">
            {isVideo ? (
              <Film className="w-4 h-4 text-[var(--lc-accent-text)]" />
            ) : (
              <ImageIcon className="w-4 h-4 text-[var(--lc-accent-text)]" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            {isEditingThis ? (
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  maxLength={120}
                  value={editingTitleValue}
                  onChange={(e) => setEditingTitleValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitRenameExisting(item);
                    } else if (e.key === 'Escape') {
                      cancelRename();
                    }
                  }}
                  aria-label="Edit media display name"
                  className="w-full min-w-0 h-7 px-2 rounded border border-[var(--lc-accent)] bg-[var(--lc-input)] text-xs text-[var(--lc-text)] focus:outline-none"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => commitRenameExisting(item)}
                  aria-label="Save media name"
                  className="p-1 text-emerald-600 hover:bg-emerald-500/10 rounded shrink-0"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={cancelRename}
                  aria-label="Cancel rename"
                  className="p-1 text-[var(--lc-text-subtle)] hover:bg-[var(--lc-hover)] rounded shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <>
                <div className="text-xs font-medium text-[var(--lc-text)] truncate">
                  {displayTitle}
                </div>
                <div className="text-[10px] text-[var(--lc-text-subtle)] truncate">
                  {replacement
                    ? `Replacement staged · ${formatMediaBytes(replacement.file.size)}${
                        replacement.needsTranscode ? ' · Auto-convert to MP4' : ''
                      }`
                    : draft.renames[item.id]
                      ? `Rename staged · ${formatMediaBytes(item.sizeBytes)}`
                      : `${formatMediaBytes(item.sizeBytes)}${
                          isVideo && typeof item.durationSeconds === 'number' && item.durationSeconds > 0
                            ? ` · ${Math.round(item.durationSeconds)}s`
                            : ''
                        }${item.storageProvider === 'local-test' ? ' · Local test' : ''}`}
                </div>
              </>
            )}
          </div>
        </div>

        {!isEditingThis && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={disabled}
              onClick={() => startRename(`ex_${item.id}`, displayTitle)}
              title="Rename media"
              aria-label={`Rename ${displayTitle}`}
              className="p-1.5 text-[var(--lc-text-subtle)] hover:text-[var(--lc-accent-text)] hover:bg-[var(--lc-hover)] rounded disabled:opacity-50"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => handleReplaceTrigger(item.id)}
              title="Replace media"
              className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold text-[var(--lc-text)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] rounded disabled:opacity-50"
            >
              <RefreshCw className="w-3 h-3" />
              <span className="hidden sm:inline">Replace</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => handleRemoveExisting(item.id)}
              title="Remove media"
              aria-label={`Remove ${displayTitle}`}
              className="p-1.5 text-[var(--lc-text-subtle)] hover:text-red-600 dark:hover:text-red-300 hover:bg-[var(--lc-danger-bg)] rounded disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderAdditionRow = (add: StagedMediaAddition) => {
    const isVideo = add.type === 'video';
    const isEditingThis = editingTitleKey === `add_${add.tempId}`;
    return (
      <div
        key={add.tempId}
        className="flex items-center justify-between gap-2 p-2 rounded-lg border border-dashed border-[var(--lc-accent)] bg-[var(--lc-soft-bg)]"
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {!isVideo ? (
            <img
              src={add.previewUrl}
              alt={add.title}
              className="w-8 h-8 rounded object-cover shrink-0 bg-[var(--lc-header)]"
            />
          ) : (
            <div className="w-8 h-8 rounded bg-[var(--lc-header)] flex items-center justify-center shrink-0">
              <Film className="w-4 h-4 text-[var(--lc-accent-text)]" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            {isEditingThis ? (
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  maxLength={120}
                  value={editingTitleValue}
                  onChange={(e) => setEditingTitleValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitRenameAddition(add.tempId);
                    } else if (e.key === 'Escape') {
                      cancelRename();
                    }
                  }}
                  aria-label="Edit pending media name"
                  className="w-full min-w-0 h-7 px-2 rounded border border-[var(--lc-accent)] bg-[var(--lc-input)] text-xs text-[var(--lc-text)] focus:outline-none"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => commitRenameAddition(add.tempId)}
                  aria-label="Save media name"
                  className="p-1 text-emerald-600 hover:bg-emerald-500/10 rounded shrink-0"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={cancelRename}
                  aria-label="Cancel rename"
                  className="p-1 text-[var(--lc-text-subtle)] hover:bg-[var(--lc-hover)] rounded shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <>
                <div className="text-xs font-medium text-[var(--lc-text)] truncate">
                  {add.title}
                </div>
                <div className="text-[10px] text-[var(--lc-accent-text)] truncate">
                  {add.needsTranscode ? 'Will auto-convert to MP4 · ' : 'Pending upload · '}
                  {formatMediaBytes(add.file.size)}
                </div>
              </>
            )}
          </div>
        </div>
        {!isEditingThis && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={disabled}
              onClick={() => startRename(`add_${add.tempId}`, add.title)}
              title="Rename pending media"
              aria-label={`Rename staged ${add.title}`}
              className="p-1.5 text-[var(--lc-text-subtle)] hover:text-[var(--lc-accent-text)] hover:bg-[var(--lc-hover)] rounded disabled:opacity-50"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => handleRemoveAddition(add.tempId)}
              aria-label={`Remove staged ${add.title}`}
              className="p-1.5 text-[var(--lc-text-subtle)] hover:text-red-600 dark:hover:text-red-300 hover:bg-[var(--lc-danger-bg)] rounded shrink-0 disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3 pt-2 border-t border-[var(--lc-border)]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wide text-[var(--lc-text)]">
          Brand Media
        </span>
        <span className="text-[10px] text-[var(--lc-text-subtle)]">
          Images ≤ {formatMediaBytes(BRAND_MEDIA_MAX_IMAGE_BYTES)} · Videos ≤{' '}
          {formatMediaBytes(BRAND_MEDIA_MAX_VIDEO_BYTES)}
        </span>
      </div>

      {!remoteConfigured && (
        <div className="flex items-start gap-2 p-2.5 rounded-lg bg-[var(--lc-warn-bg)] border border-[var(--lc-warn-border)] text-[11px] text-[var(--lc-warn-text)]">
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            Local test storage mode: media files stay in this device&apos;s browser/app storage (no billing enabled and no Base64 videos written to Firestore). Configure the Backblaze B2 Media Worker endpoint for cross-device staff playback.
          </span>
        </div>
      )}

      {errorMsg && (
        <div className="p-2.5 rounded-lg bg-[var(--lc-danger-bg)] border border-[var(--lc-danger-border)] text-[11px] text-[var(--lc-danger-text)]">
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-700 dark:text-emerald-300">
          {successMsg}
        </div>
      )}

      {uploadProgress !== null && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] text-[var(--lc-text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--lc-accent-text)]" />
              {uploadStatusText || 'Uploading media...'}
            </span>
            <span className="font-mono-tabular font-semibold">{Math.round(uploadProgress)}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-[var(--lc-header)] overflow-hidden">
            <div
              className="h-full bg-[var(--lc-accent)] transition-all duration-150"
              style={{ width: `${Math.min(100, Math.max(0, uploadProgress))}%` }}
            />
          </div>
        </div>
      )}

      <input
        ref={imageAddInputRef}
        type="file"
        accept="image/webp,image/jpeg,image/png,image/bmp,image/heic,image/heif"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleAddFiles('image', e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={videoAddInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleAddFiles('video', e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={replaceInputRef}
        type="file"
        className="hidden"
        onChange={(e) => {
          void handleReplaceFile(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Images Subsection (collapsible, tablet-friendly) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setImagesOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--lc-text-muted)] hover:text-[var(--lc-text)]"
          >
            {imagesOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            Images ({existingImages.length + addedImages.length})
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => imageAddInputRef.current?.click()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[var(--lc-accent-text)] bg-[var(--lc-soft-bg)] hover:bg-[var(--lc-soft-hover)] border border-[var(--lc-border-strong)] rounded-lg disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Images
          </button>
        </div>
        {imagesOpen && (existingImages.length > 0 || addedImages.length > 0) && (
          <div className="space-y-1.5">
            {existingImages.map(renderMediaRow)}
            {addedImages.map(renderAdditionRow)}
          </div>
        )}
      </div>

      {/* Videos Subsection (collapsible, tablet-friendly) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setVideosOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--lc-text-muted)] hover:text-[var(--lc-text)]"
          >
            {videosOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            Videos ({existingVideos.length + addedVideos.length})
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => videoAddInputRef.current?.click()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[var(--lc-accent-text)] bg-[var(--lc-soft-bg)] hover:bg-[var(--lc-soft-hover)] border border-[var(--lc-border-strong)] rounded-lg disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Videos
          </button>
        </div>
        {videosOpen && (existingVideos.length > 0 || addedVideos.length > 0) && (
          <div className="space-y-1.5">
            {existingVideos.map(renderMediaRow)}
            {addedVideos.map(renderAdditionRow)}
          </div>
        )}
      </div>
    </div>
  );
}
