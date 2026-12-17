export function cachedPromise<T>(cache: Map<string, Promise<T>>, limit: number, key: string, create: () => Promise<T>): Promise<T> {
  const cached = cache.get(key);
  if (cached) {
    cache.delete(key);
    cache.set(key, cached);
    return cached;
  }

  const created = create();
  created.catch(() => {
    if (cache.get(key) === created) {
      cache.delete(key);
    }
  });
  cache.set(key, created);
  if (cache.size > limit) {
    cache.delete(cache.keys().next().value as string);
  }
  return created;
}
