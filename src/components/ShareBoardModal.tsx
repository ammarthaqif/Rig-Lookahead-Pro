import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  Check,
  Copy,
  ExternalLink,
  Link2,
  LogIn,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';

interface ShareBoardModalProps {
  user: User | null;
  activeShareCode: string | null;
  isPublishing: boolean;
  isOnline: boolean;
  onSignInGoogle: () => void;
  onPublishOrRefresh: () => Promise<string | null>;
  onRevokeShare: () => Promise<void>;
  onClose: () => void;
}

export const ShareBoardModal: React.FC<ShareBoardModalProps> = ({
  user,
  activeShareCode,
  isPublishing,
  isOnline,
  onSignInGoogle,
  onPublishOrRefresh,
  onRevokeShare,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);

  const shareUrl =
    activeShareCode && typeof window !== 'undefined'
      ? `${window.location.origin}/?s=${activeShareCode}`
      : '';

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F1724] text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B111A]">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-amber-500" />
            <h3 className="text-sm font-bold">Share Live View-Only Lookahead Board</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
            Publish a shortened read-only link for town office, onshore engineers, logistics coordinators, and radio operators. Recipients can view live updates and export PDFs <strong>without signing in</strong>.
          </p>

          {!user ? (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
              <p className="font-semibold text-amber-700 dark:text-amber-300">
                Sign in with your Google (Gmail) account to publish and manage a live share link.
              </p>
              <button
                type="button"
                disabled={!isOnline}
                onClick={onSignInGoogle}
                className="inline-flex items-center gap-2 rounded bg-amber-500 px-4 py-2 font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                Sign in with Google
              </button>
            </div>
          ) : activeShareCode ? (
            <div className="space-y-3">
              <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                  Live Share Active · Auto-syncs when you save changes
                </span>
                <span className="font-mono text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                  ?s={activeShareCode}
                </span>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Shortened Live Link (No Login Required)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    onClick={(e) => e.currentTarget.select()}
                    className="flex-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 font-mono text-xs select-all"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-3.5 py-2 font-bold text-slate-950 hover:bg-amber-400 cursor-pointer shrink-0"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!isOnline || isPublishing}
                    onClick={() => void onPublishOrRefresh()}
                    className="inline-flex items-center gap-1.5 rounded border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isPublishing ? 'animate-spin' : ''}`} />
                    Push Live Update
                  </button>
                  <a
                    href={shareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open View
                  </a>
                </div>

                <button
                  type="button"
                  disabled={!isOnline || isPublishing}
                  onClick={() => void onRevokeShare()}
                  className="inline-flex items-center gap-1 rounded border border-rose-500/40 px-3 py-1.5 font-semibold text-rose-500 hover:bg-rose-500/10 disabled:opacity-40 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Revoke Link
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-4 space-y-3">
              <p className="text-slate-600 dark:text-slate-300">
                Signed in as <strong>{user.email}</strong>. Generate a short read-only link that stays live as you update the Lookahead Board.
              </p>
              <button
                type="button"
                disabled={!isOnline || isPublishing}
                onClick={() => void onPublishOrRefresh()}
                className="inline-flex items-center gap-2 rounded bg-amber-500 px-4 py-2 font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
              >
                <Link2 className="w-4 h-4" />
                {isPublishing ? 'Publishing Live Board...' : 'Generate Shortened Live Link'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
