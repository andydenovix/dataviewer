"use client";

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { auth } from '../lib/firebase';
import { useAuth } from '../lib/AuthContext';
import { signInWithPopup, GoogleAuthProvider, signOut } from 'firebase/auth';
import { Bell, X, Share2, CheckCheck, User, ChevronDown, LogOut } from 'lucide-react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { HUB_LABEL, HUB_PATH, useHubFromPath } from '@/lib/HubContext';
import { listenToNotifications, markNotificationRead, markAllNotificationsRead } from './labService';
import { convertFirestoreTimestampToDate } from '@/lib/utils';

interface AppNotification {
  id: string;
  type: string;
  message: string;
  createdAt: any;
  isRead: boolean;
}

function relativeTime(date: Date | null): string {
  if (!date) return '';
  const diff = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export const Navbar = () => {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const hub = useHubFromPath();

  useEffect(() => {
    if (user) {
      const unsub = listenToNotifications(user.uid, setNotifications);
      return () => unsub();
    }
  }, [user]);

  // Close popover on outside click
  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [isOpen]);

  useEffect(() => {
    if (!accountOpen) return;
    const handler = (e: MouseEvent) => {
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) setAccountOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [accountOpen]);

  const handleMarkRead = useCallback(async (id: string) => {
    await markNotificationRead(id);
  }, []);

  const handleMarkAllRead = useCallback(async () => {
    await markAllNotificationsRead(notifications.map(n => n.id));
    setIsOpen(false);
  }, [notifications]);

  const loginWithGoogle = () => {
    const provider = new GoogleAuthProvider();
    signInWithPopup(auth, provider);
  };

  const showNav = !!user;
  const navItems = [
    { href: '/', label: 'Dashboard', active: pathname === '/' },
    { href: HUB_PATH.quant, label: HUB_LABEL.quant, active: hub === 'quant' },
    { href: HUB_PATH.cell, label: HUB_LABEL.cell, active: hub === 'cell' },
  ];

  return (
    <nav className="sticky top-0 z-50 bg-white border-b border-slate-200 no-print">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2.5 md:py-0 md:h-16 grid grid-cols-[1fr_auto] md:grid-cols-[1fr_auto_1fr] items-center gap-x-4 gap-y-2.5">
        {/* Left: wordmark + product */}
        <Link href="/" className="flex items-center gap-3 min-w-0 justify-self-start" aria-label="Data Vault home">
          <span
            aria-hidden
            className="block h-5 w-[72px] shrink-0 bg-brand"
            style={{ WebkitMaskImage: 'url(/logo.png)', maskImage: 'url(/logo.png)', WebkitMaskSize: 'contain', maskSize: 'contain', WebkitMaskRepeat: 'no-repeat', maskRepeat: 'no-repeat', WebkitMaskPosition: 'left center', maskPosition: 'left center' }}
          />
          <span className="h-6 w-px bg-slate-200 shrink-0" />
          <span className="text-[20px] font-medium text-slate-900 tracking-tight truncate">Data Vault</span>
        </Link>

        {/* Centre: main navigation (own row on phones) */}
        <div className={`justify-self-center col-span-2 order-last md:col-span-1 md:order-none max-w-full overflow-x-auto ${showNav ? '' : 'hidden md:block'}`}>
          {showNav && (
            <nav className="segmented" aria-label="Main">
              {navItems.map(item => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="segment inline-flex items-center px-3 text-sm sm:px-5 sm:text-[15px]"
                  aria-current={item.active ? 'page' : undefined}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          )}
        </div>

        {/* Right: offers, notifications, account */}
        <div className="flex items-center gap-1 sm:gap-2 justify-self-end">
          <a
            href="https://www.denovix.com/special-offers/"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden lg:inline-flex btn btn-ghost btn-sm"
          >
            Special offers
          </a>

          {user ? (
            <>
              {/* Notification bell + popover */}
              <div className="relative" ref={popoverRef}>
                <button
                  onClick={() => setIsOpen(prev => !prev)}
                  className="icon-btn relative"
                  aria-label="Notifications"
                >
                  <Bell className="h-5 w-5" />
                  {notifications.length > 0 && (
                    <span className="absolute top-1 right-1 bg-dead text-white text-xs font-medium h-4 min-w-4 px-1 flex items-center justify-center rounded-full leading-none">
                      {notifications.length > 9 ? '9+' : notifications.length}
                    </span>
                  )}
                </button>

                {isOpen && (
                  <div className="absolute right-0 top-full mt-2 w-80 bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden z-[60]">
                    <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
                      <span className="font-medium text-slate-900">Notifications</span>
                      <div className="flex items-center gap-1">
                        {notifications.length > 0 && (
                          <button onClick={handleMarkAllRead} className="btn btn-ghost btn-sm" title="Mark all as read">
                            <CheckCheck className="h-4 w-4" /> All read
                          </button>
                        )}
                        <button onClick={() => setIsOpen(false)} className="icon-btn h-8 w-8" aria-label="Close">
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="max-h-80 overflow-y-auto">
                      {notifications.length === 0 ? (
                        <div className="py-10 text-center">
                          <Bell className="h-8 w-8 text-slate-300 mx-auto mb-2" />
                          <p className="text-sm text-slate-500">No new notifications</p>
                        </div>
                      ) : (
                        notifications.map(notif => {
                          const date = convertFirestoreTimestampToDate(notif.createdAt);
                          return (
                            <div key={notif.id} className="flex items-start gap-3 px-4 py-3 border-b border-slate-100 last:border-0 hover:bg-slate-50 transition-colors group">
                              <div className="mt-0.5 h-8 w-8 rounded-xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
                                <Share2 className="h-4 w-4" />
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-sm text-slate-800 leading-snug">{notif.message}</p>
                                <p className="text-xs text-slate-400 mt-0.5">{relativeTime(date)}</p>
                              </div>
                              <button
                                onClick={() => handleMarkRead(notif.id)}
                                className="opacity-0 group-hover:opacity-100 shrink-0 p-1 text-slate-400 hover:text-slate-700 rounded-md transition-all"
                                title="Dismiss"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Account pill + menu */}
              <div className="relative" ref={accountRef}>
                <button
                  onClick={() => setAccountOpen(o => !o)}
                  className="inline-flex items-center gap-2 h-11 pl-3.5 pr-3 rounded-full border border-slate-200 bg-white hover:bg-slate-50 transition-colors max-w-[240px]"
                  aria-haspopup="menu"
                  aria-expanded={accountOpen}
                >
                  <User className="h-5 w-5 text-slate-800 shrink-0" />
                  <span className="text-[15px] font-medium text-slate-900 truncate hidden sm:inline">
                    {user.displayName?.split(' ')[0] || user.email}
                  </span>
                  <ChevronDown className="h-4 w-4 text-slate-700 shrink-0" />
                </button>
                {accountOpen && (
                  <div role="menu" className="absolute right-0 top-full mt-2 w-64 bg-white rounded-2xl shadow-xl border border-slate-200 p-2 z-[60]">
                    <div className="px-3 py-2">
                      {user.displayName && <p className="text-[15px] font-medium text-slate-900 truncate">{user.displayName}</p>}
                      <p className="text-sm text-slate-500 truncate">{user.email}</p>
                    </div>
                    <div className="h-px bg-slate-200 my-1" />
                    <a role="menuitem" href="https://www.denovix.com/special-offers/" target="_blank" rel="noopener noreferrer" className="lg:hidden flex items-center gap-3 px-3 h-10 rounded-xl text-[15px] text-slate-800 hover:bg-slate-100">
                      Special offers
                    </a>
                    <button role="menuitem" onClick={() => signOut(auth)} className="w-full flex items-center gap-3 px-3 h-10 rounded-xl text-[15px] text-slate-800 hover:bg-slate-100">
                      <LogOut className="h-4 w-4 text-slate-500" /> Sign out
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <button onClick={loginWithGoogle} className="btn btn-primary">
              Sign in with Google
            </button>
          )}
        </div>
      </div>
    </nav>
  );
};
