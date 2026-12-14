"use client";

import React, { useEffect, useState } from 'react';
import { db, storage } from '../lib/firebase';
import { collection, updateDoc, doc, writeBatch, serverTimestamp } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { parseFile } from '../lib/parsers';
import { buildSampleFromRow, isValidRow } from '../lib/sampleBuilder';
import { useAuth } from '../lib/AuthContext';
import { useProtocols } from '@/hooks/useProtocols';
import { FolderSync, KeyRound, Loader2, UploadCloud } from 'lucide-react';
import { useLabs } from '@/hooks/useLabs';
import { CloudFoldersPanel } from './CloudFoldersPanel';
import { IngestKeysPanel } from './IngestKeysPanel';

export const FileUpload: React.FC = () => {
  const parseAOPIFilename = (fileName: string) => {
    const regex = /^(.*?)(\d+)_(bf|red|green|result)_(.*)\.(png|jpg|jpeg|webp|pdf)$/i;
    const match = fileName.match(regex);
    if (!match) return null;
    
    return {
      resultId: match[2],
      tag: match[3].toLowerCase()
    };
  };

  const [uploading, setUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [selectedProtocolId, setSelectedProtocolId] = useState('');
  const { user } = useAuth();
  const protocols = useProtocols(user);
  const { labs } = useLabs(user?.uid);
  // Returning from Microsoft sign-in lands on /?autoImport=microsoft&msConnected=1 (or &msError=…):
  // reopen the cloud-folders panel on the OneDrive tab with the outcome. (This
  // component only renders client-side, after auth has loaded, so reading the
  // URL during the first render is safe.)
  const [msResult] = useState(() => {
    const q = new URLSearchParams(window.location.search);
    return q.get('autoImport') === 'microsoft'
      ? { connected: q.get('msConnected') === '1', error: q.get('msError') ?? undefined }
      : null;
  });
  const [autoImportPanel, setAutoImportPanel] = useState<'google' | 'microsoft' | 'keys' | null>(msResult ? 'microsoft' : null);
  useEffect(() => {
    if (!msResult) return;
    const url = new URL(window.location.href);
    ['autoImport', 'msConnected', 'msError'].forEach(k => url.searchParams.delete(k));
    window.history.replaceState(null, '', url);
  }, [msResult]);

  const processFiles = async (files: File[]) => {
    if (files.length === 0 || !user) {
      if (!user) alert("Please sign in to upload data.");
      return;
    }
    setUploading(true);
    try {
      const csvFile = files.find(f => f.name.endsWith('.csv') || f.name.endsWith('.xlsx') || f.name.endsWith('.xls'));
      const imageFiles = files.filter(f => f.type.startsWith('image/') || f.name.endsWith('.pdf'));

      const createdDocsMap = new Map<string, string>(); 
      const batch = writeBatch(db);

      if (csvFile) {
        const parsedRows = await parseFile(csvFile);

        if (parsedRows.length === 0) {
          alert('No data rows found in the file. Check that it is a valid DeNovix export.');
          return;
        }

        const invalidRows = parsedRows.filter(row => !isValidRow(row));

        if (invalidRows.length === parsedRows.length) {
          alert(
            'The file could not be parsed correctly — no recognisable sample data was found.\n\n' +
            'Make sure this is a DeNovix CSV or Excel export with standard column headers.'
          );
          return;
        }

        if (invalidRows.length > 0) {
          const proceed = window.confirm(
            `${invalidRows.length} of ${parsedRows.length} rows have missing names or data and will be skipped.\n\nProceed with the remaining ${parsedRows.length - invalidRows.length} rows?`
          );
          if (!proceed) return;
        }

        const validRows = parsedRows.filter(isValidRow);
        const activeProtocol = protocols.find(p => p.id === selectedProtocolId);

        for (const row of validRows) {
          const { sample, resultId } = buildSampleFromRow(row, {
            userId: user.uid,
            fileName: csvFile.name,
            fallbackMeasuredAt: new Date(csvFile.lastModified),
            protocol: activeProtocol,
          });

          const docRef = doc(collection(db, 'samples'));

          if (resultId) {
            createdDocsMap.set(`id_${resultId}`, docRef.id);
          }

          batch.set(docRef, { ...sample, createdAt: serverTimestamp() });
        }
        
        await batch.commit();
      }

      const imageUploadPromises = imageFiles.map(async (imgFile) => {
        const parsed = parseAOPIFilename(imgFile.name);
        if (!parsed) return;

        const lookupKey = `id_${parsed.resultId}`;
        const targetDocId = createdDocsMap.get(lookupKey);

        if (targetDocId) {
          const storageRef = ref(storage, `samples/${targetDocId}/${parsed.tag}_${imgFile.name}`);
          const snapshot = await uploadBytes(storageRef, imgFile);
          const downloadUrl = await getDownloadURL(snapshot.ref);

          const sampleRef = doc(db, 'samples', targetDocId);
          await updateDoc(sampleRef, { [`images.${parsed.tag}`]: downloadUrl });
        }
      });

      await Promise.all(imageUploadPromises);

      alert('File uploaded and parsed successfully!');
    } catch (error) {
      console.error('Error uploading file:', error);
      alert('Failed to upload file.');
    } finally {
      setUploading(false);
    }
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    await processFiles(files);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files);
    await processFiles(files);
  };

  const activeProtocol = protocols.find(p => p.id === selectedProtocolId);

  return (
    <div className="space-y-4">
      {protocols.length > 0 && (
        <div>
          <label className="field-label" htmlFor="upload-protocol">Protocol</label>
          <select
            id="upload-protocol"
            value={selectedProtocolId}
            onChange={e => setSelectedProtocolId(e.target.value)}
            className="field"
          >
            <option value="">No protocol</option>
            {protocols.map(p => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>
      )}
      {activeProtocol?.operatorNotes && (
        <div className="px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-800">
          <span className="font-medium">Protocol note: </span>{activeProtocol.operatorNotes}
        </div>
      )}
      <div
        className={`rounded-2xl border border-dashed transition-colors text-center ${
          isDragging ? 'border-brand bg-brand-soft' : 'border-slate-300 bg-slate-50 hover:bg-brand-soft/60 hover:border-blue-300'
        }`}
        onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
        onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDragging(false); }}
        onDrop={handleDrop}
      >
        <label className="cursor-pointer flex flex-col items-center gap-2 px-5 py-6">
          <span className="h-11 w-11 rounded-full bg-white border border-slate-200 flex items-center justify-center text-brand pointer-events-none">
            {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <UploadCloud className="h-5 w-5" />}
          </span>
          <span className="text-[17px] font-medium text-slate-900 pointer-events-none">
            {uploading ? 'Processing data…' : isDragging ? 'Drop to upload' : 'Upload data'}
          </span>
          <span className="text-sm text-slate-500 pointer-events-none">
            Drag and drop, or click to choose .csv, .xls, .xlsx or images
          </span>
          <input type="file" className="hidden" accept=".csv,.xls,.xlsx,image/*" multiple onChange={handleFileChange} disabled={uploading} />
        </label>
      </div>
      {user && (
        <div>
          <p className="text-sm text-slate-500 mb-2">Or import automatically</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setAutoImportPanel('google')} className="chip">
              <FolderSync className="h-4 w-4 text-brand" /> Google Drive
            </button>
            <button type="button" onClick={() => setAutoImportPanel('microsoft')} className="chip">
              <FolderSync className="h-4 w-4 text-brand" /> OneDrive / SharePoint
            </button>
            <button type="button" onClick={() => setAutoImportPanel('keys')} className="chip">
              <KeyRound className="h-4 w-4 text-brand" /> Instrument API key
            </button>
          </div>
        </div>
      )}
      {(autoImportPanel === 'google' || autoImportPanel === 'microsoft') && user && (
        <CloudFoldersPanel
          user={user}
          labs={labs}
          protocols={protocols}
          initialProvider={autoImportPanel}
          microsoftResult={autoImportPanel === 'microsoft' ? msResult : null}
          onClose={() => setAutoImportPanel(null)}
        />
      )}
      {autoImportPanel === 'keys' && user && (
        <IngestKeysPanel userId={user.uid} labs={labs} protocols={protocols} onClose={() => setAutoImportPanel(null)} />
      )}
    </div>
  );
};