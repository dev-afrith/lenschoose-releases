import {
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  ArrowLeft,
  ChevronDown,
  Layers,
  ListOrdered,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmationContext';
import {
  deleteBrandMediaBlob,
  invalidateBrandMediaCache,
  isRemoteStorageConfigured,
  uploadBrandMediaBlob,
} from '../lib/brandMediaStorage';
import { db } from '../lib/firebase';
import { type Brand, formatCurrency, sanitizeDecimalInput } from '../types/lenschoose';
import {
  type BrandMediaDraftState,
  BrandMediaFormSection,
  createEmptyMediaDraft,
  revokeMediaDraftPreviews,
} from './BrandMediaFormSection';
import { LensPriorityManager } from './LensPriorityManager';

interface BrandManagementProps {
  onBack?: () => void;
  onOpenCoatingVariations?: () => void;
  registerBackHandler?: (handler: (() => Promise<boolean>) | null) => void;
}

export function BrandManagement({
  onBack,
  onOpenCoatingVariations,
  registerBackHandler,
}: BrandManagementProps = {}) {
  const { user, brands, brandMedia, effectiveRole } = useAuth();
  const { confirm, confirmAsync } = useConfirm();
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'active' | 'inactive'>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [showPriorityView, setShowPriorityView] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const [nameInput, setNameInput] = useState('');
  const [baseCostInput, setBaseCostInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [isActiveInput, setIsActiveInput] = useState(true);
  const [mediaDraft, setMediaDraft] = useState<BrandMediaDraftState>(() =>
    createEmptyMediaDraft(),
  );
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadStatusText, setUploadStatusText] = useState<string | null>(null);
  const [mediaSaveDialog, setMediaSaveDialog] = useState<{
    open: boolean;
    brandName: string;
    total: number;
    completed: number;
    currentFile: string;
    stage: string;
    percent: number | null;
    items: { id: string; name: string; status: 'pending' | 'active' | 'converting' | 'uploading' | 'done' | 'success' | 'error'; error?: string }[];
  } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const editingBrandMedia = useMemo(
    () => (editingId ? brandMedia.filter((m) => m.brandId === editingId) : []),
    [brandMedia, editingId],
  );

  const priorityIndexById = useMemo(() => {
    const map = new Map<string, number>();
    brands.forEach((b, idx) => {
      map.set(b.id, typeof b.priorityOrder === 'number' ? b.priorityOrder : idx + 1);
    });
    return map;
  }, [brands]);

  const filteredBrands = useMemo(() => {
    const q = search.trim().toLowerCase();
    return brands.filter((b) => {
      if (filterStatus === 'active' && !b.isActive) return false;
      if (filterStatus === 'inactive' && b.isActive) return false;
      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        b.description.toLowerCase().includes(q)
      );
    });
  }, [brands, search, filterStatus]);

  useEffect(() => {
    if (!registerBackHandler) return;
    registerBackHandler(async () => {
      if (showPriorityView) {
        setShowPriorityView(false);
        return true;
      }
      if (showAddForm || editingId) {
        revokeMediaDraftPreviews(mediaDraft);
        setMediaDraft(createEmptyMediaDraft());
        setUploadProgress(null);
        setUploadStatusText(null);
        setShowAddForm(false);
        setEditingId(null);
        setFormError(null);
        return true;
      }
      return false;
    });
    return () => registerBackHandler(null);
  }, [registerBackHandler, showPriorityView, showAddForm, editingId, mediaDraft]);

  if (effectiveRole !== 'admin') {
    return (
      <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-xl p-8 text-sm text-[var(--lc-text-muted)]">
        Brand management is restricted to Admin accounts.
      </div>
    );
  }

  if (showPriorityView) {
    return (
      <div className="max-w-3xl mx-auto space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h1 className="font-display text-2xl font-bold text-[var(--lc-text)]">
            Manage Lens Priority
          </h1>
          <button
            type="button"
            onClick={() => setShowPriorityView(false)}
            className="px-3.5 py-2 text-xs font-semibold text-[var(--lc-text)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] rounded-lg"
          >
            Back to Brands
          </button>
        </div>
        <LensPriorityManager onClose={() => setShowPriorityView(false)} />
      </div>
    );
  }

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const openAdd = () => {
    revokeMediaDraftPreviews(mediaDraft);
    setMediaDraft(createEmptyMediaDraft());
    setUploadProgress(null);
    setUploadStatusText(null);
    setEditingId(null);
    setNameInput('');
    setBaseCostInput('');
    setDescInput('');
    setIsActiveInput(true);
    setFormError(null);
    setShowAddForm(true);
  };

  const openEdit = async (brand: Brand) => {
    const ok = await confirm({
      title: 'Edit Brand?',
      message: 'Open this brand to modify its name, base cost, description, or status?',
      details: [
        { label: 'Brand', value: brand.name },
        { label: 'Base Cost', value: formatCurrency(brand.baseCost) },
      ],
      confirmLabel: 'Edit',
      icon: 'edit',
    });
    if (!ok) return;
    setShowAddForm(false);
    revokeMediaDraftPreviews(mediaDraft);
    setMediaDraft(createEmptyMediaDraft());
    setUploadProgress(null);
    setUploadStatusText(null);
    setEditingId(brand.id);
    setNameInput(brand.name);
    setBaseCostInput(String(brand.baseCost));
    setDescInput(brand.description);
    setIsActiveInput(brand.isActive);
    setFormError(null);
  };

  const closeForm = async (force = false) => {
    const hasMediaChanges =
      mediaDraft.additions.length > 0 ||
      Object.keys(mediaDraft.replacements).length > 0 ||
      Object.keys(mediaDraft.renames).length > 0 ||
      mediaDraft.removedIds.length > 0;
    const hasUnsaved =
      !force &&
      (nameInput.trim() !== '' ||
        baseCostInput.trim() !== '' ||
        descInput.trim() !== '' ||
        hasMediaChanges);
    if (hasUnsaved) {
      const ok = await confirm({
        title: 'Discard Unsaved Changes?',
        message: 'Are you sure you want to discard your unsaved brand changes?',
        confirmLabel: 'Discard',
        variant: 'danger',
        icon: 'warning',
      });
      if (!ok) return;
    }
    revokeMediaDraftPreviews(mediaDraft);
    setMediaDraft(createEmptyMediaDraft());
    setUploadProgress(null);
    setUploadStatusText(null);
    setShowAddForm(false);
    setEditingId(null);
    setFormError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    const trimmedName = nameInput.trim();
    const parsedCost = Number(baseCostInput);
    const trimmedDesc = descInput.trim();

    if (!trimmedName || trimmedName.length > 100) {
      setFormError('Brand name is required (max 100 characters).');
      return;
    }
    if (!Number.isFinite(parsedCost) || parsedCost < 0 || parsedCost > 1000000) {
      setFormError('Base Cost must be a valid number between 0 and 1,000,000.');
      return;
    }
    if (trimmedDesc.length > 300) {
      setFormError('Description must be 300 characters or fewer.');
      return;
    }

    await confirmAsync({
      title: editingId ? 'Save Brand Changes?' : 'Add New Brand?',
      message: editingId
        ? 'Are you sure you want to save these changes to this brand?'
        : 'Add this new lens brand to LensChoose?',
      details: [
        { label: 'Brand', value: trimmedName },
        { label: 'Base Cost', value: formatCurrency(parsedCost) },
      ],
      confirmLabel: editingId ? 'Save Changes' : 'Create Brand',
      icon: 'save',
      onConfirm: async () => {
        if (saving) return;
        setSaving(true);
        setFormError(null);
        try {
          let targetBrandId = editingId ?? '';
          if (editingId) {
            const ref = doc(db, 'brands', editingId);
            await updateDoc(ref, {
              name: trimmedName,
              baseCost: parsedCost,
              description: trimmedDesc,
              isActive: isActiveInput,
              updatedAt: serverTimestamp(),
            });
          } else {
            const newRef = doc(collection(db, 'brands'));
            targetBrandId = newRef.id;
            await setDoc(newRef, {
              name: trimmedName,
              baseCost: parsedCost,
              description: trimmedDesc,
              isActive: isActiveInput,
              priorityOrder: brands.length + 1,
              createdBy: user.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }

          // Apply staged brand media operations strictly against targetBrandId
          const additions = [...mediaDraft.additions];
          const replacements = Object.values(mediaDraft.replacements);
          const renames = Object.entries(mediaDraft.renames);
          const removedIds = [...mediaDraft.removedIds];
          const totalOps =
            additions.length + replacements.length + renames.length + removedIds.length;
          let completedOps = 0;

          const isLocalTestHost =
            typeof window !== 'undefined' &&
            (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
          if (totalOps > 0 && !isRemoteStorageConfigured() && !isLocalTestHost) {
            throw new Error(
              'Remote brand media storage is not configured yet. Uploading local-test media on a production device is blocked so staff never see unusable media references.',
            );
          }

          if (totalOps > 0 && targetBrandId) {
            const trackerItems = [
              ...replacements.map((r) => ({ id: r.mediaId, name: r.title, status: 'pending' as const })),
              ...renames.map(([id, t]) => ({ id: `ren_${id}`, name: t, status: 'pending' as const })),
              ...additions.map((a) => ({ id: a.tempId, name: a.title, status: 'pending' as const })),
              ...removedIds.map((id) => ({ id, name: editingBrandMedia.find((m) => m.id === id)?.title || id, status: 'pending' as const })),
            ];
            setMediaSaveDialog({
              open: true,
              brandName: trimmedName,
              total: totalOps,
              completed: 0,
              currentFile: trackerItems[0]?.name || '',
              stage: 'Preparing media...',
              percent: 5,
              items: trackerItems,
            });
            setUploadProgress(5);

            // 1. Replacements: upload new file FIRST before updating Firestore metadata or removing old blob
            for (const rep of replacements) {
              const existing = editingBrandMedia.find((m) => m.id === rep.mediaId);
              if (!existing || existing.brandId !== targetBrandId) continue;
              setUploadStatusText(
                rep.needsTranscode ? `Converting "${existing.title}"...` : `Replacing "${existing.title}"...`,
              );
              setMediaSaveDialog((prev) =>
                prev
                  ? {
                      ...prev,
                      items: prev.items.map((it) =>
                        it.id === rep.mediaId
                          ? { ...it, status: rep.needsTranscode ? 'converting' : 'uploading' }
                          : it,
                      ),
                    }
                  : prev,
              );
              const uploaded = await uploadBrandMediaBlob({
                brandId: targetBrandId,
                mediaId: rep.mediaId,
                type: existing.type,
                file: rep.file,
                verifiedMime: rep.verifiedMime,
                needsTranscode: rep.needsTranscode,
                onStageChange: (stage) => setUploadStatusText(stage),
                onProgress: (p) =>
                  setUploadProgress(((completedOps + p / 100) / totalOps) * 100),
              });
              const updatePayload: Record<string, unknown> = {
                brandId: existing.brandId,
                type: existing.type,
                title: rep.title,
                mimeType: uploaded.mimeType,
                sizeBytes: uploaded.sizeBytes,
                storageProvider: uploaded.storageProvider,
                storagePath: uploaded.storagePath,
                sortOrder: existing.sortOrder,
                isActive: existing.isActive,
                createdBy: existing.createdBy,
                createdAt: existing.createdAt,
                updatedAt: serverTimestamp(),
              };
              if (uploaded.downloadUrl) updatePayload.downloadUrl = uploaded.downloadUrl;
              if (uploaded.width) updatePayload.width = uploaded.width;
              if (uploaded.height) updatePayload.height = uploaded.height;
              if (typeof uploaded.durationSeconds === 'number') {
                updatePayload.durationSeconds = uploaded.durationSeconds;
              }
              await updateDoc(doc(db, 'brandMedia', rep.mediaId), updatePayload);
              if (existing.storagePath !== uploaded.storagePath) {
                await deleteBrandMediaBlob(existing);
              }
              invalidateBrandMediaCache(rep.mediaId);
              // Immediately clear completed replacement so a retry never re-uploads it
              setMediaDraft((prev) => {
                const nextRep = { ...prev.replacements };
                delete nextRep[rep.mediaId];
                return { ...prev, replacements: nextRep };
              });
              completedOps += 1;
              setMediaSaveDialog((prev) =>
                prev
                  ? {
                      ...prev,
                      completed: completedOps,
                      items: prev.items.map((it) =>
                        it.id === rep.mediaId ? { ...it, status: 'done' } : it,
                      ),
                    }
                  : prev,
              );
              setUploadProgress((completedOps / totalOps) * 100);
            }

            // 1b. Renames (metadata-only — ZERO B2 re-upload, preserves storagePath!)
            for (const [renameId, nextTitle] of renames) {
              const existing = editingBrandMedia.find((m) => m.id === renameId);
              if (!existing || existing.brandId !== targetBrandId) continue;
              const trimmedTitle = nextTitle.trim().slice(0, 120);
              if (!trimmedTitle) continue;
              setUploadStatusText(`Renaming "${existing.title}"...`);
              await updateDoc(doc(db, 'brandMedia', renameId), {
                title: trimmedTitle,
                updatedAt: serverTimestamp(),
              });
              setMediaDraft((prev) => {
                const nextRen = { ...prev.renames };
                delete nextRen[renameId];
                return { ...prev, renames: nextRen };
              });
              completedOps += 1;
              setMediaSaveDialog((prev) =>
                prev
                  ? {
                      ...prev,
                      completed: completedOps,
                      items: prev.items.map((it) =>
                        it.id === `ren_${renameId}` ? { ...it, status: 'done' } : it,
                      ),
                    }
                  : prev,
              );
              setUploadProgress((completedOps / totalOps) * 100);
            }

            // 2. Additions (remove each completed item immediately so a retry never duplicates!)
            let nextSortOrder =
              editingBrandMedia.reduce((max, item) => Math.max(max, item.sortOrder), 0) + 1;
            for (const add of additions) {
              setUploadStatusText(
                add.needsTranscode ? `Converting "${add.title}"...` : `Uploading "${add.title}"...`,
              );
              setMediaSaveDialog((prev) =>
                prev
                  ? {
                      ...prev,
                      items: prev.items.map((it) =>
                        it.id === add.tempId
                          ? { ...it, status: add.needsTranscode ? 'converting' : 'uploading' }
                          : it,
                      ),
                    }
                  : prev,
              );
              const mediaRef = doc(collection(db, 'brandMedia'));
              const uploaded = await uploadBrandMediaBlob({
                brandId: targetBrandId,
                mediaId: mediaRef.id,
                type: add.type,
                file: add.file,
                verifiedMime: add.verifiedMime,
                needsTranscode: add.needsTranscode,
                onStageChange: (stage) => setUploadStatusText(stage),
                onProgress: (p) =>
                  setUploadProgress(((completedOps + p / 100) / totalOps) * 100),
              });
              const docPayload: Record<string, unknown> = {
                brandId: targetBrandId,
                type: add.type,
                title: add.title,
                mimeType: uploaded.mimeType,
                sizeBytes: uploaded.sizeBytes,
                storageProvider: uploaded.storageProvider,
                storagePath: uploaded.storagePath,
                sortOrder: nextSortOrder++,
                isActive: true,
                createdBy: user.uid,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              };
              if (uploaded.downloadUrl) docPayload.downloadUrl = uploaded.downloadUrl;
              if (uploaded.width) docPayload.width = uploaded.width;
              if (uploaded.height) docPayload.height = uploaded.height;
              if (typeof uploaded.durationSeconds === 'number') {
                docPayload.durationSeconds = uploaded.durationSeconds;
              }
              await setDoc(mediaRef, docPayload);
              setMediaDraft((prev) => ({
                ...prev,
                additions: prev.additions.filter((a) => a.tempId !== add.tempId),
              }));
              completedOps += 1;
              setMediaSaveDialog((prev) =>
                prev
                  ? {
                      ...prev,
                      completed: completedOps,
                      items: prev.items.map((it) =>
                        it.id === add.tempId ? { ...it, status: 'done' } : it,
                      ),
                    }
                  : prev,
              );
              setUploadProgress((completedOps / totalOps) * 100);
            }

            // 3. Removals (delete only items belonging to this brand)
            for (const removeId of removedIds) {
              const existing = editingBrandMedia.find((m) => m.id === removeId);
              if (!existing || existing.brandId !== targetBrandId) continue;
              setUploadStatusText(`Removing "${existing.title}"...`);
              await deleteDoc(doc(db, 'brandMedia', removeId));
              await deleteBrandMediaBlob(existing);
              invalidateBrandMediaCache(removeId);
              setMediaDraft((prev) => ({
                ...prev,
                removedIds: prev.removedIds.filter((id) => id !== removeId),
              }));
              completedOps += 1;
              setMediaSaveDialog((prev) =>
                prev
                  ? {
                      ...prev,
                      completed: completedOps,
                      items: prev.items.map((it) =>
                        it.id === removeId ? { ...it, status: 'done' } : it,
                      ),
                    }
                  : prev,
              );
              setUploadProgress((completedOps / totalOps) * 100);
            }
          }

          await closeForm(true);
        } catch (err) {
          setFormError(
            err instanceof Error
              ? err.message
              : 'Failed to save brand media changes. Existing media was preserved.',
          );
        } finally {
          setSaving(false);
          setUploadProgress(null);
          setUploadStatusText(null);
          setMediaSaveDialog(null);
        }
      },
    });
  };

  const handleToggleActive = async (brand: Brand) => {
    const nextActive = !brand.isActive;
    await confirmAsync({
      title: nextActive ? 'Enable Brand?' : 'Disable Brand?',
      message: nextActive
        ? 'Make this brand selectable in calculation dropdowns?'
        : 'Hide this brand from new calculation dropdowns?',
      details: [{ label: 'Brand', value: brand.name }],
      confirmLabel: nextActive ? 'Enable' : 'Disable',
      variant: nextActive ? 'success' : 'warning',
      icon: 'warning',
      onConfirm: async () => {
        await updateDoc(doc(db, 'brands', brand.id), {
          isActive: nextActive,
          updatedAt: serverTimestamp(),
        });
      },
    });
  };

  const handleDeleteBrand = async (brand: Brand) => {
    await confirmAsync({
      title: 'Delete Brand?',
      message: 'Are you sure you want to delete this brand? This action cannot be undone.',
      details: [
        { label: 'Brand', value: brand.name },
        { label: 'Base Cost', value: formatCurrency(brand.baseCost) },
      ],
      confirmLabel: 'Delete',
      variant: 'danger',
      icon: 'delete',
      onConfirm: async () => {
        await deleteDoc(doc(db, 'brands', brand.id));
      },
    });
  };

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--lc-border-strong)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] text-xs font-semibold text-[var(--lc-text)] shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>
          )}
          <h1 className="font-display text-2xl font-bold text-[var(--lc-text)]">
            Brand Management
          </h1>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2.5">
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] rounded-xl transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add Brand
          </button>

          <button
            type="button"
            onClick={() => setShowPriorityView(true)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-[var(--lc-accent-text)] bg-[var(--lc-soft-bg)] hover:bg-[var(--lc-soft-hover)] border border-[var(--lc-border-strong)] rounded-xl transition-colors whitespace-nowrap"
          >
            <ListOrdered className="w-4 h-4" />
            Manage Priority
          </button>

          {onOpenCoatingVariations && (
            <button
              type="button"
              onClick={onOpenCoatingVariations}
              className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-[var(--lc-accent-text)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] rounded-xl transition-colors whitespace-nowrap"
            >
              <Layers className="w-4 h-4" />
              Manage Coating Variations
            </button>
          )}
        </div>
      </div>

      {(showAddForm || editingId) && (
        <form
          onSubmit={(e) => void handleSave(e)}
          className="bg-[var(--lc-surface)] border border-[var(--lc-border-strong)] rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-[var(--lc-text)]">
              {editingId ? 'Edit Brand' : 'New Lens Brand'}
            </h2>
            <button
              type="button"
              onClick={() => void closeForm()}
              className="p-1.5 rounded-lg text-[var(--lc-text-muted)] hover:bg-[var(--lc-hover)]"
              aria-label="Close form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {formError && (
            <div className="p-3 rounded-lg bg-[var(--lc-danger-bg)] border border-[var(--lc-danger-border)] text-xs text-[var(--lc-danger-text)]">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="brand-name-input"
                className="block text-xs font-semibold text-[var(--lc-text-muted)] mb-1.5"
              >
                Brand Name
              </label>
              <input
                id="brand-name-input"
                type="text"
                maxLength={100}
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="e.g. Comfort (Visipro)"
                className="w-full h-10 px-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm text-[var(--lc-text)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
              />
            </div>

            <div>
              <label
                htmlFor="brand-cost-input"
                className="block text-xs font-semibold text-[var(--lc-text-muted)] mb-1.5"
              >
                Base Cost (₹)
              </label>
              <input
                id="brand-cost-input"
                type="text"
                inputMode="decimal"
                value={baseCostInput}
                onChange={(e) => {
                  const clean = sanitizeDecimalInput(e.target.value);
                  if (clean !== null) setBaseCostInput(clean);
                }}
                placeholder="0"
                className="w-full h-10 px-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] font-mono-tabular text-sm text-[var(--lc-text)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="brand-desc-input"
              className="block text-xs font-semibold text-[var(--lc-text-muted)] mb-1.5"
            >
              Description
            </label>
            <input
              id="brand-desc-input"
              type="text"
              maxLength={300}
              value={descInput}
              onChange={(e) => setDescInput(e.target.value)}
              placeholder="Optional lens platform summary"
              className="w-full h-10 px-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm text-[var(--lc-text)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
            />
          </div>

          <BrandMediaFormSection
            existingItems={editingBrandMedia}
            draft={mediaDraft}
            onChangeDraft={setMediaDraft}
            uploadProgress={uploadProgress}
            uploadStatusText={uploadStatusText}
            disabled={saving}
          />

          <label className="inline-flex items-center gap-2 text-sm text-[var(--lc-text)] cursor-pointer">
            <input
              type="checkbox"
              checked={isActiveInput}
              onChange={(e) => setIsActiveInput(e.target.checked)}
              className="w-4 h-4 rounded border-[var(--lc-border-strong)] accent-[var(--lc-accent)]"
            />
            <span>Active in calculation dropdowns</span>
          </label>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-[var(--lc-border)]">
            <button
              type="button"
              onClick={() => void closeForm()}
              className="px-4 py-2 text-xs font-semibold text-[var(--lc-text)] bg-[var(--lc-surface-alt)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border)] rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-xs font-semibold text-white bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] disabled:opacity-50 rounded-lg"
            >
              {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Create Brand'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[var(--lc-text-subtle)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search brands..."
            className="w-full h-9 pl-9 pr-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm text-[var(--lc-text)] placeholder:text-[var(--lc-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-lg self-start">
          {(['all', 'active', 'inactive'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setFilterStatus(status)}
              className={`px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors ${
                filterStatus === status
                  ? 'bg-[var(--lc-accent)] text-white'
                  : 'text-[var(--lc-text-muted)] hover:text-[var(--lc-text)]'
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {/* Compact Expandable Brand List */}
      <div className="space-y-2">
        {filteredBrands.length === 0 ? (
          <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-xl px-4 py-8 text-center text-sm text-[var(--lc-text-subtle)]">
            No brands match your search criteria.
          </div>
        ) : (
          filteredBrands.map((brand) => {
            const expanded = Boolean(expandedIds[brand.id]);
            const priorityNum = priorityIndexById.get(brand.id) ?? 1;

            return (
              <div
                key={brand.id}
                className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-xl overflow-hidden transition-colors hover:border-[var(--lc-border-strong)]"
              >
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={expanded}
                  onClick={() => toggleExpand(brand.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggleExpand(brand.id);
                    }
                  }}
                  className="px-3 py-2.5 flex items-center justify-between gap-2.5 cursor-pointer select-none"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span className="w-9 h-9 rounded-lg bg-[var(--lc-soft-bg)] text-[var(--lc-soft-text)] border border-[var(--lc-border)] font-mono-tabular text-xs font-bold flex items-center justify-center shrink-0">
                      #{priorityNum}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-[var(--lc-text)] break-words leading-snug">
                        {brand.name}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 mt-0.5 text-xs">
                        <span className="font-mono-tabular font-bold text-[var(--lc-text)]">
                          {formatCurrency(brand.baseCost)}
                        </span>
                        <span
                          className={`font-medium ${
                            brand.isActive
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {brand.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <span className="p-1.5 text-[var(--lc-text-muted)]">
                      <ChevronDown
                        className={`w-4 h-4 transition-transform duration-200 ${
                          expanded ? 'rotate-180' : ''
                        }`}
                      />
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void openEdit(brand);
                      }}
                      aria-label={`Edit ${brand.name}`}
                      className="p-1.5 rounded-lg text-[var(--lc-accent-text)] hover:bg-[var(--lc-soft-bg)] transition-colors"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDeleteBrand(brand);
                      }}
                      aria-label={`Delete ${brand.name}`}
                      className="p-1.5 rounded-lg text-rose-500 hover:bg-[var(--lc-danger-bg)] transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="px-3.5 pb-3 pt-2 border-t border-[var(--lc-border)] bg-[var(--lc-surface-alt)]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <p className="text-[var(--lc-text-muted)] leading-relaxed">
                      {brand.description || 'No description provided.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleToggleActive(brand)}
                      className="self-start sm:self-auto px-3 py-1.5 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] font-semibold text-[var(--lc-text)] whitespace-nowrap shrink-0"
                    >
                      Mark as {brand.isActive ? 'Inactive' : 'Active'}
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {mediaSaveDialog?.open && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Saving brand media"
        >
          <div className="w-full max-w-md bg-[var(--lc-surface)] border border-[var(--lc-border-strong)] rounded-2xl p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-bold text-[var(--lc-text)]">
                  Saving Brand Media
                </h3>
                <p className="text-xs text-[var(--lc-text-muted)] mt-0.5">
                  {mediaSaveDialog.brandName} · {mediaSaveDialog.completed} / {mediaSaveDialog.total} completed
                </p>
              </div>
              <span className="text-xs font-mono-tabular font-bold text-[var(--lc-accent-text)]">
                {uploadProgress !== null ? `${Math.round(uploadProgress)}%` : '...'}
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs text-[var(--lc-text)] truncate font-medium">
                {uploadStatusText || mediaSaveDialog.stage}
              </div>
              <div className="h-2 w-full rounded-full bg-[var(--lc-header)] overflow-hidden">
                <div
                  className="h-full bg-[var(--lc-accent)] transition-all duration-150"
                  style={{ width: `${Math.min(100, Math.max(4, uploadProgress ?? 10))}%` }}
                />
              </div>
            </div>

            <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
              {mediaSaveDialog.items.map((it, idx) => (
                <div
                  key={it.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] text-xs"
                >
                  <span className="truncate text-[var(--lc-text)]">{idx + 1}. {it.name}</span>
                  <span className="text-[10px] font-semibold text-[var(--lc-text-subtle)] shrink-0 uppercase">
                    {it.status}
                  </span>
                </div>
              ))}
            </div>

            <p className="text-[11px] text-[var(--lc-text-subtle)]">
              Please keep the app open until uploads finish. Closing is disabled to prevent partial saves.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
