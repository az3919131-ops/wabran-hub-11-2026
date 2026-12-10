import { Camera, ClipboardPaste, ExternalLink, FileText, FolderOpen, ImageOff, Paperclip } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLang } from '../../i18n';
import { DOC_KINDS, DOC_KIND_LABEL, EXPIRY_STATE_LABEL, buildSlot, MAX_DOC_BYTES, expiryText, type DocKind, type DocSlot, type ExpiryState } from '../../lib/docs';
import { uid } from '../../lib/id';
import { todayInRiyadh } from '../../lib/dates';
import { hubLinked, hubPost } from '../../data/hubSync';
import type { EquipmentDocument } from '../../data/types';
import { useApp } from '../../store/AppProvider';
import { Badge, Button, Field, Input, Modal, Notice, Spinner, cn, useToast, type Tone } from '../ui/ui';

export const stateTone: Record<ExpiryState, Tone> = { expired: 'darkred', today: 'red', d7: 'red', d30: 'orange', valid: 'green', no_date: 'gray' };
const stateBorder: Record<ExpiryState, string> = { expired: 'border-red-700', today: 'border-danger', d7: 'border-danger', d30: 'border-warning', valid: 'border-success', no_date: 'border-slate-300' };

const isPdf = (d: Pick<EquipmentDocument, 'mime_type' | 'file_name'> | null) => !!d && (/pdf/i.test(d.mime_type ?? '') || /\.pdf$/i.test(d.file_name));

/** Object URL of a stored file (private: fetched with the signed-in account). */
export function useDocUrl(doc: EquipmentDocument | null): { url: string | null; loading: boolean; failed: boolean } {
  const { fileUrl } = useApp();
  const [st, setSt] = useState<{ url: string | null; loading: boolean; failed: boolean }>({ url: null, loading: !!doc, failed: false });
  useEffect(() => {
    let off = false;
    if (!doc) {
      setSt({ url: null, loading: false, failed: false });
      return;
    }
    setSt({ url: null, loading: true, failed: false });
    fileUrl(doc)
      .then((u) => !off && setSt({ url: u, loading: false, failed: !u }))
      .catch(() => !off && setSt({ url: null, loading: false, failed: true }));
    return () => {
      off = true;
    };
  }, [doc?.id, doc?.storage_path, doc?.data_url]); // eslint-disable-line react-hooks/exhaustive-deps
  return st;
}

/** Thumbnail: the image itself, or the first page of a PDF (browser viewer), or an icon. */
export function DocThumb({ doc, className }: { doc: EquipmentDocument | null; className?: string }) {
  const { tr } = useLang();
  const { url, loading, failed } = useDocUrl(doc);
  if (!doc) return <div className={cn('grid place-items-center bg-slate-50 text-[11px] font-bold text-slate-400', className)}><span className="flex flex-col items-center gap-1"><ImageOff className="h-5 w-5" />{tr('لا يوجد مرفق', 'No attachment')}</span></div>;
  if (loading) return <div className={cn('grid place-items-center bg-slate-50', className)}><Spinner /></div>;
  if (failed || !url) return <div className={cn('grid place-items-center bg-slate-50 text-[11px] text-slate-500', className)}>{tr('تعذر تحميل المعاينة', 'Preview unavailable')}</div>;
  if (isPdf(doc))
    return (
      <div className={cn('relative overflow-hidden bg-white', className)}>
        <object data={`${url}#page=1&toolbar=0&navpanes=0&view=FitH`} type="application/pdf" className="pointer-events-none h-full w-full" aria-label={doc.file_name}>
          <div className="grid h-full place-items-center text-red-700"><span className="flex flex-col items-center gap-1 text-[11px] font-bold"><FileText className="h-7 w-7" />PDF</span></div>
        </object>
        <span className="absolute bottom-1 start-1 rounded bg-red-700 px-1 text-[9px] font-bold text-white">PDF</span>
      </div>
    );
  return <img src={url} alt={doc.file_name} className={cn('object-cover', className)} loading="lazy" />;
}

/** Downscales large photos (2200 px, JPEG 0.85) so camera pictures stay well under the 5 MB limit. */
async function prepareFile(f: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(f.type) || f.size < 900_000) return f;
  try {
    const bmp = await createImageBitmap(f);
    const k = Math.min(1, 2200 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.85));
    if (!blob || blob.size >= f.size) return f;
    return new File([blob], f.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return f;
  }
}

/** One box per document kind: preview, expiry, days left, details, and (if allowed) camera / paste / file. */
export function DocBox({ equipmentId, np, slot, compact }: { equipmentId: string; np: string; slot: DocSlot; compact?: boolean }) {
  const { tr, lang, date } = useLang();
  const { can } = useApp();
  const [open, setOpen] = useState(false);
  const [attach, setAttach] = useState<null | { file?: File; mode: 'camera' | 'paste' | 'file' }>(null);
  const cam = useRef<HTMLInputElement>(null);
  const pick = useRef<HTMLInputElement>(null);
  const label = DOC_KIND_LABEL[slot.kind][lang];
  const mayAttach = can('upload_documents');

  return (
    <div className={cn('flex min-w-0 flex-col overflow-hidden rounded-lg border-2 bg-white', stateBorder[slot.state])} data-docbox={slot.kind} data-np={np}>
      <div className="flex items-center justify-between gap-1 bg-navy px-2 py-1 text-[11px] font-bold text-white">
        <span className="truncate">{label}</span>
        {slot.history.length > 1 && <span className="rounded bg-white/15 px-1">{slot.history.length}</span>}
      </div>
      <button type="button" className="block" onClick={() => setOpen(true)} aria-label={`${label} ${np}`}>
        <DocThumb doc={slot.doc} className={compact ? 'h-24 w-full' : 'h-28 w-full'} />
      </button>
      <div className="space-y-1 px-2 py-1.5 text-[11px]">
        <div className="flex items-center justify-between gap-1">
          <span className="text-slate-500">{tr('الانتهاء', 'Expiry')}</span>
          <span className="num font-bold">{slot.expiry ? date(slot.expiry) : '—'}</span>
        </div>
        <Badge tone={stateTone[slot.state]} className="w-full justify-center">{expiryText(slot.days, lang)}</Badge>
      </div>
      <div className="mt-auto flex items-center gap-1 border-t border-slate-100 px-1 py-1">
        <Button size="sm" variant="ghost" className="h-7 flex-1 px-1 text-[11px]" onClick={() => setOpen(true)}><ExternalLink className="h-3 w-3" />{tr('التفاصيل', 'Details')}</Button>
        {mayAttach && (
          <>
            <button type="button" title={tr('تصوير بالكاميرا', 'Camera')} aria-label={tr('تصوير بالكاميرا', 'Camera')} className="rounded p-1.5 hover:bg-slate-100" onClick={() => cam.current?.click()}><Camera className="h-3.5 w-3.5" /></button>
            <button type="button" title={tr('لصق صورة', 'Paste image')} aria-label={tr('لصق صورة', 'Paste image')} className="rounded p-1.5 hover:bg-slate-100" onClick={() => setAttach({ mode: 'paste' })}><ClipboardPaste className="h-3.5 w-3.5" /></button>
            <button type="button" title={tr('اختيار صورة / PDF', 'Choose image / PDF')} aria-label={tr('اختيار صورة / PDF', 'Choose image / PDF')} className="rounded p-1.5 hover:bg-slate-100" onClick={() => pick.current?.click()}><FolderOpen className="h-3.5 w-3.5" /></button>
            <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setAttach({ file: f, mode: 'camera' }); }} />
            <input ref={pick} type="file" accept="image/*,application/pdf" hidden data-testid={`pick-${slot.kind}-${np}`} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setAttach({ file: f, mode: 'file' }); }} />
          </>
        )}
      </div>
      {open && <DocDetailDialog equipmentId={equipmentId} np={np} slot={slot} onClose={() => setOpen(false)} onAttach={mayAttach ? (mode) => { setOpen(false); if (mode === 'camera') cam.current?.click(); else if (mode === 'file') pick.current?.click(); else setAttach({ mode: 'paste' }); } : undefined} />}
      {attach && <AttachDialog equipmentId={equipmentId} np={np} kind={slot.kind} initial={attach.file} mode={attach.mode} currentExpiry={slot.expiry} onClose={() => setAttach(null)} />}
    </div>
  );
}

/** Review before saving: preview, expiry date, optional suggestion from the extraction service (human-confirmed). */
export function AttachDialog({ equipmentId, np, kind, initial, mode, currentExpiry, onClose }: { equipmentId: string; np: string; kind: DocKind; initial?: File; mode: 'camera' | 'paste' | 'file'; currentExpiry: string | null; onClose: () => void }) {
  const { tr, lang } = useLang();
  const { save, upload, user, db } = useApp();
  const { toast } = useToast();
  const [file, setFile] = useState<File | null>(initial ?? null);
  const [preview, setPreview] = useState<string | null>(null);
  const [expiry, setExpiry] = useState(kind === 'registration' ? (currentExpiry ?? '') : '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [suggest, setSuggest] = useState<{ np?: string | null; expiry?: string | null; state: 'idle' | 'busy' | 'done' | 'off' }>({ state: 'idle' });

  useEffect(() => {
    if (!file) return;
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  // paste: try the async clipboard API, otherwise wait for a normal paste (Ctrl+V / long-press → Paste)
  useEffect(() => {
    if (mode !== 'paste' || file) return;
    const onPaste = (e: ClipboardEvent) => {
      const it = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/') || i.type === 'application/pdf');
      const f = it?.getAsFile();
      if (f) {
        e.preventDefault();
        setFile(new File([f], f.name && f.name !== 'image.png' ? f.name : `paste-${Date.now()}.${f.type.split('/')[1] || 'png'}`, { type: f.type }));
      }
    };
    window.addEventListener('paste', onPaste);
    (async () => {
      try {
        const nav = navigator.clipboard as Clipboard & { read?: () => Promise<ClipboardItem[]> };
        if (!nav?.read) throw new Error('no api');
        for (const item of await nav.read()) {
          const t = item.types.find((x) => x.startsWith('image/'));
          if (t) {
            const b = await item.getType(t);
            setFile(new File([b], `paste-${Date.now()}.${t.split('/')[1] || 'png'}`, { type: t }));
            return;
          }
        }
        setHint(tr('الحافظة لا تحتوي صورة. انسخ صورة ثم اضغط Ctrl+V هنا.', 'No image in the clipboard. Copy an image, then press Ctrl+V here.'));
      } catch {
        setHint(tr('اضغط Ctrl+V (أو لصق) لإدراج الصورة المنسوخة.', 'Press Ctrl+V (or Paste) to insert the copied image.'));
      }
    })();
    return () => window.removeEventListener('paste', onPaste);
  }, [mode, file]); // eslint-disable-line react-hooks/exhaustive-deps

  const runSuggest = async () => {
    if (!file || !file.type.startsWith('image/')) return;
    setSuggest({ state: 'busy' });
    try {
      const b64 = await new Promise<string>((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] ?? ''); fr.onerror = () => rej(fr.error); fr.readAsDataURL(file); });
      if (!hubLinked()) return setSuggest({ state: 'off' });
      const r = await hubPost<{ np?: string | null; expiry?: string | null; configured?: boolean }>('/api/fleet-doc-extract', { kind, media_type: file.type, data: b64 });
      if (r.configured === false) return setSuggest({ state: 'off' });
      setSuggest({ state: 'done', np: r.np ?? null, expiry: r.expiry ?? null });
    } catch {
      setSuggest({ state: 'off' });
    }
  };

  const go = async () => {
    if (!file) return;
    setErr(null);
    if (!/^(image\/|application\/pdf$)/.test(file.type)) return setErr(tr('النوع غير مسموح: صورة أو PDF فقط.', 'Only images or PDF are allowed.'));
    setBusy(true);
    try {
      const f = await prepareFile(file);
      if (f.size > MAX_DOC_BYTES) throw new Error(tr('الملف أكبر من 5 ميجابايت', 'File is larger than 5 MB'));
      const up = await upload(`${equipmentId}/${kind}/${Date.now()}-${f.name.replace(/[^\w.\-]+/g, '_')}`, f);
      // earlier files of the same kind stay as history (archived), never deleted
      for (const d of db.equipment_documents.filter((x) => x.equipment_id === equipmentId && x.doc_type === kind && !x.archived)) await save('equipment_documents', { id: d.id, archived: true }, { audit: 'document_superseded' });
      await save('equipment_documents', { id: uid(), equipment_id: equipmentId, doc_type: kind, file_name: f.name, mime_type: f.type, size_bytes: f.size, ...up, uploaded_by: user?.email ?? null, uploaded_at: new Date().toISOString(), expiry_date: expiry || null, verification_result: kind === 'tuv_certificate' ? 'not_independently_verified' : null } as Partial<EquipmentDocument>, { audit: `document_upload:${mode}` });
      toast(tr('تم حفظ المرفق. لم تتغير الجاهزية: التحقق قرار منفصل.', 'Attachment saved. Readiness unchanged: verification is a separate decision.'));
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={`${DOC_KIND_LABEL[kind][lang]} — NP# ${np}`} footer={<><Button variant="ghost" onClick={onClose}>{tr('إلغاء', 'Cancel')}</Button><Button variant="brand" loading={busy} disabled={!file} onClick={go}><Paperclip className="h-4 w-4" />{tr('حفظ المرفق', 'Save attachment')}</Button></>}>
      <div className="space-y-3">
        {!file && (
          <div className="grid min-h-32 place-items-center rounded-lg border-2 border-dashed border-slate-300 p-4 text-center text-sm text-slate-500" data-testid="paste-zone">
            {hint ?? tr('بانتظار الصورة…', 'Waiting for the image…')}
          </div>
        )}
        {file && preview && (
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
            {file.type === 'application/pdf' ? <object data={preview} type="application/pdf" className="h-64 w-full" aria-label={file.name}><div className="p-4 text-sm">{file.name}</div></object> : <img src={preview} alt={file.name} className="max-h-64 w-full object-contain" />}
            <div className="ltr truncate px-2 py-1 text-[11px] text-slate-500">{file.name} · {(file.size / 1024).toFixed(0)} KB</div>
          </div>
        )}
        <Field label={kind === 'tuv_certificate' ? tr('تاريخ الانتهاء المكتوب على الشهادة (للمراجعة)', 'Expiry shown on the certificate (for review)') : tr('تاريخ انتهاء الاستمارة', 'Registration expiry date')}>
          <Input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
        </Field>
        {kind === 'tuv_certificate' && <Notice tone="yellow">{tr('حفظ صورة الشهادة لا يغيّر تاريخ TUV المعتمد ولا الجاهزية ولا حالة التحقق («لم يتم التحقق مستقلاً»). تسجيل/تجديد الشهادة يتم من «ملف المعدة» بقرار مخوّل.', 'Saving the certificate image does not change the governing TUV date, readiness or verification ("not independently verified"). Recording/renewing the certificate is an authorised step in the equipment profile.')}</Notice>}
        {file && file.type.startsWith('image/') && (
          <div className="rounded-lg border border-slate-200 p-2 text-xs">
            {suggest.state === 'idle' && <Button size="sm" variant="outline" onClick={runSuggest}>{tr('اقتراح NP# والتاريخ من الصورة', 'Suggest NP# and date from the image')}</Button>}
            {suggest.state === 'busy' && <span className="inline-flex items-center gap-2"><Spinner />{tr('جاري القراءة…', 'Reading…')}</span>}
            {suggest.state === 'off' && <span className="text-slate-500">{tr('خدمة الاستخراج غير مهيأة — أدخل التاريخ يدوياً.', 'Extraction service not configured — enter the date manually.')}</span>}
            {suggest.state === 'done' && (
              <div className="space-y-1">
                <div>{tr('مقترح (راجِع قبل الحفظ)', 'Suggested (review before saving)')}: NP# <b className="ltr">{suggest.np ?? '—'}</b> · {tr('الانتهاء', 'Expiry')} <b className="ltr">{suggest.expiry ?? '—'}</b></div>
                {suggest.np && suggest.np !== np && <Notice tone="red">{tr(`الرقم المقروء ${suggest.np} لا يطابق المعدة ${np}. تأكد أنك تُرفق للمعدة الصحيحة.`, `Read NP# ${suggest.np} does not match ${np}. Make sure this is the right equipment.`)}</Notice>}
                {suggest.expiry && <Button size="sm" variant="outline" onClick={() => setExpiry(suggest.expiry!)}>{tr('استخدام التاريخ المقترح', 'Use suggested date')}</Button>}
              </div>
            )}
          </div>
        )}
        {err && <Notice tone="red">{err}</Notice>}
      </div>
    </Modal>
  );
}

/** Large preview + metadata + full history (including earlier / archived files). */
export function DocDetailDialog({ equipmentId, np, slot, onClose, onAttach }: { equipmentId: string; np: string; slot: DocSlot; onClose: () => void; onAttach?: (m: 'camera' | 'paste' | 'file') => void }) {
  const { tr, lang, date, dateTime } = useLang();
  const { save, can, fileUrl } = useApp();
  const { toast } = useToast();
  const [sel, setSel] = useState<EquipmentDocument | null>(slot.doc ?? slot.history[0] ?? null);
  const { url } = useDocUrl(sel);
  void equipmentId;
  return (
    <Modal open wide onClose={onClose} title={`${DOC_KIND_LABEL[slot.kind][lang]} — NP# ${np}`}>
      <div className="grid gap-3 md:grid-cols-[1fr_16rem]">
        <div className="min-h-64 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
          {!sel && <div className="grid h-64 place-items-center text-sm text-slate-500">{tr('لا يوجد مرفق', 'No attachment')}</div>}
          {sel && url && (isPdf(sel) ? <iframe title={sel.file_name} src={url} className="h-[60vh] w-full" /> : <img src={url} alt={sel.file_name} className="max-h-[60vh] w-full object-contain" />)}
          {sel && !url && <div className="grid h-64 place-items-center"><Spinner /></div>}
        </div>
        <div className="space-y-3 text-sm">
          <div className="rounded-lg border border-slate-200 p-2">
            <div className="flex justify-between"><span className="text-slate-500">{tr('تاريخ الانتهاء', 'Expiry')}</span><b className="num">{slot.expiry ? date(slot.expiry) : '—'}</b></div>
            <div className="mt-1 flex justify-between"><span className="text-slate-500">{tr('الحالة', 'Status')}</span><Badge tone={stateTone[slot.state]}>{EXPIRY_STATE_LABEL[slot.state][lang]}</Badge></div>
            <div className="mt-1 text-center font-bold">{expiryText(slot.days, lang)}</div>
          </div>
          {onAttach && (
            <div className="flex gap-1">
              <Button size="sm" variant="outline" className="flex-1" onClick={() => onAttach('camera')}><Camera className="h-3.5 w-3.5" />{tr('كاميرا', 'Camera')}</Button>
              <Button size="sm" variant="outline" className="flex-1" onClick={() => onAttach('paste')}><ClipboardPaste className="h-3.5 w-3.5" />{tr('لصق', 'Paste')}</Button>
              <Button size="sm" variant="outline" className="flex-1" onClick={() => onAttach('file')}><FolderOpen className="h-3.5 w-3.5" />{tr('ملف', 'File')}</Button>
            </div>
          )}
          <div>
            <div className="mb-1 text-xs font-bold text-slate-500">{tr('سجل الوثائق', 'Document history')} ({slot.history.length})</div>
            <ul className="max-h-72 space-y-1 overflow-y-auto">
              {slot.history.map((d) => (
                <li key={d.id}>
                  <button type="button" onClick={() => setSel(d)} className={cn('w-full rounded-lg border px-2 py-1.5 text-start text-xs', sel?.id === d.id ? 'border-teal bg-teal/5' : 'border-slate-200 hover:bg-slate-50')}>
                    <div className="ltr truncate font-bold">{d.file_name}</div>
                    <div className="text-slate-500">{tr('رُفع', 'Uploaded')} {dateTime(d.uploaded_at)} · {d.uploaded_by ?? '—'}</div>
                    <div className="flex items-center gap-1">{d.expiry_date && <span>{tr('ينتهي', 'Expires')} <span className="num">{date(d.expiry_date)}</span></span>}{d.archived ? <Badge tone="gray">{tr('سابق', 'Previous')}</Badge> : <Badge tone="green">{tr('الحالي', 'Current')}</Badge>}</div>
                  </button>
                </li>
              ))}
              {slot.history.length === 0 && <li className="text-xs text-slate-500">{tr('لا يوجد مرفق', 'No attachment')}</li>}
            </ul>
          </div>
          {sel && (
            <div className="flex flex-wrap gap-1">
              <Button size="sm" variant="ghost" onClick={async () => { const u = await fileUrl(sel); if (u) window.open(u, '_blank', 'noopener'); else toast(tr('تعذر فتح الملف', 'Cannot open file'), 'error'); }}><ExternalLink className="h-3.5 w-3.5" />{tr('فتح', 'Open')}</Button>
              {can('upload_documents') && !sel.archived && <Button size="sm" variant="ghost" onClick={async () => { await save('equipment_documents', { id: sel.id, archived: true }, { audit: 'document_archived' }); toast(tr('نُقل إلى السجل السابق', 'Moved to history')); onClose(); }}>{tr('نقل للسجل السابق', 'Move to history')}</Button>}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

/** The two boxes (registration + TUV certificate) for one equipment — used in the 360° profile and the driver's «معداتي». */
export function EquipmentDocBoxes({ view, compact }: { view: import('../../lib/readiness').EquipmentView; compact?: boolean }) {
  const { db, now } = useApp();
  const today = todayInRiyadh(now);
  const docs = useMemo(() => db.equipment_documents.filter((d) => d.equipment_id === view.e.id), [db.equipment_documents, view.e.id]);
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-docboxes={view.e.np_number}>
      {DOC_KINDS.map((k) => <DocBox key={k} equipmentId={view.e.id} np={view.e.np_number} slot={buildSlot(k, docs, today, view)} compact={compact} />)}
    </div>
  );
}
