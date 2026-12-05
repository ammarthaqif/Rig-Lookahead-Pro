import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Eye, RefreshCw } from 'lucide-react';
import { subscribeToSharedLookahead } from '../storage/firebaseSync';
import {
  CampaignState,
  LookaheadHorizon,
  SharedLookaheadPayload,
} from '../types/operations';
import { formatTimestampTime } from '../utils/dateUtils';
import { LookaheadBoardView } from './LookaheadBoardView';

interface SharedBoardViewerProps {
  shortCode: string;
}

export const SharedBoardViewer: React.FC<SharedBoardViewerProps> = ({ shortCode }) => {
  const [payload, setPayload] = useState<SharedLookaheadPayload | null>(null);
  const [unavailableReason, setUnavailableReason] = useState<string | null>(null);
  const [horizonOverride, setHorizonOverride] = useState<LookaheadHorizon | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeToSharedLookahead(
      shortCode,
      (data) => {
        setUnavailableReason(null);
        setPayload(data);
      },
      (reason) => {
        setUnavailableReason(reason);
      }
    );
    return () => unsubscribe();
  }, [shortCode]);

  const syntheticState: CampaignState | null = useMemo(() => {
    if (!payload) return null;
    return {
      version: 2,
      rig: payload.rig,
      project: payload.project,
      vessels: [],
      contractors: [],
      equipment: [],
      activities: payload.activities,
      dailyWeather: payload.dailyWeather,
      dailyVesselPlacements: payload.dailyVesselPlacements,
      equipmentTransfers: payload.equipmentTransfers,
      pobMovements: payload.pobMovements,
      vesselMovements: [],
      snapshots: [],
      lastSyncedAt: payload.clientUpdatedAt,
      updatedAt: payload.clientUpdatedAt,
    };
  }, [payload]);

  if (unavailableReason) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0B111A] text-slate-100 p-6">
        <div className="max-w-md w-full rounded-lg border border-slate-700 bg-slate-900 p-6 space-y-4">
          <h1 className="text-base font-bold text-amber-400">
            Live Lookahead Board Unavailable
          </h1>
          <p className="text-xs text-slate-300 leading-relaxed">{unavailableReason}</p>
          <a
            href="/"
            className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Open RigLookahead Pro
          </a>
        </div>
      </div>
    );
  }

  if (!syntheticState || !payload) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0B111A] text-slate-200 text-xs font-mono gap-2">
        <RefreshCw className="w-4 h-4 animate-spin text-amber-400" />
        Loading Live Lookahead Board ({shortCode})...
      </div>
    );
  }

  const activeHorizon = horizonOverride ?? payload.horizon ?? 14;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#0B111A] dark:text-slate-100 print:min-h-0 print:block print:bg-white">
      <header className="no-print sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0E1520]/95 backdrop-blur px-4 lg:px-6 h-14 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="font-display text-lg font-bold tracking-tight">
            RigLookahead Pro
          </span>
          <span className="inline-flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
            <Eye className="w-3 h-3" />
            Live View-Only
          </span>
          <span className="hidden md:inline text-xs text-slate-500 dark:text-slate-400 font-mono">
            {payload.rig.rigName} · {payload.rig.wellId}
          </span>
        </div>

        <div className="flex items-center gap-2.5 text-xs">
          <span className="hidden sm:inline text-[11px] font-mono text-slate-400 tabular-nums">
            Updated: {formatTimestampTime(payload.clientUpdatedAt)}
          </span>
          <div className="inline-flex items-center rounded border border-slate-300 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-900">
            {([14, 21] as LookaheadHorizon[]).map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHorizonOverride(h)}
                className={`px-2 py-0.5 rounded-sm font-mono font-semibold cursor-pointer ${
                  activeHorizon === h
                    ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {h}D
              </button>
            ))}
          </div>
          <a
            href="/"
            className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-semibold hover:bg-slate-50 dark:hover:bg-slate-700"
          >
            DSV Workspace
          </a>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 lg:px-6 py-5 print:p-0 print:m-0 print:max-w-none print:flex-none">
        <LookaheadBoardView
          state={syntheticState}
          horizon={activeHorizon}
          readOnly
          onSelectOperationRow={() => {}}
          onUpdateWeather={() => {}}
        />
      </main>

      <footer className="no-print border-t border-slate-200 dark:border-slate-800 py-3 px-4 text-center text-[11px] text-slate-500 dark:text-slate-400">
        RigLookahead Pro · Live View-Only Snapshot (?s={shortCode}) · Developed by Ammar Thaqif
      </footer>
    </div>
  );
};
