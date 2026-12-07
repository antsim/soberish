import { describe, expect, it } from 'vitest';
import { Drink } from '../models/drink.model';
import { fromDrinkRow, toDrinkRow } from '../supabase/tables';
import { TOAST_VISIBLE_MS } from '../platform/toaster';
import { UNDO_HOLD_MS, heldForUndo, merge, undoHoldRemaining } from './drink-sync.service';

function row(id: string, updatedAt: number, patch: Partial<Drink> = {}): Drink {
  return {
    id,
    consumedAt: updatedAt,
    volumeMl: 330,
    abv: 5,
    durationMinutes: 0,
    stomach: 'snack',
    label: 'Beer',
    icon: '🍺',
    createdAt: updatedAt,
    updatedAt,
    deleted: false,
    synced: true,
    ...patch,
  };
}

describe('merge', () => {
  it('adds rows that only exist on the server', () => {
    expect(merge([], [row('a', 1)], [])).toHaveLength(1);
  });

  it('keeps the newer of two versions of the same row', () => {
    const merged = merge([row('a', 10, { abv: 5 })], [row('a', 20, { abv: 8 })], []);
    expect(merged).toHaveLength(1);
    expect(merged[0].abv).toBe(8);
  });

  it('keeps the local row when the server copy is older', () => {
    const merged = merge([row('a', 30, { abv: 5 })], [row('a', 20, { abv: 8 })], []);
    expect(merged[0].abv).toBe(5);
  });

  it('never lets a pull resurrect a drink deleted offline', () => {
    const pending = [row('a', 40, { deleted: true, synced: false })];
    const merged = merge(pending, [row('a', 50)], pending);
    expect(merged).toHaveLength(1);
    expect(merged[0].deleted).toBe(true);
  });

  it('drops server tombstones that nothing is waiting to push', () => {
    expect(merge([], [row('a', 10, { deleted: true })], [])).toHaveLength(0);
  });
});

describe('drink rows', () => {
  it('round-trips the stomach state a drink was had on', () => {
    const drink = row('a', 10, { stomach: 'full' });
    expect(fromDrinkRow(toDrinkRow(drink, 'user')).stomach).toBe('full');
  });

  it('reads a row from before the column existed as the neutral state', () => {
    const legacy = { ...toDrinkRow(row('a', 10), 'user'), stomach: null };
    expect(fromDrinkRow(legacy).stomach).toBe('snack');
  });
});

describe('undo hold', () => {
  it('holds a fresh tombstone until the undo toast is gone', () => {
    const tombstone = row('a', 1_000, { deleted: true, synced: false });
    expect(heldForUndo(tombstone, 1_000 + TOAST_VISIBLE_MS)).toBe(true);
    expect(heldForUndo(tombstone, 1_000 + UNDO_HOLD_MS)).toBe(false);
  });

  it('never holds a live drink', () => {
    expect(heldForUndo(row('a', 1_000, { synced: false }), 1_000)).toBe(false);
  });

  it('waits for the youngest held tombstone', () => {
    const drinks = [
      row('a', 1_000, { deleted: true, synced: false }),
      row('b', 3_000, { deleted: true, synced: false }),
    ];
    expect(undoHoldRemaining(drinks, 4_000)).toBe(3_000 + UNDO_HOLD_MS - 4_000);
  });

  it('reports nothing once every hold has run out', () => {
    const drinks = [row('a', 1_000, { deleted: true, synced: false })];
    expect(undoHoldRemaining(drinks, 1_000 + UNDO_HOLD_MS)).toBeNull();
  });
});
