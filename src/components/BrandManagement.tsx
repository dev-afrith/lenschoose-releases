import {
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Layers,
  ListOrdered,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmationContext';
import {
  deleteBrandMediaBlob,
  invalidateBrandMediaCache,
  isRemoteStorageConfigured,
  toFriendlyMediaError,
  uploadBrandMediaBlob,
} from '../lib/brandMediaStorage';
import { cancelAndroidVideoTranscode } from '../lib/videoTranscoder';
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
    brandId: string;
    brandName: string;
    total: number;
    completed: number;
    running: boolean;
    currentFile: string;
    stage: string;
    percent: number | null;
    items: {
      id: string;
      name: string;
      status: 'pending' | 'converting' | 'uploading' | 'saving' | 'deleting' | 'done' | 'error';
      error?: string;
    }[];
  } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSavedNotice, setFormSavedNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const mediaCancelRequestedRef = useRef(false);
  const formRef = useRef<HTMLFormElement | null>(null);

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
      Object.keys(mediaDraft.orderOverrides).length > 0 ||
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

  const runMediaOperations = async (
    targetBrandId: string,
    brandName: string,
    draftSnapshot: BrandMediaDraftState,
  ): Promise<boolean> => {
    if (!user) return false;
    const additions = [...draftSnapshot.additions];
    const replacements = Object.values(draftSnapshot.replacements);
    const renames = Object.entries(draftSnapshot.renames);
    const orderUpdates = Object.entries(draftSnapshot.orderOverrides);
    const removedIds = [...draftSnapshot.removedIds];
    const totalOps =
      replacements.length + renames.length + orderUpdates.length + additions.length + removedIds.length;
    if (totalOps === 0) return true;

    const isLocalTestHost =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
    if (!isRemoteStorageConfigured() && !isLocalTestHost) {
      setFormError('Media upload is unavailable right now.');
      return false;
    }

    mediaCancelRequestedRef.current = false;
    let completedOps = 0;
    let anyFailed = false;

    const trackerItems = [
      ...replacements.map((r) => ({ id: r.mediaId, name: r.title, status: 'pending' as const })),
      ...renames.map(([id, t]) => ({ id: `ren_${id}`, name: t, status: 'pending' as const })),
      ...orderUpdates.map(([id]) => ({
        id: `ord_${id}`,
        name: editingBrandMedia.find((m) => m.id === id)?.title || 'Reorder',
        status: 'pending' as const,
      })),
      ...additions.map((a) => ({ id: a.tempId, name: a.title, status: 'pending' as const })),
      ...removedIds.map((id) => ({
        id: `del_${id}`,
        name: editingBrandMedia.find((m) => m.id === id)?.title || id,
        status: 'pending' as const,
      })),
    ];

    setMediaSaveDialog({
      open: true,
      brandId: targetBrandId,
      brandName,
      total: totalOps,
      completed: 0,
      running: true,
      currentFile: trackerItems[0]?.name || '',
      stage: 'Preparing…',
      percent: 0,
      items: trackerItems,
    });
    setUploadProgress(0);

    const updateItemStatus = (
      id: string,
      status: 'pending' | 'converting' | 'uploading' | 'saving' | 'deleting' | 'done' | 'error',
      error?: string,
    ) => {
      setMediaSaveDialog((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((it) => (it.id === id ? { ...it, status, error } : it)),
            }
          : prev,
      );
    };

    const advanceCompleted = (itemId: string) => {
      completedOps += 1;
      const pct = Math.round((completedOps / totalOps) * 100);
      setUploadProgress(pct);
      setMediaSaveDialog((prev) =>
        prev
          ? {
              ...prev,
              completed: completedOps,
              percent: pct,
              items: prev.items.map((it) => (it.id === itemId ? { ...it, status: 'done' } : it)),
            }
          : prev,
      );
    };

    // 1. Replacements
    for (const rep of replacements) {
      if (mediaCancelRequestedRef.current) break;
      const existing = editingBrandMedia.find((m) => m.id === rep.mediaId);
      if (!existing || existing.brandId !== targetBrandId) continue;
      try {
        updateItemStatus(rep.mediaId, rep.needsTranscode ? 'converting' : 'uploading');
        setMediaSaveDialog((prev) =>
          prev
            ? {
                ...prev,
                currentFile: existing.title,
                stage: rep.needsTranscode ? 'Converting…' : 'Uploading…',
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
          onStageChange: (stage) => {
            setUploadStatusText(stage);
            setMediaSaveDialog((prev) => (prev ? { ...prev, stage } : prev));
          },
          onProgress: (p) => {
            const overall = Math.round(((completedOps + p / 100) / totalOps) * 100);
            setUploadProgress(overall);
            setMediaSaveDialog((prev) => (prev ? { ...prev, percent: overall } : prev));
          },
        });
        updateItemStatus(rep.mediaId, 'saving');
        setMediaSaveDialog((prev) => (prev ? { ...prev, stage: 'Saving…' } : prev));
        const updatePayload: Record<string, unknown> = {
          brandId: existing.brandId,
          type: existing.type,
          title: rep.title,
          mimeType: uploaded.mimeType,
          sizeBytes: uploaded.sizeBytes,
          storageProvider: uploaded.storageProvider,
          storagePath: uploaded.storagePath,
          sortOrder: draftSnapshot.orderOverrides[rep.mediaId] ?? existing.sortOrder,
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
          await deleteBrandMediaBlob(existing).catch(() => {});
        }
        invalidateBrandMediaCache(rep.mediaId);
        setMediaDraft((prev) => {
          const nextRep = { ...prev.replacements };
          delete nextRep[rep.mediaId];
          return { ...prev, replacements: nextRep };
        });
        advanceCompleted(rep.mediaId);
      } catch (err) {
        anyFailed = true;
        updateItemStatus(rep.mediaId, 'error', toFriendlyMediaError(err, 'Upload failed. Please try again.'));
      }
    }

    // 1b. Renames (metadata-only — zero B2 re-upload)
    for (const [renameId, nextTitle] of renames) {
      if (mediaCancelRequestedRef.current) break;
      const existing = editingBrandMedia.find((m) => m.id === renameId);
      if (!existing || existing.brandId !== targetBrandId) continue;
      const trimmedTitle = nextTitle.trim().slice(0, 120);
      if (!trimmedTitle) continue;
      const trackerId = `ren_${renameId}`;
      try {
        updateItemStatus(trackerId, 'saving');
        setMediaSaveDialog((prev) =>
          prev ? { ...prev, currentFile: trimmedTitle, stage: 'Saving…', percent: null } : prev,
        );
        await updateDoc(doc(db, 'brandMedia', renameId), {
          title: trimmedTitle,
          updatedAt: serverTimestamp(),
        });
        setMediaDraft((prev) => {
          const nextRen = { ...prev.renames };
          delete nextRen[renameId];
          return { ...prev, renames: nextRen };
        });
        advanceCompleted(trackerId);
      } catch (err) {
        anyFailed = true;
        updateItemStatus(trackerId, 'error', toFriendlyMediaError(err, 'Save failed. Please try again.'));
      }
    }

    // 1c. Reordering (metadata-only)
    for (const [orderId, nextOrder] of orderUpdates) {
      if (mediaCancelRequestedRef.current) break;
      const existing = editingBrandMedia.find((m) => m.id === orderId);
      if (!existing || existing.brandId !== targetBrandId) continue;
      const trackerId = `ord_${orderId}`;
      try {
        updateItemStatus(trackerId, 'saving');
        setMediaSaveDialog((prev) =>
          prev ? { ...prev, currentFile: existing.title, stage: 'Saving…', percent: null } : prev,
        );
        await updateDoc(doc(db, 'brandMedia', orderId), {
          sortOrder: nextOrder,
          updatedAt: serverTimestamp(),
        });
        setMediaDraft((prev) => {
          const nextOrd = { ...prev.orderOverrides };
          delete nextOrd[orderId];
          return { ...prev, orderOverrides: nextOrd };
        });
        advanceCompleted(trackerId);
      } catch (err) {
        anyFailed = true;
        updateItemStatus(trackerId, 'error', toFriendlyMediaError(err, 'Save failed. Please try again.'));
      }
    }

    // 2. Additions
    let nextSortOrder =
      editingBrandMedia.reduce((max, item) => Math.max(max, item.sortOrder), 0) + 1;
    for (const add of additions) {
      if (mediaCancelRequestedRef.current) break;
      try {
        updateItemStatus(add.tempId, add.needsTranscode ? 'converting' : 'uploading');
        setMediaSaveDialog((prev) =>
          prev
            ? {
                ...prev,
                currentFile: add.title,
                stage: add.needsTranscode ? 'Converting…' : 'Uploading…',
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
          onStageChange: (stage) => {
            setUploadStatusText(stage);
            setMediaSaveDialog((prev) => (prev ? { ...prev, stage } : prev));
          },
          onProgress: (p) => {
            const overall = Math.round(((completedOps + p / 100) / totalOps) * 100);
            setUploadProgress(overall);
            setMediaSaveDialog((prev) => (prev ? { ...prev, percent: overall } : prev));
          },
        });
        updateItemStatus(add.tempId, 'saving');
        setMediaSaveDialog((prev) => (prev ? { ...prev, stage: 'Saving…' } : prev));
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
        advanceCompleted(add.tempId);
      } catch (err) {
        anyFailed = true;
        updateItemStatus(add.tempId, 'error', toFriendlyMediaError(err, 'Upload failed. Please try again.'));
      }
    }

    // 3. Permanent Deletions — Delete B2 object FIRST while Firestore doc still exists
    //    so Worker can resolve storagePath, then delete Firestore metadata & invalidate cache.
    for (const removeId of removedIds) {
      if (mediaCancelRequestedRef.current) break;
      const existing = editingBrandMedia.find((m) => m.id === removeId);
      if (!existing || existing.brandId !== targetBrandId) {
        setMediaDraft((prev) => ({
          ...prev,
          removedIds: prev.removedIds.filter((id) => id !== removeId),
        }));
        advanceCompleted(`del_${removeId}`);
        continue;
      }
      const trackerId = `del_${removeId}`;
      try {
        updateItemStatus(trackerId, 'deleting');
        setMediaSaveDialog((prev) =>
          prev ? { ...prev, currentFile: existing.title, stage: 'Deleting…', percent: null } : prev,
        );
        await deleteBrandMediaBlob(existing);
        await deleteDoc(doc(db, 'brandMedia', removeId));
        invalidateBrandMediaCache(removeId);
        setMediaDraft((prev) => ({
          ...prev,
          removedIds: prev.removedIds.filter((id) => id !== removeId),
        }));
        advanceCompleted(trackerId);
      } catch (err) {
        anyFailed = true;
        updateItemStatus(trackerId, 'error', toFriendlyMediaError(err, 'Delete failed. Please try again.'));
      }
    }

    setUploadProgress(null);
    setUploadStatusText(null);

    if (!anyFailed && !mediaCancelRequestedRef.current) {
      setMediaSaveDialog(null);
      return true;
    }

    setMediaSaveDialog((prev) =>
      prev
        ? {
            ...prev,
            running: false,
            stage: mediaCancelRequestedRef.current ? 'Cancelled' : 'Failed',
          }
        : prev,
    );
    return false;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || saving) return;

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

    const ok = await confirm({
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
    });
    if (!ok) return;

    setSaving(true);
    setFormError(null);
    setFormSavedNotice(null);

    const scrollContainer = formRef.current?.closest('.overflow-y-auto') as HTMLElement | null;
    const savedScrollTop = scrollContainer ? scrollContainer.scrollTop : 0;
    const savedWindowY = typeof window !== 'undefined' ? window.scrollY : 0;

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

      const hasMediaOps =
        mediaDraft.additions.length > 0 ||
        Object.keys(mediaDraft.replacements).length > 0 ||
        Object.keys(mediaDraft.renames).length > 0 ||
        Object.keys(mediaDraft.orderOverrides).length > 0 ||
        mediaDraft.removedIds.length > 0;

      if (hasMediaOps && targetBrandId) {
        const allMediaSucceeded = await runMediaOperations(targetBrandId, trimmedName, mediaDraft);
        if (!allMediaSucceeded) {
          // Transition new brand into Edit mode so partial media progress is preserved
          if (!editingId) {
            setShowAddForm(false);
            setEditingId(targetBrandId);
          }
          return;
        }
      }

      // Preserve Edit Brand page and exact scroll position after saving media or editing an existing brand
      if (editingId || hasMediaOps) {
        if (!editingId && targetBrandId) {
          setShowAddForm(false);
          setEditingId(targetBrandId);
        }
        setFormSavedNotice('Saved');
        window.setTimeout(() => setFormSavedNotice(null), 3000);
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => {
            if (scrollContainer) scrollContainer.scrollTop = savedScrollTop;
            if (typeof window !== 'undefined' && savedWindowY > 0) {
              window.scrollTo(0, savedWindowY);
            }
          });
        }
      } else {
        await closeForm(true);
      }
    } catch (err) {
      setFormError(toFriendlyMediaError(err, 'Failed to save changes. Please try again.'));
    } finally {
      setSaving(false);
      setUploadProgress(null);
      setUploadStatusText(null);
    }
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
          ref={formRef}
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

          {formSavedNotice && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {formSavedNotice}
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

      {mediaSaveDialog?.open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[120] bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Saving brand media"
          >
            <div className="w-full max-w-lg max-h-[90dvh] overflow-y-auto bg-[var(--lc-surface)] border border-[var(--lc-border-strong)] rounded-2xl p-5 shadow-2xl space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-display text-base font-bold text-[var(--lc-text)]">
                    Saving Brand Media
                  </h3>
                  <p className="text-xs text-[var(--lc-text-muted)] mt-0.5 truncate">
                    {mediaSaveDialog.brandName} · {mediaSaveDialog.completed} / {mediaSaveDialog.total}
                  </p>
                </div>
                <span className="text-xs font-mono-tabular font-bold text-[var(--lc-accent-text)] shrink-0">
                  {mediaSaveDialog.percent !== null ? `${mediaSaveDialog.percent}%` : ''}
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-xs text-[var(--lc-text)] font-medium min-w-0">
                  {mediaSaveDialog.running && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--lc-accent-text)] shrink-0" />
                  )}
                  <span className="truncate">
                    {mediaSaveDialog.stage}
                    {mediaSaveDialog.currentFile ? ` ${mediaSaveDialog.currentFile}` : ''}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[var(--lc-header)] overflow-hidden">
                  {mediaSaveDialog.percent === null && mediaSaveDialog.running ? (
                    <div className="h-full w-1/2 bg-[var(--lc-accent)] animate-pulse rounded-full" />
                  ) : (
                    <div
                      className="h-full bg-[var(--lc-accent)] transition-all duration-150"
                      style={{
                        width: `${Math.min(100, Math.max(4, mediaSaveDialog.percent ?? 0))}%`,
                      }}
                    />
                  )}
                </div>
              </div>

              <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                {mediaSaveDialog.items.map((it, idx) => (
                  <div
                    key={it.id}
                    className="px-2.5 py-2 rounded-lg bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[var(--lc-text)] font-medium">
                        {idx + 1}. {it.name}
                      </span>
                      <span
                        className={`text-[10px] font-semibold shrink-0 uppercase ${
                          it.status === 'error'
                            ? 'text-red-600 dark:text-red-300'
                            : it.status === 'done'
                              ? 'text-emerald-600 dark:text-emerald-300'
                              : 'text-[var(--lc-text-subtle)]'
                        }`}
                      >
                        {it.status === 'done'
                          ? 'Saved'
                          : it.status === 'error'
                            ? 'Failed'
                            : it.status}
                      </span>
                    </div>
                    {it.error && (
                      <div className="flex items-start gap-1.5 text-[11px] text-[var(--lc-danger-text)]">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{it.error}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                {mediaSaveDialog.running ? (
                  <button
                    type="button"
                    onClick={() => {
                      mediaCancelRequestedRef.current = true;
                      void cancelAndroidVideoTranscode();
                    }}
                    className="px-3.5 py-2 text-xs font-semibold text-[var(--lc-text)] bg-[var(--lc-surface-alt)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] rounded-lg"
                  >
                    Cancel
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setMediaSaveDialog(null)}
                      className="px-3.5 py-2 text-xs font-semibold text-[var(--lc-text)] bg-[var(--lc-surface-alt)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border-strong)] rounded-lg"
                    >
                      Close
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSaving(true);
                        void runMediaOperations(
                          mediaSaveDialog.brandId,
                          mediaSaveDialog.brandName,
                          mediaDraft,
                        ).finally(() => setSaving(false));
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] rounded-lg"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Retry
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
