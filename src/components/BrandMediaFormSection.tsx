import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Film,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useConfirm } from '../context/ConfirmationContext';
import {
  BRAND_MEDIA_MAX_IMAGE_BYTES,
  BRAND_MEDIA_MAX_VIDEO_BYTES,
  computeFileSha256Hex,
  deriveMediaTitleFromFilename,
  formatMediaBytes,
  resolveBrandMediaSource,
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
  orderOverrides: Record<string, number>;
  removedIds: string[];
}

export function createEmptyMediaDraft(): BrandMediaDraftState {
  return {
    additions: [],
    replacements: {},
    renames: {},
    orderOverrides: {},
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

function formatDurationBadge(seconds?: number): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.round(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function ExistingMediaThumbnail({ item }: { item: BrandMediaItem }) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (item.type !== 'image') return;
    let active = true;
    let cleanup = () => {};
    setFailed(false);
    void resolveBrandMediaSource(item)
      .then((res) => {
        if (!active) {
          res.revoke();
          return;
        }
        cleanup = res.revoke;
        setThumbUrl(res.url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      cleanup();
    };
  }, [item.id, item.storagePath, item.type]);

  if (item.type === 'image' && thumbUrl && !failed) {
    return (
      <img
        src={thumbUrl}
        alt={item.title}
        className="w-10 h-10 rounded-md object-cover shrink-0 bg-[var(--lc-header)] border border-[var(--lc-border)]"
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <div className="w-10 h-10 rounded-md bg-[var(--lc-header)] border border-[var(--lc-border)] flex items-center justify-center shrink-0">
      {item.type === 'video' ? (
        <Film className="w-4 h-4 text-[var(--lc-accent-text)]" />
      ) : (
        <ImageIcon className="w-4 h-4 text-[var(--lc-accent-text)]" />
      )}
    </div>
  );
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
  const [replacingMediaId, setReplacingMediaId] = useState<string | null>(null);
  const [editingTitleKey, setEditingTitleKey] = useState<string | null>(null);
  const [editingTitleValue, setEditingTitleValue] = useState('');
  const [imagesOpen, setImagesOpen] = useState(true);
  const [videosOpen, setVideosOpen] = useState(true);

  const imageAddInputRef = useRef<HTMLInputElement | null>(null);
  const videoAddInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const sortedExisting = useMemo(() => {
    return [...existingItems].sort((a, b) => {
      const oa = draft.orderOverrides[a.id] ?? a.sortOrder;
      const ob = draft.orderOverrides[b.id] ?? b.sortOrder;
      if (oa !== ob) return oa - ob;
      return a.id.localeCompare(b.id);
    });
  }, [existingItems, draft.orderOverrides]);

  const existingImages = useMemo(
    () => sortedExisting.filter((i) => i.type === 'image'),
    [sortedExisting],
  );
  const existingVideos = useMemo(
    () => sortedExisting.filter((i) => i.type === 'video'),
    [sortedExisting],
  );
  const addedImages = draft.additions.filter((i) => i.type === 'image');
  const addedVideos = draft.additions.filter((i) => i.type === 'video');

  const totalStoredBytes = useMemo(
    () =>
      existingItems
        .filter((i) => !draft.removedIds.includes(i.id))
        .reduce((sum, i) => sum + (Number.isFinite(i.sizeBytes) ? i.sizeBytes : 0), 0),
    [existingItems, draft.removedIds],
  );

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
        errors.push(`Unable to read "${file.name}". Please pick the file again.`);
        continue;
      }
      const contentHash = await computeFileSha256Hex(materializedFile);
      if (
        contentHash &&
        (draft.additions.some((a) => a.contentHash === contentHash) ||
          validAdditions.some((a) => a.contentHash === contentHash))
      ) {
        errors.push(`"${file.name}" is already added.`);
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
    }
  };

  const handleReplaceTrigger = (mediaId: string) => {
    setReplacingMediaId(mediaId);
    setErrorMsg(null);
    const target = existingItems.find((i) => i.id === mediaId);
    if (!replaceInputRef.current || !target) return;
    replaceInputRef.current.accept =
      target.type === 'image'
        ? 'image/webp,image/jpeg,image/png,image/bmp,image/heic,image/heif'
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

    let materializedFile: File = file;
    try {
      const bytes = await file.arrayBuffer();
      materializedFile = new File([bytes], file.name, { type: check.verifiedMime });
    } catch {
      setErrorMsg(`Unable to read "${file.name}". Please pick the file again.`);
      return;
    }

    const previewUrl = URL.createObjectURL(materializedFile);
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
            file: materializedFile,
            verifiedMime: check.verifiedMime,
            needsTranscode: check.needsTranscode,
            title: deriveMediaTitleFromFilename(file.name, target.title),
            previewUrl,
          },
        },
      };
    });
  };

  const handleRemoveExisting = async (mediaId: string) => {
    const target = existingItems.find((i) => i.id === mediaId);
    const ok = await confirm({
      title: 'Delete Media?',
      message: `Mark "${target?.title || 'this item'}" for permanent deletion when you save?`,
      confirmLabel: 'Mark for Delete',
      variant: 'danger',
      icon: 'delete',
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

  const handleUndoRemoveExisting = (mediaId: string) => {
    onChangeDraft((prev) => ({
      ...prev,
      removedIds: prev.removedIds.filter((id) => id !== mediaId),
    }));
  };

  const handleMoveExisting = (
    list: BrandMediaItem[],
    index: number,
    direction: -1 | 1,
  ) => {
    const swapIndex = index + direction;
    if (swapIndex < 0 || swapIndex >= list.length) return;
    const reordered = [...list];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(swapIndex, 0, moved);

    // Reassign sequential sortOrder values cleanly across this media type
    const existingOrders = list
      .map((item, idx) => draft.orderOverrides[item.id] ?? item.sortOrder ?? idx + 1)
      .sort((a, b) => a - b);

    onChangeDraft((prev) => {
      const nextOverrides = { ...prev.orderOverrides };
      reordered.forEach((item, idx) => {
        const nextOrder = existingOrders[idx] ?? idx + 1;
        if (nextOrder === item.sortOrder) {
          delete nextOverrides[item.id];
        } else {
          nextOverrides[item.id] = nextOrder;
        }
      });
      return { ...prev, orderOverrides: nextOverrides };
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

  const renderMediaRow = (item: BrandMediaItem, index: number, list: BrandMediaItem[]) => {
    const isPendingDelete = draft.removedIds.includes(item.id);
    const replacement = draft.replacements[item.id];
    const displayTitle = replacement ? replacement.title : draft.renames[item.id] ?? item.title;
    const isEditingThis = editingTitleKey === `ex_${item.id}`;
    const isVideo = item.type === 'video';
    const durationText = isVideo ? formatDurationBadge(item.durationSeconds) : null;

    return (
      <div
        key={item.id}
        className={`flex items-center justify-between gap-2 p-2 rounded-lg border transition-colors ${
          isPendingDelete
            ? 'border-[var(--lc-danger-border)] bg-[var(--lc-danger-bg)] opacity-80'
            : 'border-[var(--lc-border)] bg-[var(--lc-surface-alt)]'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {replacement ? (
            !isVideo ? (
              <img
                src={replacement.previewUrl}
                alt={displayTitle}
                className="w-10 h-10 rounded-md object-cover shrink-0 bg-[var(--lc-header)]"
              />
            ) : (
              <video
                src={`${replacement.previewUrl}#t=0.1`}
                preload="metadata"
                muted
                playsInline
                className="w-10 h-10 rounded-md object-cover shrink-0 bg-[var(--lc-header)]"
              />
            )
          ) : (
            <ExistingMediaThumbnail item={item} />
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
                      commitRenameExisting(item);
                    } else if (e.key === 'Escape') {
                      cancelRename();
                    }
                  }}
                  aria-label="Edit media display name"
                  className="w-full min-w-0 h-8 px-2 rounded border border-[var(--lc-accent)] bg-[var(--lc-input)] text-xs text-[var(--lc-text)] focus:outline-none"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => commitRenameExisting(item)}
                  aria-label="Save media name"
                  className="p-2 text-emerald-600 hover:bg-emerald-500/10 rounded shrink-0"
                >
                  <Check className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={cancelRename}
                  aria-label="Cancel rename"
                  className="p-2 text-[var(--lc-text-subtle)] hover:bg-[var(--lc-hover)] rounded shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <>
                <div
                  className={`text-xs font-medium truncate ${
                    isPendingDelete
                      ? 'line-through text-[var(--lc-danger-text)]'
                      : 'text-[var(--lc-text)]'
                  }`}
                >
                  {displayTitle}
                </div>
                <div className="text-[11px] text-[var(--lc-text-subtle)] truncate">
                  {isPendingDelete
                    ? 'Pending delete · Save Changes to remove'
                    : replacement
                      ? formatMediaBytes(replacement.file.size)
                      : `${formatMediaBytes(item.sizeBytes)}${
                          durationText ? ` · ${durationText}` : ''
                        }`}
                </div>
              </>
            )}
          </div>
        </div>

        {!isEditingThis && (
          <div className="flex items-center gap-0.5 shrink-0">
            {isPendingDelete ? (
              <button
                type="button"
                disabled={disabled}
                onClick={() => handleUndoRemoveExisting(item.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[var(--lc-text)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] rounded-md disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Undo
              </button>
            ) : (
              <>
                {list.length > 1 && (
                  <>
                    <button
                      type="button"
                      disabled={disabled || index === 0}
                      onClick={() => handleMoveExisting(list, index, -1)}
                      title="Move up"
                      aria-label={`Move ${displayTitle} up`}
                      className="p-2 text-[var(--lc-text-subtle)] hover:text-[var(--lc-text)] hover:bg-[var(--lc-hover)] rounded disabled:opacity-30"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={disabled || index === list.length - 1}
                      onClick={() => handleMoveExisting(list, index, 1)}
                      title="Move down"
                      aria-label={`Move ${displayTitle} down`}
                      className="p-2 text-[var(--lc-text-subtle)] hover:text-[var(--lc-text)] hover:bg-[var(--lc-hover)] rounded disabled:opacity-30"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => startRename(`ex_${item.id}`, displayTitle)}
                  title="Rename"
                  aria-label={`Rename ${displayTitle}`}
                  className="p-2 text-[var(--lc-text-subtle)] hover:text-[var(--lc-accent-text)] hover:bg-[var(--lc-hover)] rounded disabled:opacity-50"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => handleReplaceTrigger(item.id)}
                  title="Replace"
                  aria-label={`Replace ${displayTitle}`}
                  className="p-2 text-[var(--lc-text-subtle)] hover:text-[var(--lc-text)] hover:bg-[var(--lc-hover)] rounded disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => void handleRemoveExisting(item.id)}
                  title="Delete"
                  aria-label={`Delete ${displayTitle}`}
                  className="p-2 text-[var(--lc-text-subtle)] hover:text-red-600 dark:hover:text-red-300 hover:bg-[var(--lc-danger-bg)] rounded disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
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
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {!isVideo ? (
            <img
              src={add.previewUrl}
              alt={add.title}
              className="w-10 h-10 rounded-md object-cover shrink-0 bg-[var(--lc-header)]"
            />
          ) : (
            <video
              src={`${add.previewUrl}#t=0.1`}
              preload="metadata"
              muted
              playsInline
              className="w-10 h-10 rounded-md object-cover shrink-0 bg-[var(--lc-header)]"
            />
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
                  className="w-full min-w-0 h-8 px-2 rounded border border-[var(--lc-accent)] bg-[var(--lc-input)] text-xs text-[var(--lc-text)] focus:outline-none"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => commitRenameAddition(add.tempId)}
                  aria-label="Save media name"
                  className="p-2 text-emerald-600 hover:bg-emerald-500/10 rounded shrink-0"
                >
                  <Check className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={cancelRename}
                  aria-label="Cancel rename"
                  className="p-2 text-[var(--lc-text-subtle)] hover:bg-[var(--lc-hover)] rounded shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <>
                <div className="text-xs font-medium text-[var(--lc-text)] truncate">
                  {add.title}
                </div>
                <div className="text-[11px] text-[var(--lc-accent-text)] truncate">
                  {formatMediaBytes(add.file.size)}
                </div>
              </>
            )}
          </div>
        </div>
        {!isEditingThis && (
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              disabled={disabled}
              onClick={() => startRename(`add_${add.tempId}`, add.title)}
              title="Rename"
              aria-label={`Rename ${add.title}`}
              className="p-2 text-[var(--lc-text-subtle)] hover:text-[var(--lc-accent-text)] hover:bg-[var(--lc-hover)] rounded disabled:opacity-50"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => handleRemoveAddition(add.tempId)}
              aria-label={`Remove ${add.title}`}
              className="p-2 text-[var(--lc-text-subtle)] hover:text-red-600 dark:hover:text-red-300 hover:bg-[var(--lc-danger-bg)] rounded shrink-0 disabled:opacity-50"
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
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-xs font-bold uppercase tracking-wide text-[var(--lc-text)]">
          Brand Media{totalStoredBytes > 0 ? ` · ${formatMediaBytes(totalStoredBytes)}` : ''}
        </span>
        <span className="text-[11px] text-[var(--lc-text-subtle)]">
          Images ≤ {formatMediaBytes(BRAND_MEDIA_MAX_IMAGE_BYTES)} · Videos ≤{' '}
          {formatMediaBytes(BRAND_MEDIA_MAX_VIDEO_BYTES)}
        </span>
      </div>

      {errorMsg && (
        <div className="p-2.5 rounded-lg bg-[var(--lc-danger-bg)] border border-[var(--lc-danger-border)] text-xs text-[var(--lc-danger-text)]">
          {errorMsg}
        </div>
      )}

      {uploadProgress !== null && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs text-[var(--lc-text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--lc-accent-text)]" />
              {uploadStatusText || 'Saving…'}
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

      {/* Images Subsection */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setImagesOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 py-1 text-xs font-semibold text-[var(--lc-text-muted)] hover:text-[var(--lc-text)]"
          >
            {imagesOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            Images ({existingImages.length + addedImages.length})
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => imageAddInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--lc-accent-text)] bg-[var(--lc-soft-bg)] hover:bg-[var(--lc-soft-hover)] border border-[var(--lc-border-strong)] rounded-lg disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Images
          </button>
        </div>
        {imagesOpen && (existingImages.length > 0 || addedImages.length > 0) && (
          <div className="space-y-1.5">
            {existingImages.map((item, idx) => renderMediaRow(item, idx, existingImages))}
            {addedImages.map(renderAdditionRow)}
          </div>
        )}
      </div>

      {/* Videos Subsection */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setVideosOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 py-1 text-xs font-semibold text-[var(--lc-text-muted)] hover:text-[var(--lc-text)]"
          >
            {videosOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            Videos ({existingVideos.length + addedVideos.length})
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => videoAddInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[var(--lc-accent-text)] bg-[var(--lc-soft-bg)] hover:bg-[var(--lc-soft-hover)] border border-[var(--lc-border-strong)] rounded-lg disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Videos
          </button>
        </div>
        {videosOpen && (existingVideos.length > 0 || addedVideos.length > 0) && (
          <div className="space-y-1.5">
            {existingVideos.map((item, idx) => renderMediaRow(item, idx, existingVideos))}
            {addedVideos.map(renderAdditionRow)}
          </div>
        )}
      </div>
    </div>
  );
}
