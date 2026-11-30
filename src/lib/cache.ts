interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

class MemoryTtlCache {
  private store = new Map<string, CacheEntry<unknown>>();
  private hits = 0;
  private misses = 0;

  get<T>(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses++;
      return undefined;
    }
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      this.misses++;
      return undefined;
    }
    this.hits++;
    return entry.value as T;
  }

  set<T>(key: string, value: T, ttlMs = 60_000): void {
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  invalidatePrefix(prefix: string): number {
    let removed = 0;
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
        removed++;
      }
    }
    return removed;
  }

  clearAll(): void {
    this.store.clear();
  }

  stats(): { entries: number; hits: number; misses: number } {
    return {
      entries: this.store.size,
      hits: this.hits,
      misses: this.misses,
    };
  }
}

const globalForCache = globalThis as unknown as { __lantipCache?: MemoryTtlCache };

export const swpCache: MemoryTtlCache =
  globalForCache.__lantipCache ?? (globalForCache.__lantipCache = new MemoryTtlCache());
