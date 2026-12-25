import {
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Image as ImageIcon,
  Maximize2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmationContext';
import { db } from '../lib/firebase';
import type { BenefitImage } from '../types/lenschoose';
import { FullscreenImageViewer } from './FullscreenImageViewer';

interface BenefitsGalleryProps {
  category: 'coating' | 'design';
  registerBackHandler?: (handler: (() => Promise<boolean>) | null) => void;
}

async function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 900;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Unable to process image canvas.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.8);
        if (compressed.length > 340000) {
          resolve(canvas.toDataURL('image/jpeg', 0.55));
        } else {
          resolve(compressed);
        }
      };
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

function BenefitCardImage({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="w-full h-full bg-[var(--lc-input)] flex flex-col items-center justify-center p-6 text-center">
        <ImageIcon className="w-8 h-8 text-[var(--lc-accent-text)] mb-2" />
        <span className="text-xs font-medium text-[var(--lc-text-muted)]">
          {src ? alt : 'No image uploaded'}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-full h-full object-cover"
    />
  );
}

export function BenefitsGallery({ category, registerBackHandler }: BenefitsGalleryProps) {
  const { user, benefits, effectiveRole, dataLoading } = useAuth();
  const { confirm, confirmAsync } = useConfirm();
  const [showForm, setShowForm] = useState(false);
  const [editingItem, setEditingItem] = useState<BenefitImage | null>(null);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [fullscreenImage, setFullscreenImage] = useState<{
    title: string;
    subtitle: string;
    imageUrl: string;
  } | null>(null);

  useEffect(() => {
    if (!registerBackHandler) return;
    registerBackHandler(async () => {
      if (fullscreenImage) {
        setFullscreenImage(null);
        return true;
      }
      if (showForm) {
        setShowForm(false);
        return true;
      }
      return false;
    });
    return () => registerBackHandler(null);
  });
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!fullscreenImage) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFullscreenImage(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [fullscreenImage]);

  const items = useMemo(
    () =>
      benefits.filter(
        (b) => b.category === category && (effectiveRole === 'admin' || b.isActive),
      ),
    [benefits, category, effectiveRole],
  );

  const heading = category === 'coating' ? 'Coating Benefits' : 'Design Benefits';
  const description =
    category === 'coating'
      ? 'Visual reference gallery covering ARC, Blucut, UV400, and Photochromic lens coatings.'
      : 'Optical design gallery comparing aspheric profiles, high-index thinness, and progressive corridors.';

  const resetFileInput = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const openAdd = () => {
    setEditingItem(null);
    setTitle('');
    setSubtitle('');
    setImageUrl('');
    setIsActive(true);
    setFormError(null);
    resetFileInput();
    setShowForm(true);
  };

  const openEdit = (item: BenefitImage) => {
    setEditingItem(item);
    setTitle(item.title);
    setSubtitle(item.subtitle);
    setImageUrl(item.imageUrl);
    setIsActive(item.isActive);
    setFormError(null);
    resetFileInput();
    setShowForm(true);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError(null);
    try {
      const dataUrl = await compressImageFile(file);
      if (dataUrl.length > 350000) {
        setFormError('Compressed image is still too large. Please select a smaller image.');
        return;
      }
      setImageUrl(dataUrl);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to process uploaded image.');
    } finally {
      resetFileInput();
    }
  };

  const handleRemoveFormImage = () => {
    setImageUrl('');
    setFormError(null);
    resetFileInput();
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const trimmedTitle = title.trim();
    const trimmedSub = subtitle.trim();
    const trimmedUrl = imageUrl.trim();

    if (!trimmedTitle || trimmedTitle.length > 100) {
      setFormError('Title is required (max 100 characters).');
      return;
    }

    await confirmAsync({
      title: editingItem ? 'Save Benefit Changes?' : 'Add Benefit Image?',
      message: editingItem
        ? 'Are you sure you want to save these changes to this benefit item?'
        : 'Add this new benefit item to the gallery?',
      details: [{ label: 'Title', value: trimmedTitle }],
      confirmLabel: editingItem ? 'Save Changes' : 'Add Benefit',
      icon: 'save',
      onConfirm: async () => {
        setSaving(true);
        setFormError(null);
        try {
          if (editingItem) {
            await updateDoc(doc(db, 'benefitImages', editingItem.id), {
              category,
              title: trimmedTitle,
              subtitle: trimmedSub.slice(0, 240),
              imageUrl: trimmedUrl,
              sortOrder: editingItem.sortOrder ?? 0,
              isActive,
              updatedAt: serverTimestamp(),
            });
          } else {
            const ref = doc(collection(db, 'benefitImages'));
            await setDoc(ref, {
              category,
              title: trimmedTitle,
              subtitle: trimmedSub.slice(0, 240),
              imageUrl: trimmedUrl,
              sortOrder: 0,
              isActive,
              createdBy: user.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          setShowForm(false);
          setEditingItem(null);
          resetFileInput();
        } finally {
          setSaving(false);
        }
      },
    });
  };

  const handleRemoveCardImage = async (item: BenefitImage) => {
    await confirmAsync({
      title: 'Remove Image?',
      message: 'Are you sure you want to remove the image from this benefit card?',
      details: [{ label: 'Title', value: item.title }],
      confirmLabel: 'Remove Image',
      variant: 'danger',
      icon: 'delete',
      onConfirm: async () => {
        await updateDoc(doc(db, 'benefitImages', item.id), {
          category: item.category,
          title: item.title,
          subtitle: item.subtitle,
          imageUrl: '',
          sortOrder: item.sortOrder ?? 0,
          isActive: item.isActive,
          updatedAt: serverTimestamp(),
        });
      },
    });
  };

  const handleReuploadCardImage = async (
    item: BenefitImage,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const ok = await confirm({
      title: 'Replace Benefit Image?',
      message: 'Are you sure you want to replace the current image with the selected file?',
      details: [{ label: 'Title', value: item.title }],
      confirmLabel: 'Replace',
      icon: 'edit',
    });
    if (!ok) return;
    const dataUrl = await compressImageFile(file);
    if (dataUrl.length > 350000) {
      setFormError('Compressed image is still too large. Please select a smaller image.');
      return;
    }
    await updateDoc(doc(db, 'benefitImages', item.id), {
      category: item.category,
      title: item.title,
      subtitle: item.subtitle,
      imageUrl: dataUrl,
      sortOrder: item.sortOrder ?? 0,
      isActive: item.isActive,
      updatedAt: serverTimestamp(),
    });
  };

  const handleDelete = async (id: string, itemTitle?: string) => {
    await confirmAsync({
      title: 'Delete Benefit Item?',
      message: 'Are you sure you want to delete this benefit item? This action cannot be undone.',
      details: itemTitle ? [{ label: 'Title', value: itemTitle }] : undefined,
      confirmLabel: 'Delete',
      variant: 'danger',
      icon: 'delete',
      onConfirm: async () => {
        await deleteDoc(doc(db, 'benefitImages', id));
      },
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--lc-text)]">
            {heading}
          </h1>
        </div>

        {effectiveRole === 'admin' && (
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add {category === 'coating' ? 'Coating' : 'Design'} Image
          </button>
        )}
      </div>

      {showForm && effectiveRole === 'admin' && (
        <form
          onSubmit={(e) => void handleSave(e)}
          className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-[var(--lc-text)]">
              {editingItem ? `Edit ${heading} Item` : `Add ${heading} Item`}
            </h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="p-1.5 rounded-lg text-[var(--lc-text-muted)] hover:bg-[var(--lc-hover)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {formError && (
            <div className="p-3 rounded-lg bg-[var(--lc-danger-bg)] border border-[var(--lc-danger-border)] text-xs text-[var(--lc-danger-text)]">
              {formError}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[var(--lc-text-muted)] mb-1.5">
              Title
            </label>
            <input
              type="text"
              required
              maxLength={100}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm text-[var(--lc-text)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--lc-text-muted)] mb-1.5">
              Description
            </label>
            <input
              type="text"
              maxLength={240}
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm text-[var(--lc-text)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
            />
          </div>

          {/* Image Preview + Upload / Remove / Reupload Controls */}
          <div className="space-y-3">
            <label className="block text-xs font-semibold text-[var(--lc-text-muted)]">
              Image
            </label>

            {imageUrl ? (
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)]">
                <button
                  type="button"
                  onClick={() =>
                    setFullscreenImage({
                      title: title || 'Image Preview',
                      subtitle,
                      imageUrl,
                    })
                  }
                  aria-label="View full screen preview"
                  className="group relative w-36 h-24 rounded-md overflow-hidden border border-[var(--lc-border)] shrink-0 cursor-zoom-in focus-visible:outline-2 focus-visible:outline-[var(--lc-accent)]"
                >
                  <BenefitCardImage src={imageUrl} alt={title || 'Preview'} />
                  <span className="absolute right-1.5 bottom-1.5 p-1 rounded bg-black/75 text-white opacity-85 group-hover:opacity-100 transition-opacity">
                    <Maximize2 className="w-3.5 h-3.5" />
                  </span>
                </button>
                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-soft-bg)] hover:bg-[var(--lc-soft-hover)] text-xs font-semibold text-[var(--lc-soft-text)] cursor-pointer">
                    <RefreshCw className="w-3.5 h-3.5" />
                    Reupload Image
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => void handleFileUpload(e)}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleRemoveFormImage}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[var(--lc-danger-border)] bg-[var(--lc-danger-bg)] hover:opacity-90 text-xs font-semibold text-[var(--lc-danger-text)]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove Image
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                <div>
                  <label className="block text-xs font-medium text-[var(--lc-text-subtle)] mb-1.5">
                    Image URL
                  </label>
                  <input
                    type="text"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="/src/assets/images/... or https://..."
                    className="w-full h-10 px-3 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-input)] text-sm text-[var(--lc-text)] placeholder:text-[var(--lc-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
                  />
                </div>

                <div>
                  <label className="inline-flex items-center gap-2 px-4 h-10 rounded-lg border border-[var(--lc-border-strong)] bg-[var(--lc-soft-bg)] hover:bg-[var(--lc-soft-hover)] text-xs font-semibold text-[var(--lc-soft-text)] cursor-pointer">
                    <Upload className="w-4 h-4" />
                    Upload Image File
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => void handleFileUpload(e)}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>

          <label className="inline-flex items-center gap-2 text-sm text-[var(--lc-text)] cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="w-4 h-4 rounded border-[var(--lc-border-strong)] bg-[var(--lc-input)] accent-[var(--lc-accent)]"
            />
            <span>Visible to Users</span>
          </label>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-[var(--lc-border)]">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 text-xs font-semibold text-[var(--lc-text)] bg-[var(--lc-surface-alt)] hover:bg-[var(--lc-hover)] border border-[var(--lc-border)] rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-xs font-semibold text-white bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] rounded-lg"
            >
              {saving ? 'Saving...' : 'Save'}
            </button>
          </div>
        </form>
      )}

      {dataLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 animate-pulse">
          <div className="h-72 bg-[var(--lc-header)] rounded-xl" />
          <div className="h-72 bg-[var(--lc-header)] rounded-xl" />
        </div>
      ) : items.length === 0 ? (
        <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-xl p-10 text-center text-sm text-[var(--lc-text-subtle)]">
          No {heading.toLowerCase()} images available yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {items.map((item) => (
            <article
              key={item.id}
              className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-xl overflow-hidden flex flex-col"
            >
              <div className="aspect-[4/3] bg-[var(--lc-input)] overflow-hidden relative">
                {item.imageUrl ? (
                  <button
                    type="button"
                    onClick={() =>
                      setFullscreenImage({
                        title: item.title,
                        subtitle: item.subtitle,
                        imageUrl: item.imageUrl,
                      })
                    }
                    aria-label={`View ${item.title} in full screen`}
                    className="group relative w-full h-full block cursor-zoom-in focus-visible:outline-2 focus-visible:outline-[var(--lc-accent)]"
                  >
                    <BenefitCardImage src={item.imageUrl} alt={item.title} />
                    <span className="absolute right-3 bottom-3 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-950/80 border border-slate-700 text-xs font-medium text-white opacity-90 group-hover:opacity-100 transition-opacity">
                      <Maximize2 className="w-3.5 h-3.5" />
                      Full Screen
                    </span>
                  </button>
                ) : (
                  <BenefitCardImage src={item.imageUrl} alt={item.title} />
                )}
              </div>
              <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-lg font-semibold text-[var(--lc-text)]">
                      {item.title}
                    </h2>
                    {effectiveRole === 'admin' && (
                      <span
                        className={`text-xs font-medium ${
                          item.isActive
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {item.isActive ? 'Active' : 'Hidden'}
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-sm text-[var(--lc-text-muted)] leading-relaxed">
                    {item.subtitle}
                  </p>
                </div>

                {effectiveRole === 'admin' && (
                  <div className="pt-3 border-t border-[var(--lc-border)] flex flex-wrap items-center justify-end gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--lc-soft-text)] hover:bg-[var(--lc-soft-bg)] rounded-lg cursor-pointer">
                      <RefreshCw className="w-3.5 h-3.5" />
                      {item.imageUrl ? 'Reupload Image' : 'Upload Image'}
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => void handleReuploadCardImage(item, e)}
                        className="hidden"
                      />
                    </label>
                    {item.imageUrl && (
                      <button
                        type="button"
                        onClick={() => void handleRemoveCardImage(item)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-200 hover:bg-[var(--lc-warn-bg)] rounded-lg"
                      >
                        <X className="w-3.5 h-3.5" />
                        Remove Image
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEdit(item)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--lc-text-muted)] hover:bg-[var(--lc-hover)] rounded-lg"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(item.id, item.title)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-600 dark:text-red-300 hover:bg-[var(--lc-danger-bg)] rounded-lg"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {fullscreenImage && (
        <FullscreenImageViewer
          title={fullscreenImage.title}
          subtitle={fullscreenImage.subtitle}
          imageUrl={fullscreenImage.imageUrl}
          onClose={() => setFullscreenImage(null)}
        />
      )}
    </div>
  );
}
