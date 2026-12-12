'use client';

import { useCallback } from 'react';
import { libraryStore } from '@/lib/inspirations/store';
import type { Collection, CollectionItem } from '@/lib/inspirations/types';
import { askConfirm } from './ConfirmDialog';
import { useToast } from './Toast';
import { useLibrary } from './useLibrary';
import { useRemoveWithUndo } from './useRemoveWithUndo';

/** The side a collection is deleted from (Apps, Webs, Web Apps, Sites), and which of its items show there. */
export type CollectionSide = { label: string; holds: (item: CollectionItem) => boolean };

/**
 * Deletes a collection (after the caller has asked) and says so with an Undo
 * that puts it back, everything in it, where it was in the list. Shared by
 * every place a collection can be deleted, so they all behave alike.
 */
export function useDeleteCollection() {
  const { deleteCollection, restoreCollection } = useLibrary();
  const { show } = useToast();

  return useCallback(
    (id: string) => {
      const all = libraryStore.getSnapshot().collections;
      const index = all.findIndex((c) => c.id === id);
      const target = all[index];
      if (!target) return;
      deleteCollection(id);
      show('Collection deleted', {
        label: 'Undo',
        onClick: () => {
          restoreCollection(target, index);
          show(`Restored “${target.name}”`);
        },
      });
    },
    [deleteCollection, restoreCollection, show],
  );
}

/**
 * Asks, then deletes a collection from the side it's seen on. Platforms never mix, so deleting under Apps
 * takes only what's saved under Apps: the collection's Webs items stay, and the collection with them. Only
 * when nothing would be left anywhere is the collection itself deleted. Resolves true once something went.
 */
export function useAskDeleteCollection() {
  const deleteWithUndo = useDeleteCollection();
  const removeWithUndo = useRemoveWithUndo();

  return useCallback(
    async (collection: Collection, side: CollectionSide): Promise<boolean> => {
      const here = collection.items.filter(side.holds).length;
      const elsewhere = collection.items.length - here;
      const items = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`;
      if (here > 0 && elsewhere > 0) {
        const ok = await askConfirm({
          title: `Delete “${collection.name}” from ${side.label}?`,
          description: `Only what's saved under ${side.label} goes. Its ${items(elsewhere)} saved elsewhere stay.`,
          confirmLabel: `Delete from ${side.label}`,
        });
        if (ok) removeWithUndo([{ collectionId: collection.id, match: side.holds }], `Deleted from ${side.label}`);
        return ok;
      }
      const ok = await askConfirm({
        title: `Delete “${collection.name}”?`,
        description:
          here === 0 && elsewhere > 0
            ? `Nothing is saved under ${side.label}. This deletes the collection and its ${items(elsewhere)} saved elsewhere.`
            : 'This will delete the collection and everything saved in it.',
        confirmLabel: 'Delete collection',
      });
      if (ok) deleteWithUndo(collection.id);
      return ok;
    },
    [deleteWithUndo, removeWithUndo],
  );
}
