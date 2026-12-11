"use client";

// Step-by-step guide for getting results from a DeNovix instrument into
// Google Drive, so Data Vault can sync them.
//
// DS-Series (Linux OS) and CellDrop instruments export over SMB to a shared
// network folder (DeNovix TN 250). They cannot write to Google Drive directly,
// so a lab computer on the same network shares an ordinary folder with the
// instrument and Google Drive for desktop uploads that folder to Drive.

import React, { useState } from 'react';
import { Microscope, Monitor, Cloud, Database, ChevronRight, ExternalLink, Lightbulb } from 'lucide-react';
import { BRAND_COLOR } from '@/lib/constants';

const TN_250 = 'https://www.denovix.com/tn-250-connecting-to-network-folders-linux-os/';
const TN_122 = 'https://www.denovix.com/tn-122-connecting-to-network-folders/';
const DRIVE_DESKTOP = 'https://www.google.com/drive/download/';

type OS = 'windows' | 'mac';

function Flow() {
  const node = (Icon: React.ElementType, label: string, sub: string) => (
    <div className="flex flex-col items-center text-center w-24 shrink-0">
      <div className="w-11 h-11 rounded-xl bg-slate-100 flex items-center justify-center mb-1.5">
        <Icon className="h-5 w-5" style={{ color: BRAND_COLOR }} />
      </div>
      <p className="text-xs font-bold text-slate-700 leading-tight">{label}</p>
      <p className="text-[10px] text-slate-400 leading-tight">{sub}</p>
    </div>
  );
  const arrow = (label: string) => (
    <div className="flex flex-col items-center shrink-0 -mt-6">
      <span className="text-[9px] font-semibold text-slate-400 uppercase tracking-wide mb-0.5">{label}</span>
      <ChevronRight className="h-4 w-4 text-slate-300" />
    </div>
  );
  return (
    <div className="flex items-start justify-center gap-1 overflow-x-auto py-2">
      {node(Microscope, 'Instrument', 'DS-Series / CellDrop')}
      {arrow('network folder')}
      {node(Monitor, 'Lab computer', 'same network')}
      {arrow('Drive for desktop')}
      {node(Cloud, 'Google Drive', 'your account')}
      {arrow('every 5 min')}
      {node(Database, 'Data Vault', 'imported')}
    </div>
  );
}

function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="shrink-0 w-6 h-6 rounded-full bg-slate-800 text-white text-[11px] font-black flex items-center justify-center mt-0.5">{n}</span>
      <div className="flex-1 min-w-0 pb-5">
        <p className="text-sm font-bold text-slate-800 mb-1.5">{title}</p>
        <div className="text-sm text-slate-600 space-y-1.5">{children}</div>
      </div>
    </li>
  );
}

const Ui = ({ children }: { children: React.ReactNode }) => (
  <span className="font-semibold text-slate-800">{children}</span>
);

function Field({ name, value }: { name: string; value: React.ReactNode }) {
  return (
    <tr className="border-b border-slate-100 last:border-0">
      <td className="py-1 pr-4 font-semibold text-slate-700 whitespace-nowrap align-top">{name}</td>
      <td className="py-1 text-slate-600">{value}</td>
    </tr>
  );
}

export function DriveSetupGuide({ serviceAccountEmail }: { serviceAccountEmail: string | null }) {
  const [os, setOs] = useState<OS>('windows');
  const isWin = os === 'windows';
  const folderPath = isWin ? 'C:\\DeNovixData' : 'a folder such as Documents/DeNovixData';

  return (
    <div className="space-y-5">
      <Flow />

      <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600 space-y-1">
        <p><Ui>You will need:</Ui> a Windows or Mac computer on the <b>same network and subnet</b> as the instrument (Ethernet or Wi-Fi), a Google account, and the computer&apos;s login username and password.</p>
        <p>These steps are for DS-Series instruments running Linux OS and all CellDrop instruments. For DS-Series instruments on Android OS (shipped before March 2021), set up the network folder with <a className="underline" href={TN_122} target="_blank" rel="noopener noreferrer">TN 122</a> instead; the Google Drive steps are the same.</p>
      </div>

      <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-white">
        {(['windows', 'mac'] as const).map(o => (
          <button
            key={o}
            onClick={() => setOs(o)}
            className={`px-4 py-1.5 rounded-md text-xs font-bold transition-colors ${os === o ? 'text-white' : 'text-slate-500 hover:text-slate-700'}`}
            style={os === o ? { backgroundColor: BRAND_COLOR } : {}}
          >
            {o === 'windows' ? 'Windows computer' : 'Mac computer'}
          </button>
        ))}
      </div>

      <ol>
        <Section n={1} title="Create the export folder">
          <p>On the lab computer, create a folder with a <b>one-word name and no spaces</b>, for example {isWin ? <code>C:\DeNovixData</code> : <code>DeNovixData</code>} ({folderPath}). Keep it outside any existing Google Drive folder.</p>
        </Section>

        <Section n={2} title="Sync the folder to Google Drive">
          <p>Install <a className="underline" href={DRIVE_DESKTOP} target="_blank" rel="noopener noreferrer">Google Drive for desktop</a> and sign in with the Google account that should hold the data.</p>
          <p>Open Drive for desktop&apos;s <Ui>Settings</Ui> (gear icon) → <Ui>Preferences</Ui> → <Ui>{isWin ? 'My Computer' : 'My Mac'}</Ui> → <Ui>Add folder</Ui>, choose the <code>DeNovixData</code> folder, tick <Ui>Sync with Google Drive</Ui>, then <Ui>Done</Ui> and <Ui>Save</Ui>.</p>
          <p className="text-xs text-slate-400">Menu names can differ slightly between Drive for desktop versions.</p>
        </Section>

        <Section n={3} title="Share the folder on the network (DeNovix TN 250)">
          {isWin ? (
            <>
              <p>Right-click the folder → <Ui>Properties</Ui>:</p>
              <ul className="list-disc ml-5 space-y-0.5">
                <li><Ui>General</Ui> tab: untick <Ui>Read-only</Ui> → <Ui>Apply</Ui>.</li>
                <li><Ui>Sharing</Ui> tab → <Ui>Share</Ui>: give your user <Ui>Read/Write</Ui> permission.</li>
                <li><Ui>Advanced Sharing</Ui>: tick <Ui>Share this folder</Ui> and note the share name (no spaces). Under <Ui>Permissions</Ui>, tick <Ui>Allow</Ui> for the actions your user needs.</li>
                <li><Ui>Security</Ui> tab: check your user has the same permissions.</li>
              </ul>
              <p>On Wi-Fi, set the network to <Ui>Private</Ui> (Settings → Network &amp; Internet → Wi-Fi) so the computer is discoverable, and make sure the firewall allows file sharing.</p>
            </>
          ) : (
            <>
              <ul className="list-disc ml-5 space-y-0.5">
                <li><Ui>System Settings</Ui> → <Ui>General</Ui> → <Ui>Sharing</Ui>: turn on <Ui>File Sharing</Ui>.</li>
                <li>Click the <Ui>ⓘ</Ui> next to File Sharing and add the folder to <Ui>Shared Folders</Ui> with <Ui>+</Ui>; give your user Read &amp; Write.</li>
                <li><Ui>Options</Ui>: make sure <Ui>Share files and folders using SMB</Ui> is on.</li>
                <li>If you will log in with an administrator account, allow full disk access for all users, or allow Guest users to connect to shared folders (Users &amp; Groups).</li>
              </ul>
            </>
          )}
          <p>Find the computer&apos;s IP address ({isWin ? <>run <code>ipconfig</code> and use the <i>IPv4 Address</i></> : <>System Settings → Network → your connection → <i>Details</i></>}). Ask IT to give it a <b>fixed IP address</b> so the instrument doesn&apos;t lose it.</p>
          <p className="text-xs"><a className="underline inline-flex items-center gap-1" href={TN_250} target="_blank" rel="noopener noreferrer">Full instructions in TN 250 <ExternalLink className="h-3 w-3" /></a></p>
        </Section>

        <Section n={4} title="Connect the instrument to the folder">
          <p>On the instrument, open the <Ui>Settings</Ui> app → <Ui>Network Folders</Ui> → <Ui>+</Ui>, and enter:</p>
          <table className="text-xs my-1">
            <tbody>
              <Field name="Name" value="Anything, e.g. Google Drive" />
              <Field name="Server" value="The computer's IP address (preferred) or hostname" />
              <Field name="Domain" value="Your network domain (ask IT; often WORKGROUP on small networks)" />
              <Field name="Path" value={<>The share name, e.g. <code>DeNovixData</code> (no spaces, slashes or backslashes)</>} />
              <Field name="Mount Point" value="Leave blank (or subfolder1/subfolder2 for a subfolder)" />
              <Field name="Username" value="The computer user with write permission" />
              <Field name="Password" value="That user's password (not the PIN)" />
            </tbody>
          </table>
          <p>Touch <Ui>Connect</Ui>, then <Ui>Send Test File</Ui>. A date-stamped text file should appear in the folder on the computer, and in Google Drive a few moments later.</p>
          <p>Export results from the instrument to this network folder as you normally would.</p>
        </Section>

        <Section n={5} title="Connect the Google Drive folder to Data Vault">
          <p>In Google Drive on the web, open <Ui>Computers</Ui> in the left menu → this computer → <code>DeNovixData</code>. Share it with{' '}
            {serviceAccountEmail ? <code className="break-all">{serviceAccountEmail}</code> : 'the Data Vault address shown above'} as <Ui>Viewer</Ui>, copy the folder&apos;s link, and follow <Ui>Connect a folder</Ui> above.</p>
          <p>To check everything end to end, press <Ui>Send Test File</Ui> on the instrument again, wait a minute, then press <Ui>Sync now</Ui> here: the folder should show it under <Ui>Last file received</Ui>.</p>
        </Section>
      </ol>

      <div className="rounded-lg border border-blue-100 bg-blue-50/60 p-3 text-xs text-slate-600 space-y-1">
        <p className="flex items-center gap-1.5 font-bold text-slate-700"><Lightbulb className="h-3.5 w-3.5" /> Keep it running</p>
        <p>The lab computer must stay switched on, awake and signed in, with Drive for desktop running; turn off sleep in its power settings. If the instrument reports <i>fail</i> when connecting, re-check the sharing, firewall and Wi-Fi settings in step 3. If it still fails, contact <a className="underline" href="mailto:techsupport@denovix.com">techsupport@denovix.com</a> with a photo of the Network Folders screen.</p>
      </div>
    </div>
  );
}
