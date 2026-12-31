'use client';

import { Paperclip, Trash2, UploadCloud } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { deleteFile, uploadFile } from '@/app/actions';
import { ConfirmButton } from './confirm-button';
import { toast } from './toaster';

type FileItem = { id: string; filename: string; mimeType: string; sizeBytes: number; isPrivate: boolean; uploadedAt: string };

const prettyBytes = (n: number) => {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
};

export function AttachmentsClient({
  entityType, entityId, files, canCreate, canDelete, heading, empty, addLabel, dropHint, privateLabel, deleteLabel, confirmDelete,
}: {
  entityType: string; entityId: string; files: FileItem[];
  canCreate: boolean; canDelete: boolean;
  heading: string; empty: string; addLabel: string; dropHint: string; privateLabel: string; deleteLabel: string; confirmDelete: string;
}) {
  const t = useTranslations();
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [pending, start] = useTransition();

  const upload = (fileList: FileList | null) => {
    if (!fileList || !fileList.length) return;
    start(async () => {
      for (const file of Array.from(fileList)) {
        const fd = new FormData();
        fd.set('refType', entityType);
        fd.set('refId', entityId);
        fd.set('file', file);
        const res = await uploadFile({}, fd);
        if (res.error) {
          toast(t(`errors.${res.error}`));
          return;
        }
      }
      router.refresh();
    });
  };

  const remove = (id: string) => {
    start(async () => {
      const fd = new FormData();
      fd.set('id', id);
      const res = await deleteFile({}, fd);
      if (res.error) { toast(t(`errors.${res.error}`)); return; }
      router.refresh();
    });
  };

  return (
    <section className="px-1">
      <h2 className="mb-3 flex items-center gap-2"><Paperclip className="size-4" />{heading}</h2>
      {canCreate && (
        <div
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); setDragOver(false); upload(e.dataTransfer.files); }}
          className={`mb-3 flex items-center justify-center gap-2 rounded-lg border border-dashed p-4 text-sm transition ${dragOver ? 'border-amber-500 bg-amber-50 text-amber-700' : 'border-neutral-300 text-neutral-500'}`}
        >
          <UploadCloud className="size-4" />
          <span>{dropHint}</span>
          <button type="button" className="btn" disabled={pending} onClick={() => inputRef.current?.click()}>{addLabel}</button>
          <input ref={inputRef} type="file" multiple hidden onChange={(e) => upload(e.target.files)} />
        </div>
      )}
      {files.length === 0 ? (
        <p className="text-sm text-neutral-500">{empty}</p>
      ) : (
        <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200">
          {files.map((f) => (
            <li key={f.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              {f.mimeType.startsWith('image/') ? (
                <img src={`/api/files/${f.id}`} alt="" className="size-10 rounded border border-neutral-200 object-cover" />
              ) : (
                <span className="inline-grid size-10 place-items-center rounded border border-neutral-200 bg-neutral-50 text-xs text-neutral-500">{(f.mimeType.split('/')[1] || 'file').slice(0, 4)}</span>
              )}
              <div className="min-w-0 flex-1">
                <a className="link truncate" href={`/api/files/${f.id}`} download={f.filename}>{f.filename}</a>
                <div className="text-xs text-neutral-500">{prettyBytes(f.sizeBytes)} · {f.uploadedAt}{f.isPrivate ? ` · ${privateLabel}` : ''}</div>
              </div>
              {canDelete && (
                <ConfirmButton
                  ariaLabel={deleteLabel}
                  armedLabel={confirmDelete}
                  disabled={pending}
                  className="rounded p-1 text-neutral-400 hover:bg-red-50 hover:text-red-600"
                  armedClassName="rounded px-2 py-1 text-xs font-medium text-red-700 bg-red-50"
                  onConfirm={() => remove(f.id)}
                >
                  <Trash2 className="size-4" />
                </ConfirmButton>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
