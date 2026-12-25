import {
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowLeft,
  ChevronRight,
  Edit2,
  GripVertical,
  Layers,
  Lock,
  MoreVertical,
  Plus,
  Power,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmationContext';
import { useVerticalDragReorder } from '../hooks/useVerticalDragReorder';
import { db } from '../lib/firebase';
import {
  type CoatingCategory,
  type CoatingVariation,
  DEFAULT_COATING_CATEGORY_IDS,
  formatCurrency,
  isCategoryManualPricingAllowed,
  sortCoatingCategories,
  sortCoatingVariations,
} from '../types/lenschoose';

interface ManageCoatingVariationsPageProps {
  onBack: () => void;
  registerBackHandler?: (handler: (() => Promise<boolean>) | null) => void;
}

export function ManageCoatingVariationsPage({
  onBack,
  registerBackHandler,
}: ManageCoatingVariationsPageProps) {
  const {
    user,
    isActualAdmin,
    effectiveRole,
    brands,
    coatingCategories,
    coatingVariations,
    mutateCoatingCategoriesLocal,
    mutateCoatingVariationsLocal,
  } = useAuth();
  const { confirm, confirmAsync } = useConfirm();

  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Category modal/form state
  const [categoryFormOpen, setCategoryFormOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<CoatingCategory | null>(null);
  const [catTitle, setCatTitle] = useState('');
  const [catActive, setCatActive] = useState(true);
  const [catAllowManual, setCatAllowManual] = useState(false);
  const [catError, setCatError] = useState<string | null>(null);

  // Variation form state
  const [variationFormOpen, setVariationFormOpen] = useState(false);
  const [editingVariation, setEditingVariation] = useState<CoatingVariation | null>(null);
  const [varTitle, setVarTitle] = useState('');
  const [varPrice, setVarPrice] = useState('');
  const [varAllBrands, setVarAllBrands] = useState(true);
  const [varBrandIds, setVarBrandIds] = useState<string[]>([]);
  const [varOverrides, setVarOverrides] = useState<Record<string, string>>({});
  const [varActive, setVarActive] = useState(true);
  const [varError, setVarError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyLockRef = useRef(false);

  const isAdmin = isActualAdmin && effectiveRole === 'admin';

  const sortedCategories = useMemo(
    () => sortCoatingCategories(coatingCategories),
    [coatingCategories],
  );

  const filteredCategories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sortedCategories;
    return sortedCategories.filter((c) => c.title.toLowerCase().includes(q));
  }, [sortedCategories, searchQuery]);

  const defaultCategories = useMemo(
    () => filteredCategories.filter((c) => DEFAULT_COATING_CATEGORY_IDS.has(c.id)),
    [filteredCategories],
  );

  const customCategories = useMemo(
    () => filteredCategories.filter((c) => !DEFAULT_COATING_CATEGORY_IDS.has(c.id)),
    [filteredCategories],
  );

  const selectedCategory = useMemo(
    () => sortedCategories.find((c) => c.id === selectedCategoryId) ?? null,
    [sortedCategories, selectedCategoryId],
  );

  const categoryVariations = useMemo(() => {
    if (!selectedCategoryId) return [];
    return sortCoatingVariations(
      coatingVariations.filter((v) => v.categoryId === selectedCategoryId),
    );
  }, [coatingVariations, selectedCategoryId]);

  const brandNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of brands) {
      map.set(b.id, b.name);
    }
    return map;
  }, [brands]);

  const variationFormDirty = useMemo(() => {
    if (!variationFormOpen) return false;
    if (!editingVariation) {
      const hasOverride = Object.values(varOverrides).some((v) => v.trim() !== '');
      return Boolean(varTitle.trim() || varPrice.trim() || varBrandIds.length > 0 || hasOverride);
    }
    return (
      varTitle.trim() !== editingVariation.title ||
      Number(varPrice) !== editingVariation.price ||
      varAllBrands !== editingVariation.appliesToAllBrands ||
      varActive !== editingVariation.isActive ||
      JSON.stringify([...varBrandIds].sort()) !== JSON.stringify([...editingVariation.brandIds].sort())
    );
  }, [
    variationFormOpen,
    editingVariation,
    varTitle,
    varPrice,
    varAllBrands,
    varActive,
    varBrandIds,
    varOverrides,
  ]);

  const closeVariationForm = useCallback(async (): Promise<boolean> => {
    if (variationFormDirty) {
      const ok = await confirm({
        title: 'Discard Variation Changes?',
        message: 'You have unsaved changes in this coating variation. Discard them?',
        confirmLabel: 'Discard',
        variant: 'danger',
        icon: 'warning',
      });
      if (!ok) return false;
    }
    setVariationFormOpen(false);
    setEditingVariation(null);
    setVarError(null);
    return true;
  }, [variationFormDirty, confirm]);

  // Close open three-dot menu on outside click
  useEffect(() => {
    if (!openMenuId) return;
    const handleDocClick = () => setOpenMenuId(null);
    window.addEventListener('click', handleDocClick);
    return () => window.removeEventListener('click', handleDocClick);
  }, [openMenuId]);

  useEffect(() => {
    if (!registerBackHandler) return;
    registerBackHandler(async () => {
      if (variationFormOpen) {
        await closeVariationForm();
        return true;
      }
      if (categoryFormOpen) {
        setCategoryFormOpen(false);
        setEditingCategory(null);
        return true;
      }
      if (selectedCategoryId) {
        setSelectedCategoryId(null);
        return true;
      }
      return false;
    });
    return () => registerBackHandler(null);
  }, [
    registerBackHandler,
    variationFormOpen,
    categoryFormOpen,
    selectedCategoryId,
    closeVariationForm,
  ]);

  const acquireLock = useCallback((): boolean => {
    if (busyLockRef.current || busy) return false;
    busyLockRef.current = true;
    setBusy(true);
    return true;
  }, [busy]);

  const releaseLock = useCallback(() => {
    busyLockRef.current = false;
    setBusy(false);
  }, []);

  const persistCategoryOrder = useCallback(
    async (reorderedSubset: CoatingCategory[]) => {
      if (!user || !acquireLock()) return;
      setActionFeedback(null);
      try {
        // Merge reordered subset back into full sortedCategories preserving non-filtered items
        const subsetIds = new Set(reorderedSubset.map((c) => c.id));
        const fullOrdered: CoatingCategory[] = [];
        let subIdx = 0;
        for (const cat of sortedCategories) {
          if (subsetIds.has(cat.id)) {
            fullOrdered.push(reorderedSubset[subIdx++]);
          } else {
            fullOrdered.push(cat);
          }
        }
        const batch = writeBatch(db);
        const now = serverTimestamp();
        fullOrdered.forEach((cat, idx) => {
          batch.set(
            doc(db, 'coatingCategories', cat.id),
            {
              title: cat.title,
              legacyKey: cat.legacyKey ?? null,
              sortOrder: idx + 1,
              isActive: cat.isActive,
              allowManualPricing: isCategoryManualPricingAllowed(cat),
              createdBy: cat.createdBy || user.uid,
              createdAt: cat.createdAt ?? now,
              updatedAt: now,
            },
            { merge: true },
          );
        });
        await batch.commit();
        setActionFeedback({ type: 'success', text: 'Category order updated.' });
      } catch (err) {
        setActionFeedback({
          type: 'error',
          text: err instanceof Error ? err.message : 'Failed to save category order.',
        });
      } finally {
        releaseLock();
      }
    },
    [user, acquireLock, releaseLock, sortedCategories],
  );

  const handleReorderCategories = useCallback(
    (fromIdx: number, toIdx: number) => {
      if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || toIdx >= filteredCategories.length) {
        return;
      }
      const next = [...filteredCategories];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      void persistCategoryOrder(next);
    },
    [filteredCategories, persistCategoryOrder],
  );

  const handleReorderDefaultCategories = useCallback(
    (fromIdx: number, toIdx: number) => {
      if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || toIdx >= defaultCategories.length) {
        return;
      }
      const nextDefaults = [...defaultCategories];
      const [moved] = nextDefaults.splice(fromIdx, 1);
      nextDefaults.splice(toIdx, 0, moved);
      void persistCategoryOrder([...nextDefaults, ...customCategories]);
    },
    [defaultCategories, customCategories, persistCategoryOrder],
  );

  const handleReorderCustomCategories = useCallback(
    (fromIdx: number, toIdx: number) => {
      if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || toIdx >= customCategories.length) {
        return;
      }
      const nextCustom = [...customCategories];
      const [moved] = nextCustom.splice(fromIdx, 1);
      nextCustom.splice(toIdx, 0, moved);
      void persistCategoryOrder([...defaultCategories, ...nextCustom]);
    },
    [defaultCategories, customCategories, persistCategoryOrder],
  );

  const handleReorderVariations = useCallback(
    async (fromIdx: number, toIdx: number) => {
      if (
        !user ||
        fromIdx === toIdx ||
        fromIdx < 0 ||
        toIdx < 0 ||
        toIdx >= categoryVariations.length ||
        !acquireLock()
      ) {
        return;
      }
      setActionFeedback(null);
      try {
        const next = [...categoryVariations];
        const [moved] = next.splice(fromIdx, 1);
        next.splice(toIdx, 0, moved);
        const batch = writeBatch(db);
        const now = serverTimestamp();
        next.forEach((v, idx) => {
          batch.update(doc(db, 'coatingVariations', v.id), {
            sortOrder: idx + 1,
            updatedAt: now,
          });
        });
        await batch.commit();
        setActionFeedback({ type: 'success', text: 'Variation order updated.' });
      } catch (err) {
        setActionFeedback({
          type: 'error',
          text: err instanceof Error ? err.message : 'Failed to save variation order.',
        });
      } finally {
        releaseLock();
      }
    },
    [user, categoryVariations, acquireLock, releaseLock],
  );

  const defaultDrag = useVerticalDragReorder(
    defaultCategories.length,
    handleReorderDefaultCategories,
    busy || Boolean(searchQuery.trim()),
  );
  const customDrag = useVerticalDragReorder(
    customCategories.length,
    handleReorderCustomCategories,
    busy || Boolean(searchQuery.trim()),
  );
  const variationDrag = useVerticalDragReorder(
    categoryVariations.length,
    (f, t) => void handleReorderVariations(f, t),
    busy,
  );
  // Keep reference to satisfy unused check if search-all drag is needed later
  void handleReorderCategories;

  if (!isAdmin) {
    return (
      <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-8 text-center text-sm text-[var(--lc-text-muted)]">
        Manage Coating Variations is restricted to authorized administrators.
      </div>
    );
  }

  const openAddCategory = () => {
    setEditingCategory(null);
    setCatTitle('');
    setCatActive(true);
    setCatAllowManual(false);
    setCatError(null);
    setCategoryFormOpen(true);
  };

  const openEditCategory = (cat: CoatingCategory) => {
    setEditingCategory(cat);
    setCatTitle(cat.title);
    setCatActive(cat.isActive);
    setCatAllowManual(isCategoryManualPricingAllowed(cat));
    setCatError(null);
    setCategoryFormOpen(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || busyLockRef.current || busy) return;
    setCatError(null);
    const trimmed = catTitle.trim();
    if (!trimmed || trimmed.length > 60) {
      setCatError('Category title is required (max 60 characters).');
      return;
    }
    const duplicate = sortedCategories.some(
      (c) =>
        c.id !== editingCategory?.id &&
        c.title.trim().toLowerCase() === trimmed.toLowerCase(),
    );
    if (duplicate) {
      setCatError('A coating category with this title already exists.');
      return;
    }

    const nextSort =
      editingCategory?.sortOrder ??
      (sortedCategories.length > 0
        ? Math.max(...sortedCategories.map((c) => c.sortOrder)) + 1
        : 1);

    await confirmAsync({
      title: editingCategory ? 'Save Coating Category?' : 'Add Custom Category?',
      message: editingCategory
        ? `Save changes to "${trimmed}"?`
        : `Create new custom coating category "${trimmed}"? Manual pricing defaults to disabled until configured.`,
      confirmLabel: editingCategory ? 'Save Changes' : 'Add Category',
      variant: 'default',
      icon: 'save',
      onConfirm: async () => {
        if (!acquireLock()) return;
        try {
          if (editingCategory) {
            await setDoc(
              doc(db, 'coatingCategories', editingCategory.id),
              {
                title: trimmed,
                legacyKey: editingCategory.legacyKey ?? null,
                sortOrder: nextSort,
                isActive: catActive,
                allowManualPricing: catAllowManual,
                createdBy: editingCategory.createdBy || user.uid,
                createdAt: editingCategory.createdAt ?? serverTimestamp(),
                updatedAt: serverTimestamp(),
              },
              { merge: true },
            );
          } else {
            const slug = trimmed
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '_')
              .replace(/^_+|_+$/g, '')
              .slice(0, 32);
            const newId = `cat_${slug || 'custom'}_${Date.now().toString(36)}`;
            await setDoc(doc(db, 'coatingCategories', newId), {
              title: trimmed,
              legacyKey: null,
              sortOrder: nextSort,
              isActive: catActive,
              allowManualPricing: catAllowManual,
              createdBy: user.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          setCategoryFormOpen(false);
          setEditingCategory(null);
          setActionFeedback({
            type: 'success',
            text: editingCategory ? `Updated "${trimmed}".` : `Created "${trimmed}".`,
          });
        } finally {
          releaseLock();
        }
      },
    });
  };

  const handleToggleCategoryActive = async (cat: CoatingCategory) => {
    if (!user || busyLockRef.current || busy) return;
    const next = !cat.isActive;
    await confirmAsync({
      title: next ? 'Activate Coating Category?' : 'Deactivate Coating Category?',
      message: next
        ? `Activate "${cat.title}" so it appears in staff calculations?`
        : `Deactivate "${cat.title}"? Existing saved quotations keep their snapshot, and new calculations will hide this category.`,
      confirmLabel: next ? 'Activate' : 'Deactivate',
      variant: next ? 'success' : 'warning',
      icon: 'warning',
      onConfirm: async () => {
        if (!acquireLock()) return;
        try {
          await setDoc(
            doc(db, 'coatingCategories', cat.id),
            {
              title: cat.title,
              legacyKey: cat.legacyKey ?? null,
              sortOrder: cat.sortOrder,
              isActive: next,
              allowManualPricing: isCategoryManualPricingAllowed(cat),
              createdBy: cat.createdBy || user.uid,
              createdAt: cat.createdAt ?? serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
            { merge: true },
          );
          setActionFeedback({
            type: 'success',
            text: `"${cat.title}" is now ${next ? 'active' : 'inactive'}.`,
          });
        } finally {
          releaseLock();
        }
      },
    });
  };

  const handleToggleManualPricing = async (cat: CoatingCategory) => {
    if (!user || busyLockRef.current || busy) return;
    const nextManual = !isCategoryManualPricingAllowed(cat);
    if (!acquireLock()) return;
    setActionFeedback(null);
    try {
      await setDoc(
        doc(db, 'coatingCategories', cat.id),
        {
          title: cat.title,
          legacyKey: cat.legacyKey ?? null,
          sortOrder: cat.sortOrder,
          isActive: cat.isActive,
          allowManualPricing: nextManual,
          createdBy: cat.createdBy || user.uid,
          createdAt: cat.createdAt ?? serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      setActionFeedback({
        type: 'success',
        text: `Manual price entry ${nextManual ? 'enabled' : 'disabled'} for "${cat.title}".`,
      });
    } catch (err) {
      setActionFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update manual pricing setting.',
      });
    } finally {
      releaseLock();
    }
  };

  const handleDeleteCategory = async (cat: CoatingCategory) => {
    if (busyLockRef.current || busy) return;
    if (DEFAULT_COATING_CATEGORY_IDS.has(cat.id) || cat.legacyKey) {
      setActionFeedback({
        type: 'error',
        text: `"${cat.title}" is a protected default category and cannot be deleted.`,
      });
      return;
    }

    const linkedVariations = coatingVariations.filter((v) => v.categoryId === cat.id);
    await confirmAsync({
      title: 'Delete Custom Category?',
      message:
        linkedVariations.length > 0
          ? `Permanently delete custom category "${cat.title}" and its ${linkedVariations.length} linked variation(s)? Historical quotations remain intact.`
          : `Permanently delete custom category "${cat.title}"? This action cannot be undone.`,
      confirmLabel: 'Delete',
      variant: 'danger',
      icon: 'delete',
      onConfirm: async () => {
        if (!acquireLock()) return;
        const prevCats = coatingCategories;
        const prevVars = coatingVariations;
        mutateCoatingCategoriesLocal((prev) => prev.filter((c) => c.id !== cat.id));
        mutateCoatingVariationsLocal((prev) => prev.filter((v) => v.categoryId !== cat.id));
        try {
          // Chunk atomic batches at 450 ops to stay safely below Firestore's 500-op batch limit
          const CHUNK_SIZE = 450;
          for (let i = 0; i < linkedVariations.length; i += CHUNK_SIZE) {
            const chunk = linkedVariations.slice(i, i + CHUNK_SIZE);
            const batch = writeBatch(db);
            for (const v of chunk) {
              batch.delete(doc(db, 'coatingVariations', v.id));
            }
            if (i + CHUNK_SIZE >= linkedVariations.length) {
              batch.delete(doc(db, 'coatingCategories', cat.id));
            }
            await batch.commit();
          }
          if (linkedVariations.length === 0) {
            const batch = writeBatch(db);
            batch.delete(doc(db, 'coatingCategories', cat.id));
            await batch.commit();
          }
          if (selectedCategoryId === cat.id) {
            setSelectedCategoryId(null);
          }
          setActionFeedback({
            type: 'success',
            text: `Deleted "${cat.title}"${linkedVariations.length > 0 ? ` and ${linkedVariations.length} variation(s)` : ''}.`,
          });
        } catch (err) {
          mutateCoatingCategoriesLocal(() => prevCats);
          mutateCoatingVariationsLocal(() => prevVars);
          throw err;
        } finally {
          releaseLock();
        }
      },
    });
  };

  const openAddVariation = () => {
    setEditingVariation(null);
    setVarTitle('');
    setVarPrice('');
    setVarAllBrands(true);
    setVarBrandIds([]);
    setVarOverrides({});
    setVarActive(true);
    setVarError(null);
    setVariationFormOpen(true);
  };

  const openEditVariation = (v: CoatingVariation) => {
    setEditingVariation(v);
    setVarTitle(v.title);
    setVarPrice(String(v.price));
    setVarAllBrands(v.appliesToAllBrands);
    setVarBrandIds([...v.brandIds]);
    const ovStrings: Record<string, string> = {};
    if (v.brandPriceOverrides) {
      for (const [k, val] of Object.entries(v.brandPriceOverrides)) {
        ovStrings[k] = String(val);
      }
    }
    setVarOverrides(ovStrings);
    setVarActive(v.isActive);
    setVarError(null);
    setVariationFormOpen(true);
  };

  const toggleBrandSelection = (brandId: string) => {
    setVarBrandIds((prev) =>
      prev.includes(brandId) ? prev.filter((id) => id !== brandId) : [...prev, brandId],
    );
  };

  const handleSaveVariation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedCategory || busyLockRef.current || busy) return;
    setVarError(null);

    const trimmedTitle = varTitle.trim();
    if (!trimmedTitle || trimmedTitle.length > 80) {
      setVarError('Variation name is required (max 80 characters).');
      return;
    }
    const parsedPrice = Number(varPrice);
    if (
      varPrice.trim() === '' ||
      !Number.isFinite(parsedPrice) ||
      parsedPrice < 0 ||
      parsedPrice > 1000000
    ) {
      setVarError('Default price must be a valid non-negative number (0 or greater).');
      return;
    }
    if (!varAllBrands && varBrandIds.length === 0) {
      setVarError('Select at least one brand when "Selected Brands" is chosen.');
      return;
    }

    const duplicate = categoryVariations.some(
      (v) =>
        v.id !== editingVariation?.id &&
        v.title.trim().toLowerCase() === trimmedTitle.toLowerCase(),
    );
    if (duplicate) {
      setVarError(
        `A variation named "${trimmedTitle}" already exists in ${selectedCategory.title}.`,
      );
      return;
    }

    // Allow brand-specific overrides for BOTH All Brands (Case C) and Selected Brands (Case B/C)
    const targetOverrideBrandIds = varAllBrands ? brands.map((b) => b.id) : varBrandIds;
    const cleanOverrides: Record<string, number> = {};
    for (const bid of targetOverrideBrandIds) {
      const raw = (varOverrides[bid] ?? '').trim();
      if (raw !== '') {
        const num = Number(raw);
        if (!Number.isFinite(num) || num < 0 || num > 1000000) {
          setVarError('Brand-specific override prices must be valid non-negative numbers (0 or greater).');
          return;
        }
        cleanOverrides[bid] = Math.round(num * 100) / 100;
      }
    }

    const cleanPrice = Math.round(parsedPrice * 100) / 100;
    const nextSortOrder =
      editingVariation?.sortOrder ??
      (categoryVariations.length > 0
        ? Math.max(...categoryVariations.map((v, i) => v.sortOrder ?? i + 1)) + 1
        : 1);

    await confirmAsync({
      title: editingVariation ? 'Save Variation Changes?' : 'Add Coating Variation?',
      message: editingVariation
        ? `Save updates to "${trimmedTitle}" (${formatCurrency(cleanPrice)})?`
        : `Add "${trimmedTitle}" (${formatCurrency(cleanPrice)}) to ${selectedCategory.title}?`,
      details: [
        { label: 'Category', value: selectedCategory.title },
        { label: 'Default Price', value: formatCurrency(cleanPrice) },
        {
          label: 'Applies To',
          value: varAllBrands ? 'All Brands' : `${varBrandIds.length} Selected Brand(s)`,
        },
        ...(Object.keys(cleanOverrides).length > 0
          ? [{ label: 'Brand Overrides', value: `${Object.keys(cleanOverrides).length} brand(s)` }]
          : []),
      ],
      confirmLabel: 'Save Variation',
      variant: 'default',
      icon: 'save',
      onConfirm: async () => {
        if (!acquireLock()) return;
        const prevVars = coatingVariations;
        const targetRef = editingVariation
          ? doc(db, 'coatingVariations', editingVariation.id)
          : doc(collection(db, 'coatingVariations'));
        const optimisticVar: CoatingVariation = {
          id: targetRef.id,
          categoryId: selectedCategory.id,
          title: trimmedTitle,
          price: cleanPrice,
          sortOrder: nextSortOrder,
          appliesToAllBrands: varAllBrands,
          brandIds: varAllBrands ? [] : varBrandIds,
          brandPriceOverrides: cleanOverrides,
          isActive: varActive,
          createdBy: editingVariation?.createdBy || user.uid,
        };
        mutateCoatingVariationsLocal((prev) =>
          editingVariation
            ? prev.map((item) => (item.id === targetRef.id ? optimisticVar : item))
            : [...prev, optimisticVar],
        );
        try {
          const payload = {
            categoryId: selectedCategory.id,
            title: trimmedTitle,
            price: cleanPrice,
            sortOrder: nextSortOrder,
            appliesToAllBrands: varAllBrands,
            brandIds: varAllBrands ? [] : varBrandIds,
            brandPriceOverrides: cleanOverrides,
            isActive: varActive,
            updatedAt: serverTimestamp(),
          };
          if (editingVariation) {
            await updateDoc(targetRef, payload);
          } else {
            await setDoc(targetRef, {
              ...payload,
              createdBy: user.uid,
              createdAt: serverTimestamp(),
            });
          }
          setVariationFormOpen(false);
          setEditingVariation(null);
          setActionFeedback({
            type: 'success',
            text: editingVariation ? `Updated "${trimmedTitle}".` : `Added "${trimmedTitle}".`,
          });
        } catch (err) {
          mutateCoatingVariationsLocal(() => prevVars);
          throw err;
        } finally {
          releaseLock();
        }
      },
    });
  };

  const handleToggleVariationActive = async (v: CoatingVariation) => {
    if (busyLockRef.current || busy) return;
    const next = !v.isActive;
    await confirmAsync({
      title: next ? 'Activate Variation?' : 'Deactivate Variation?',
      message: next
        ? `Activate "${v.title}" so staff can select it in calculations?`
        : `Deactivate "${v.title}"? Existing saved quotations keep their snapshot, and new calculations will hide it.`,
      confirmLabel: next ? 'Activate' : 'Deactivate',
      variant: next ? 'success' : 'warning',
      icon: 'warning',
      onConfirm: async () => {
        if (!acquireLock()) return;
        const prevVars = coatingVariations;
        mutateCoatingVariationsLocal((prev) =>
          prev.map((item) => (item.id === v.id ? { ...item, isActive: next } : item)),
        );
        try {
          await updateDoc(doc(db, 'coatingVariations', v.id), {
            isActive: next,
            updatedAt: serverTimestamp(),
          });
          setActionFeedback({
            type: 'success',
            text: `"${v.title}" is now ${next ? 'active' : 'inactive'}.`,
          });
        } catch (err) {
          mutateCoatingVariationsLocal(() => prevVars);
          throw err;
        } finally {
          releaseLock();
        }
      },
    });
  };

  const handleDeleteVariation = async (v: CoatingVariation) => {
    if (busyLockRef.current || busy) return;
    await confirmAsync({
      title: 'Delete Variation?',
      message: `Permanently delete "${v.title}"? Historical quotation snapshots remain unaffected.`,
      details: [
        { label: 'Variation', value: v.title },
        { label: 'Default Price', value: formatCurrency(v.price) },
      ],
      confirmLabel: 'Delete',
      variant: 'danger',
      icon: 'delete',
      onConfirm: async () => {
        if (!acquireLock()) return;
        const prevVars = coatingVariations;
        mutateCoatingVariationsLocal((prev) => prev.filter((item) => item.id !== v.id));
        try {
          await deleteDoc(doc(db, 'coatingVariations', v.id));
          setActionFeedback({ type: 'success', text: `Deleted "${v.title}".` });
        } catch (err) {
          mutateCoatingVariationsLocal(() => prevVars);
          throw err;
        } finally {
          releaseLock();
        }
      },
    });
  };

  // --- View 3: Add/Edit Variation Form ---
  if (selectedCategory && variationFormOpen) {
    const overrideCandidates = varAllBrands
      ? brands
      : brands.filter((b) => varBrandIds.includes(b.id));

    return (
      <div className="max-w-2xl mx-auto space-y-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void closeVariationForm()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--lc-border-strong)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] text-xs font-semibold text-[var(--lc-text)] shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <h1 className="font-display text-lg sm:text-xl font-bold text-[var(--lc-text)] break-words">
            {editingVariation
              ? `Edit ${selectedCategory.title} Variation`
              : `Add ${selectedCategory.title} Variation`}
          </h1>
        </div>

        <form
          onSubmit={(e) => void handleSaveVariation(e)}
          className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-5 space-y-4 shadow-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[var(--lc-text-muted)] mb-1">
                Variation Name
              </label>
              <input
                type="text"
                maxLength={80}
                value={varTitle}
                onChange={(e) => setVarTitle(e.target.value)}
                placeholder="e.g. Standard, Crizal Easy, Blue UV"
                className="w-full px-3 py-2 text-sm bg-[var(--lc-input)] border border-[var(--lc-border-strong)] rounded-xl text-[var(--lc-text)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--lc-text-muted)] mb-1">
                Default Price (INR ₹)
              </label>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={varPrice}
                onChange={(e) => setVarPrice(e.target.value)}
                placeholder="e.g. 500 or 0"
                className="w-full px-3 py-2 text-sm font-mono-tabular bg-[var(--lc-input)] border border-[var(--lc-border-strong)] rounded-xl text-[var(--lc-text)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[var(--lc-text-muted)]">
              Brand Availability
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setVarAllBrands(true)}
                className={`px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                  varAllBrands
                    ? 'bg-[var(--lc-accent)] text-white border-[var(--lc-accent)]'
                    : 'bg-[var(--lc-surface-alt)] text-[var(--lc-text)] border-[var(--lc-border-strong)]'
                }`}
              >
                All Brands
              </button>
              <button
                type="button"
                onClick={() => setVarAllBrands(false)}
                className={`px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                  !varAllBrands
                    ? 'bg-[var(--lc-accent)] text-white border-[var(--lc-accent)]'
                    : 'bg-[var(--lc-surface-alt)] text-[var(--lc-text)] border-[var(--lc-border-strong)]'
                }`}
              >
                Selected Brands Only
              </button>
            </div>
          </div>

          {!varAllBrands && (
            <div className="space-y-2 p-3 rounded-xl bg-[var(--lc-surface-alt)] border border-[var(--lc-border)]">
              <div className="text-xs font-semibold text-[var(--lc-text)]">
                Select Applicable Brands
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {brands.map((brand) => {
                  const checked = varBrandIds.includes(brand.id);
                  return (
                    <label
                      key={brand.id}
                      className="flex items-center gap-2 p-2 rounded-lg bg-[var(--lc-surface)] border border-[var(--lc-border)] cursor-pointer text-xs text-[var(--lc-text)]"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleBrandSelection(brand.id)}
                        className="w-4 h-4 rounded accent-[var(--lc-accent)] shrink-0"
                      />
                      <span className="break-words">{brand.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {overrideCandidates.length > 0 && (
            <div className="space-y-2 p-3 rounded-xl bg-[var(--lc-surface-alt)] border border-[var(--lc-border)]">
              <div className="text-xs font-semibold text-[var(--lc-text)]">
                Optional Brand-Specific Price Overrides (INR ₹)
              </div>
              <p className="text-[11px] text-[var(--lc-text-subtle)]">
                Leave blank to use the default price above. Enter 0 or a custom amount to override for a specific brand.
              </p>
              <div className="space-y-2">
                {overrideCandidates.map((brand) => (
                  <div
                    key={brand.id}
                    className="flex items-center justify-between gap-3 p-2 rounded-lg bg-[var(--lc-surface)] border border-[var(--lc-border)]"
                  >
                    <span className="text-xs font-medium text-[var(--lc-text)] break-words">
                      {brand.name}
                    </span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      value={varOverrides[brand.id] ?? ''}
                      onChange={(e) =>
                        setVarOverrides((prev) => ({ ...prev, [brand.id]: e.target.value }))
                      }
                      placeholder={varPrice || 'Default'}
                      className="w-28 shrink-0 px-2.5 py-1.5 text-xs font-mono-tabular bg-[var(--lc-input)] border border-[var(--lc-border-strong)] rounded-lg text-[var(--lc-text)]"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] cursor-pointer">
            <div>
              <div className="text-xs font-semibold text-[var(--lc-text)]">Active Status</div>
              <div className="text-[11px] text-[var(--lc-text-subtle)]">
                Only active variations appear in new staff calculations.
              </div>
            </div>
            <input
              type="checkbox"
              checked={varActive}
              onChange={(e) => setVarActive(e.target.checked)}
              className="w-4 h-4 rounded accent-[var(--lc-accent)]"
            />
          </label>

          {varError && (
            <p role="alert" className="text-xs font-medium text-[var(--lc-danger-text)]">
              {varError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => void closeVariationForm()}
              className="px-4 py-2 rounded-xl border border-[var(--lc-border-strong)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] text-xs font-semibold text-[var(--lc-text)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2 rounded-xl bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] text-xs font-semibold text-white disabled:opacity-50"
            >
              {busy ? 'Saving...' : editingVariation ? 'Save Variation' : 'Add Variation'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  // --- View 2: Category Variations Detail View ---
  if (selectedCategory) {
    const manualAllowed = isCategoryManualPricingAllowed(selectedCategory);
    const isProtected = DEFAULT_COATING_CATEGORY_IDS.has(selectedCategory.id);

    return (
      <div className="max-w-3xl mx-auto space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                setSelectedCategoryId(null);
                setOpenMenuId(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--lc-border-strong)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] text-xs font-semibold text-[var(--lc-text)] shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Categories</span>
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="font-display text-lg sm:text-xl font-bold text-[var(--lc-text)] break-words">
                  {selectedCategory.title}
                </h1>
                {isProtected && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--lc-soft-bg)] text-[var(--lc-soft-text)] border border-[var(--lc-border)]">
                    <Lock className="w-3 h-3" />
                    Default
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--lc-text-subtle)]">
                Drag handles to reorder variations. Changes sync in real time.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={openAddVariation}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] text-xs font-semibold text-white shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Add Variation</span>
          </button>
        </div>

        {/* Per-Category Manual Pricing Control */}
        <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-4 flex items-center justify-between gap-4">
          <div className="flex items-start gap-2.5 min-w-0">
            <SlidersHorizontal className="w-4 h-4 text-[var(--lc-accent-text)] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[var(--lc-text)]">
                Allow Manual Price Entry
              </div>
              <div className="text-[11px] text-[var(--lc-text-subtle)]">
                {categoryVariations.length > 0
                  ? 'Active variations are configured. Calculation screens use configured variations only (manual entry cannot bypass unavailable variations).'
                  : manualAllowed
                    ? 'No variations configured yet. Staff can enter prices manually in calculations.'
                    : 'No variations configured and manual entry disabled. Calculations will show "Not configured".'}
              </div>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 shrink-0 cursor-pointer">
            <input
              type="checkbox"
              checked={manualAllowed}
              disabled={busy}
              onChange={() => void handleToggleManualPricing(selectedCategory)}
              aria-label={`Allow Manual Price Entry for ${selectedCategory.title}`}
              className="w-4 h-4 rounded accent-[var(--lc-accent)]"
            />
          </label>
        </div>

        {actionFeedback && (
          <div
            role={actionFeedback.type === 'error' ? 'alert' : 'status'}
            className={`px-3.5 py-2.5 rounded-xl border text-xs font-medium ${
              actionFeedback.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                : 'bg-[var(--lc-danger-bg)] border-[var(--lc-danger-border)] text-[var(--lc-danger-text)]'
            }`}
          >
            {actionFeedback.text}
          </div>
        )}

        {categoryVariations.length === 0 ? (
          <div className="bg-[var(--lc-surface)] border border-[var(--lc-border)] rounded-2xl p-6 text-center space-y-2">
            <p className="text-sm font-medium text-[var(--lc-text)]">
              No variations configured for {selectedCategory.title} yet.
            </p>
            <p className="text-xs text-[var(--lc-text-muted)]">
              {manualAllowed
                ? 'Staff can enter a manual price until variations are added.'
                : 'Add at least one variation or enable Manual Price Entry above.'}
            </p>
          </div>
        ) : (
          <div
            className="space-y-2"
            data-drag-reordering={variationDrag.isDragging ? 'true' : undefined}
          >
            {categoryVariations.map((v, idx) => {
              const itemProps = variationDrag.getItemProps(idx);
              const isDraggingThis = variationDrag.dragActiveIndex === idx;
              const isOverThis =
                variationDrag.dragOverIndex === idx && variationDrag.dragActiveIndex !== idx;
              const overrideEntries = v.brandPriceOverrides
                ? Object.entries(v.brandPriceOverrides).filter(
                    ([bid, val]) =>
                      typeof val === 'number' &&
                      Number.isFinite(val) &&
                      (v.appliesToAllBrands || v.brandIds.includes(bid)),
                  )
                : [];
              const applicableLabel = v.appliesToAllBrands
                ? 'All Brands'
                : v.brandIds.map((bid) => brandNameById.get(bid) ?? bid).join(', ') ||
                  'No Brands';

              return (
                <div
                  key={v.id}
                  {...itemProps}
                  className={`bg-[var(--lc-surface)] border rounded-xl p-3.5 flex items-start justify-between gap-3 transition-colors ${
                    isDraggingThis
                      ? 'border-[var(--lc-accent)] bg-[var(--lc-soft-bg)] shadow-md'
                      : isOverThis
                        ? 'border-[var(--lc-accent)] border-dashed bg-[var(--lc-hover)]'
                        : 'border-[var(--lc-border)]'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <button
                      type="button"
                      {...variationDrag.getHandleProps(idx, v.title)}
                      disabled={busy}
                      className="touch-none p-1.5 -ml-1 rounded-lg text-[var(--lc-text-subtle)] hover:text-[var(--lc-text)] hover:bg-[var(--lc-hover)] cursor-grab active:cursor-grabbing shrink-0"
                    >
                      <GripVertical className="w-4 h-4" />
                    </button>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[var(--lc-text)] break-words">
                          {v.title}
                        </span>
                        <span className="text-xs font-mono-tabular font-bold px-2 py-0.5 rounded-md bg-[var(--lc-soft-bg)] text-[var(--lc-soft-text)] border border-[var(--lc-border)]">
                          Default {formatCurrency(v.price)}
                        </span>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                            v.isActive
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-slate-500/20 text-[var(--lc-text-subtle)]'
                          }`}
                        >
                          {v.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </div>

                      <div className="text-xs text-[var(--lc-text-muted)] break-words">
                        <span className="font-medium text-[var(--lc-text-subtle)]">Brands: </span>
                        {applicableLabel}
                      </div>

                      {overrideEntries.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {overrideEntries.map(([bid, ovPrice]) => (
                            <span
                              key={bid}
                              className="text-[11px] font-mono-tabular px-2 py-0.5 rounded-md bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] text-[var(--lc-text-muted)]"
                            >
                              {brandNameById.get(bid) ?? bid}: {formatCurrency(ovPrice)}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Three-dot management menu */}
                  <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Manage ${v.title}`}
                      onClick={() =>
                        setOpenMenuId((prev) => (prev === `var_${v.id}` ? null : `var_${v.id}`))
                      }
                      className="p-2 rounded-lg border border-[var(--lc-border)] bg-[var(--lc-surface-alt)] hover:bg-[var(--lc-hover)] text-[var(--lc-text)]"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>
                    {openMenuId === `var_${v.id}` && (
                      <div className="absolute right-0 mt-1 w-44 rounded-xl bg-[var(--lc-surface)] border border-[var(--lc-border-strong)] shadow-xl z-30 py-1 overflow-hidden">
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            openEditVariation(v);
                          }}
                          className="w-full px-3 py-2 text-left text-xs font-medium text-[var(--lc-text)] hover:bg-[var(--lc-hover)] flex items-center gap-2"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          Edit Variation
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            void handleToggleVariationActive(v);
                          }}
                          className="w-full px-3 py-2 text-left text-xs font-medium text-[var(--lc-text)] hover:bg-[var(--lc-hover)] flex items-center gap-2"
                        >
                          <Power className="w-3.5 h-3.5" />
                          {v.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            void handleDeleteVariation(v);
                          }}
                          className="w-full px-3 py-2 text-left text-xs font-medium text-[var(--lc-danger-text)] hover:bg-[var(--lc-hover)] flex items-center gap-2"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  const renderCategoryRow = (
    cat: CoatingCategory,
    idx: number,
    dragApi: ReturnType<typeof useVerticalDragReorder>,
    isProtected: boolean,
  ) => {
    const allVars = coatingVariations.filter((v) => v.categoryId === cat.id);
    const activeCount = allVars.filter((v) => v.isActive).length;
    const manualAllowed = isCategoryManualPricingAllowed(cat);
    const itemProps = dragApi.getItemProps(idx);
    const isDraggingThis = dragApi.dragActiveIndex === idx;
    const isOverThis = dragApi.dragOverIndex === idx && dragApi.dragActiveIndex !== idx;

    return (
      <div
        key={cat.id}
        {...itemProps}
        className={`bg-[var(--lc-surface)] border rounded-xl p-3 flex items-center justify-between gap-2.5 transition-colors ${
          isDraggingThis
            ? 'border-[var(--lc-accent)] bg-[var(--lc-soft-bg)] shadow-md'
            : isOverThis
              ? 'border-[var(--lc-accent)] border-dashed bg-[var(--lc-hover)]'
              : 'border-[var(--lc-border)] hover:border-[var(--lc-border-strong)]'
        }`}
      >
        <button
          type="button"
          {...dragApi.getHandleProps(idx, cat.title)}
          disabled={busy || Boolean(searchQuery.trim())}
          title={searchQuery.trim() ? 'Clear search to reorder' : 'Drag to reorder'}
          className="touch-none p-1.5 -ml-1 rounded-lg text-[var(--lc-text-subtle)] hover:text-[var(--lc-text)] hover:bg-[var(--lc-hover)] cursor-grab active:cursor-grabbing disabled:opacity-35 shrink-0"
        >
          <GripVertical className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => {
            setOpenMenuId(null);
            setActionFeedback(null);
            setSelectedCategoryId(cat.id);
          }}
          className="flex-1 min-w-0 text-left flex items-center justify-between gap-2 py-0.5"
        >
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-semibold text-[var(--lc-text)] break-words">
                {cat.title}
              </span>
              {isProtected && (
                <Lock
                  className="w-3.5 h-3.5 text-[var(--lc-accent-text)] shrink-0"
                  aria-label="Protected default category"
                />
              )}
              <span
                className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                  cat.isActive
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-slate-500/20 text-[var(--lc-text-subtle)]'
                }`}
              >
                {cat.isActive ? 'Active' : 'Inactive'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--lc-text-subtle)]">
              <span>
                {allVars.length === 0
                  ? 'No variations'
                  : `${activeCount} active / ${allVars.length} total`}
              </span>
              {allVars.length === 0 && (
                <span className="px-1.5 py-0.5 rounded bg-[var(--lc-surface-alt)] border border-[var(--lc-border)]">
                  {manualAllowed ? 'Manual entry enabled' : 'Not configured'}
                </span>
              )}
            </div>
          </div>

          <ChevronRight className="w-4 h-4 text-[var(--lc-text-subtle)] shrink-0" />
        </button>

        {/* Three-dot category menu */}
        <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            disabled={busy}
            aria-label={`Category options for ${cat.title}`}
            onClick={() =>
              setOpenMenuId((prev) => (prev === `cat_${cat.id}` ? null : `cat_${cat.id}`))
            }
            className="p-2 rounded-lg border border-[var(--lc-border)] bg-[var(--lc-surface-alt)] hover:bg-[var(--lc-hover)] text-[var(--lc-text)]"
          >
            <MoreVertical className="w-4 h-4" />
          </button>
          {openMenuId === `cat_${cat.id}` && (
            <div className="absolute right-0 mt-1 w-48 rounded-xl bg-[var(--lc-surface)] border border-[var(--lc-border-strong)] shadow-xl z-30 py-1 overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  setOpenMenuId(null);
                  openEditCategory(cat);
                }}
                className="w-full px-3 py-2 text-left text-xs font-medium text-[var(--lc-text)] hover:bg-[var(--lc-hover)] flex items-center gap-2"
              >
                <Edit2 className="w-3.5 h-3.5" />
                Edit Category
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpenMenuId(null);
                  void handleToggleManualPricing(cat);
                }}
                className="w-full px-3 py-2 text-left text-xs font-medium text-[var(--lc-text)] hover:bg-[var(--lc-hover)] flex items-center gap-2"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                {manualAllowed ? 'Disable Manual Entry' : 'Enable Manual Entry'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpenMenuId(null);
                  void handleToggleCategoryActive(cat);
                }}
                className="w-full px-3 py-2 text-left text-xs font-medium text-[var(--lc-text)] hover:bg-[var(--lc-hover)] flex items-center gap-2"
              >
                <Power className="w-3.5 h-3.5" />
                {cat.isActive ? 'Deactivate' : 'Activate'}
              </button>
              {!isProtected && (
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuId(null);
                    void handleDeleteCategory(cat);
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-medium text-[var(--lc-danger-text)] hover:bg-[var(--lc-hover)] flex items-center gap-2"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Category
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  // --- View 1: Coating Categories List ---
  return (
    <div className="max-w-3xl mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--lc-border-strong)] bg-[var(--lc-surface)] hover:bg-[var(--lc-hover)] text-xs font-semibold text-[var(--lc-text)]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <div>
            <h1 className="font-display text-lg sm:text-xl font-bold text-[var(--lc-text)]">
              Manage Coating Variations
            </h1>
            <p className="text-xs text-[var(--lc-text-subtle)]">
              Centralized coating catalog, brand pricing &amp; display order
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openAddCategory}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] text-xs font-semibold text-white shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Add Custom Category</span>
        </button>
      </div>

      {/* Search Categories */}
      <div className="relative">
        <Search className="w-4 h-4 text-[var(--lc-text-subtle)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search coating categories..."
          className="w-full pl-9 pr-3 py-2 text-sm bg-[var(--lc-surface)] border border-[var(--lc-border-strong)] rounded-xl text-[var(--lc-text)] placeholder:text-[var(--lc-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--lc-accent)]"
        />
      </div>

      {actionFeedback && (
        <div
          role={actionFeedback.type === 'error' ? 'alert' : 'status'}
          className={`px-3.5 py-2.5 rounded-xl border text-xs font-medium ${
            actionFeedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
              : 'bg-[var(--lc-danger-bg)] border-[var(--lc-danger-border)] text-[var(--lc-danger-text)]'
          }`}
        >
          {actionFeedback.text}
        </div>
      )}

      {categoryFormOpen && (
        <form
          onSubmit={(e) => void handleSaveCategory(e)}
          className="bg-[var(--lc-surface)] border border-[var(--lc-border-strong)] rounded-2xl p-4 space-y-3 shadow-xs"
        >
          <h2 className="text-sm font-bold text-[var(--lc-text)] flex items-center gap-2">
            <Layers className="w-4 h-4 text-[var(--lc-accent-text)]" />
            {editingCategory ? `Edit "${editingCategory.title}"` : 'New Custom Coating Category'}
          </h2>

          <div>
            <label className="block text-xs font-semibold text-[var(--lc-text-muted)] mb-1">
              Category Name
            </label>
            <input
              type="text"
              maxLength={60}
              value={catTitle}
              onChange={(e) => setCatTitle(e.target.value)}
              placeholder="e.g. Polarized, Driving Tint"
              className="w-full px-3 py-2 text-sm bg-[var(--lc-input)] border border-[var(--lc-border-strong)] rounded-xl text-[var(--lc-text)]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] cursor-pointer text-xs text-[var(--lc-text)]">
              <span className="font-medium">Active in Calculations</span>
              <input
                type="checkbox"
                checked={catActive}
                onChange={(e) => setCatActive(e.target.checked)}
                className="w-4 h-4 rounded accent-[var(--lc-accent)]"
              />
            </label>
            <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--lc-surface-alt)] border border-[var(--lc-border)] cursor-pointer text-xs text-[var(--lc-text)]">
              <span className="font-medium">Allow Manual Price Entry</span>
              <input
                type="checkbox"
                checked={catAllowManual}
                onChange={(e) => setCatAllowManual(e.target.checked)}
                className="w-4 h-4 rounded accent-[var(--lc-accent)]"
              />
            </label>
          </div>

          {catError && (
            <p role="alert" className="text-xs font-medium text-[var(--lc-danger-text)]">
              {catError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setCategoryFormOpen(false);
                setEditingCategory(null);
              }}
              className="px-3.5 py-2 rounded-xl border border-[var(--lc-border-strong)] bg-[var(--lc-surface)] text-xs font-semibold text-[var(--lc-text)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-xl bg-[var(--lc-accent)] hover:bg-[var(--lc-accent-hover)] text-xs font-semibold text-white disabled:opacity-50"
            >
              {busy ? 'Saving...' : editingCategory ? 'Save Category' : 'Add Category'}
            </button>
          </div>
        </form>
      )}

      {/* Default Categories Section */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-[11px] font-bold uppercase tracking-wider text-[var(--lc-text-subtle)]">
            Default Categories ({defaultCategories.length})
          </h2>
          <span className="text-[11px] text-[var(--lc-text-subtle)]">Protected</span>
        </div>
        {defaultCategories.length === 0 ? (
          <div className="bg-[var(--lc-surface)] border border-dashed border-[var(--lc-border)] rounded-xl p-4 text-center text-xs text-[var(--lc-text-subtle)]">
            No default categories match your search.
          </div>
        ) : (
          <div
            className="space-y-2"
            data-drag-reordering={defaultDrag.isDragging ? 'true' : undefined}
          >
            {defaultCategories.map((cat, idx) => renderCategoryRow(cat, idx, defaultDrag, true))}
          </div>
        )}
      </section>

      {/* Custom Categories Section */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-[11px] font-bold uppercase tracking-wider text-[var(--lc-text-subtle)]">
            Custom Categories ({customCategories.length})
          </h2>
        </div>
        {customCategories.length === 0 ? (
          <div className="bg-[var(--lc-surface)] border border-dashed border-[var(--lc-border)] rounded-xl p-4 text-center text-xs text-[var(--lc-text-subtle)]">
            {searchQuery.trim()
              ? 'No custom categories match your search.'
              : 'No custom categories added yet. Tap "Add Custom Category" to create one.'}
          </div>
        ) : (
          <div
            className="space-y-2"
            data-drag-reordering={customDrag.isDragging ? 'true' : undefined}
          >
            {customCategories.map((cat, idx) => renderCategoryRow(cat, idx, customDrag, false))}
          </div>
        )}
      </section>
    </div>
  );
}
