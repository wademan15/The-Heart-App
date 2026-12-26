/** Asks the browser not to clear this site's storage when space runs low. */
export function requestDurableStorage(): void {
  if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
    navigator.storage.persist().catch(() => {});
  }
}
