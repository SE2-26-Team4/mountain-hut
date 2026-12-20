/** @type {Map<number, Promise<void>>} */
const pendingSlots = new Map();

/**
 * Serializes closure and notification operations for one slot.
 *
 * @template T
 * @param {number} slotId
 * @param {() => Promise<T>} operation
 * @returns {Promise<T>}
 */
export async function withSlotNotificationLock(slotId, operation) {
  const previous = pendingSlots.get(slotId) ?? Promise.resolve();
  const result = previous.then(operation);
  /** @type {Promise<void>} */
  const current = result.then(() => undefined, () => undefined);
  pendingSlots.set(slotId, current);
  try {
    return await result;
  } finally {
    if (pendingSlots.get(slotId) === current) pendingSlots.delete(slotId);
  }
}
