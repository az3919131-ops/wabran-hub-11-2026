import type { Db, EquipmentDocument, TableMap, TableName } from './types';

export class VersionConflictError extends Error {
  constructor(public table: string, public id: string) {
    super(`version_conflict: ${table}/${id} was changed by someone else`);
    this.name = 'VersionConflictError';
  }
}

export interface UploadResult {
  storage_path?: string | null;
  data_url?: string | null;
}

export interface DataAdapter {
  /** 'supabase' = shared persistent PostgreSQL; 'local' = this browser only (offline/demo, clearly flagged in the UI). */
  mode: 'supabase' | 'local';
  /** True when the database itself records audit rows (triggers), so the client must not duplicate them. */
  auditsAutomatically: boolean;
  loadAll(): Promise<Db>;
  insert<T extends TableName>(table: T, row: TableMap[T]): Promise<TableMap[T]>;
  update<T extends TableName>(table: T, row: TableMap[T]): Promise<TableMap[T]>;
  remove(table: TableName, id: string): Promise<void>;
  uploadFile(path: string, file: File): Promise<UploadResult>;
  fileUrl(doc: EquipmentDocument): Promise<string | null>;
  subscribe?(onChange: (table: string) => void): () => void;
}
