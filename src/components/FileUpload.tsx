"use client";

import React, { useEffect, useState } from 'react';
import { db, storage } from '../lib/firebase';
import { collection, updateDoc, doc, writeBatch, serverTimestamp } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { parseFile } from '../lib/parsers';
import { buildSampleFromRow, isValidRow } from '../lib/sampleBuilder';
import { useAuth } from '../lib/AuthContext';
import { useProtocols } from '@/hooks/useProtocols';
import { BRAND_COLOR } from '../lib/constants';
import { FlaskConical, FolderSync, KeyRound } from 'lucide-react';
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
    <div className="space-y-3">
      {protocols.length > 0 && (
        <div className="flex items-center gap-2">
          <FlaskConical className="h-4 w-4 shrink-0 text-slate-400" />
          <select
            value={selectedProtocolId}
            onChange={e => setSelectedProtocolId(e.target.value)}
            className="flex-1 px-3 py-1.5 border rounded-lg text-sm bg-white outline-none font-medium"
          >
            <option value="">No protocol</option>
            {protocols.map(p => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>
      )}
      {activeProtocol?.operatorNotes && (
        <div className="px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
          <span className="font-bold">Protocol note: </span>{activeProtocol.operatorNotes}
        </div>
      )}
      <div
        className={`p-8 border-2 border-dashed rounded-xl transition-all text-center ${
          isDragging
            ? 'border-blue-400 bg-blue-100 scale-[1.01]'
            : 'border-blue-200 bg-blue-50/50 hover:bg-blue-50'
        }`}
        onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
        onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDragging(false); }}
        onDrop={handleDrop}
      >
        <label className="cursor-pointer block">
          <div className="space-y-2 pointer-events-none">
            <div className="text-lg font-medium" style={{ color: BRAND_COLOR }}>
              {uploading ? 'Processing Data…' : isDragging ? 'Drop to upload' : 'Upload Data'}
            </div>
            <p className="text-sm" style={{ color: BRAND_COLOR, opacity: 0.7 }}>
              Drag & drop or click to upload .csv, .xls, .xlsx or images
            </p>
          </div>
          <input type="file" className="hidden" accept=".csv,.xls,.xlsx,image/*" multiple onChange={handleFileChange} disabled={uploading} />
        </label>
      </div>
      {user && (
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-slate-500">
          <span>Or import automatically:</span>
          <button type="button" onClick={() => setAutoImportPanel('google')} className="inline-flex items-center gap-1 font-semibold hover:underline" style={{ color: BRAND_COLOR }}>
            <FolderSync className="h-3.5 w-3.5" /> Google Drive folder
          </button>
          <span className="text-slate-300">·</span>
          <button type="button" onClick={() => setAutoImportPanel('microsoft')} className="inline-flex items-center gap-1 font-semibold hover:underline" style={{ color: BRAND_COLOR }}>
            <FolderSync className="h-3.5 w-3.5" /> OneDrive / SharePoint folder
          </button>
          <span className="text-slate-300">·</span>
          <button type="button" onClick={() => setAutoImportPanel('keys')} className="inline-flex items-center gap-1 font-semibold hover:underline" style={{ color: BRAND_COLOR }}>
            <KeyRound className="h-3.5 w-3.5" /> Instrument API key
          </button>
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