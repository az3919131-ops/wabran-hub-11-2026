import { getStore } from '@netlify/blobs';
import type { KV } from './ownerAuth';

export function blobKv(): KV {
  const store = getStore({ name: 'owner-auth', consistency: 'strong' });
  return {
    get: async (k) => (await store.get(k, { type: 'json' })) ?? null,
    set: async (k, v) => void (await store.setJSON(k, v)),
    delete: async (k) => void (await store.delete(k)),
  };
}
