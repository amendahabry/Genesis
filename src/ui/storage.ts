// Save slots in IndexedDB, gzip-compressed with the browser's CompressionStream.

export interface SaveMeta {
  id: string; name: string; world: string; year: number; pop: number; savedAt: number; size: number; auto?: boolean;
  // historical moments (snapshots on a world's timeline)
  moment?: 'auto' | 'marked'; worldKey?: string; tick?: number; label?: string;
}

const DB = 'genesis-saves';
function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('meta', { keyPath: 'id' });
      r.result.createObjectStore('data');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
function tx<T>(db: IDBDatabase, stores: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T | undefined> {
  return new Promise((res, rej) => {
    const t = db.transaction(stores, mode);
    const req = fn(t);
    t.oncomplete = () => res(req ? req.result : undefined);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

export async function gzip(text: string): Promise<Blob> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(stream).blob();
}
export async function gunzip(blob: Blob): Promise<string> {
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  if (head[0] !== 0x1f || head[1] !== 0x8b) return blob.text(); // plain JSON
  const stream = blob.stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

export async function saveSlot(meta: Omit<SaveMeta, 'size' | 'savedAt'>, json: string): Promise<SaveMeta> {
  const blob = await gzip(json);
  const m: SaveMeta = { ...meta, size: blob.size, savedAt: Date.now() };
  const db = await open();
  await tx(db, ['meta', 'data'], 'readwrite', (t) => {
    t.objectStore('meta').put(m);
    t.objectStore('data').put(blob, m.id);
  });
  db.close();
  return m;
}

export async function listSlots(): Promise<SaveMeta[]> {
  const db = await open();
  const all = (await tx<SaveMeta[]>(db, ['meta'], 'readonly', (t) => t.objectStore('meta').getAll())) ?? [];
  db.close();
  return all.sort((a, b) => b.savedAt - a.savedAt);
}

export async function loadSlot(id: string): Promise<string> {
  const db = await open();
  const blob = await tx<Blob>(db, ['data'], 'readonly', (t) => t.objectStore('data').get(id));
  db.close();
  if (!blob) throw new Error('Save not found');
  return gunzip(blob);
}

export async function deleteSlot(id: string) {
  const db = await open();
  await tx(db, ['meta', 'data'], 'readwrite', (t) => {
    t.objectStore('meta').delete(id);
    t.objectStore('data').delete(id);
  });
  db.close();
}

export async function exportFile(name: string, json: string) {
  const blob = await gzip(json);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name.replace(/[^\w-]+/g, '_')}.genesis`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
