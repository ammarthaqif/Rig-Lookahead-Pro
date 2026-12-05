import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  ClipboardPaste,
  FileDown,
  LayoutGrid,
  Search,
  Settings,
  ShieldCheck,
  Ship,
  Table2,
  X,
} from 'lucide-react';
import { FREE_DSV_ACTIVITY_LIMIT } from '../storage/offlineEntitlement';

interface UserGuideViewProps {
  onNavigateTab: (tab: 'board' | 'dsv' | 'logistics') => void;
  onOpenSetup: () => void;
  onOpenSubscription: () => void;
}

interface GuideWorkflowItem {
  title: string;
  detail: string;
}

interface GuideSection {
  id: string;
  chapter: string;
  title: string;
  summary: string;
  icon: React.ComponentType<{ className?: string }>;
  actionLabel: string;
  onAction: 'board' | 'dsv' | 'logistics' | 'setup' | 'subscription';
  workflows: GuideWorkflowItem[];
  tips: string[];
}

export const UserGuideView: React.FC<UserGuideViewProps> = ({
  onNavigateTab,
  onOpenSetup,
  onOpenSubscription,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSectionId, setActiveSectionId] = useState<string>('navigation');

  const sections: GuideSection[] = useMemo(
    () => [
      {
        id: 'navigation',
        chapter: '01',
        title: 'Workspace Navigation & Date Horizon',
        summary:
          'Switch between the visual Lookahead Board, sequential DSV Input Sheet, Logistics & Imports, and control your rolling 14-day or 21-day operational window.',
        icon: CalendarDays,
        actionLabel: 'Open Lookahead Board',
        onAction: 'board',
        workflows: [
          {
            title: 'Primary Navigation Tabs',
            detail:
              'Use the top navigation bar to switch between Lookahead Board (stakeholder schedule & board view), DSV Input Sheet (sequential activity editor), Logistics & Imports (weather, vessel, cargo & POB management), and User Guide.',
          },
          {
            title: '14-Day / 21-Day Horizon Toggle',
            detail:
              'Toggle between 14-Day (2 pages of 7 days) and 21-Day (3 pages of 7 days) in the ribbon below the header. Your selection saves automatically.',
          },
          {
            title: 'As-Of Operational Date Stepper',
            detail:
              'Use the left/right arrows or pick a date directly in the As-Of field to shift Day 1 of the lookahead window. Click Today to snap back to the current date.',
          },
          {
            title: 'Cloud Sync & Day/Night Contrast',
            detail:
              'Sign in with Gmail to sync campaigns across sessions and devices, or work locally in IndexedDB. Use the Sun/Moon toggle to switch between low-glare control room dark mode and bright daylight view.',
          },
        ],
        tips: [
          'Changes are saved immediately to local browser storage first, then synced to cloud storage when online.',
          'Admin users see an additional Admin Licensing tab in the top navigation bar.',
        ],
      },
      {
        id: 'board',
        chapter: '02',
        title: 'Lookahead Board, Direct Edits & PDF Export',
        summary:
          'Review 7-day board pages, click directly on any header or logistics cell to edit, share live read-only links, and export crisp single-page-per-week A4 landscape PDFs.',
        icon: LayoutGrid,
        actionLabel: 'Open Lookahead Board',
        onAction: 'board',
        workflows: [
          {
            title: '7-Day Page Pagination',
            detail:
              'Switch between Page 1 (D1–D7), Page 2 (D8–D14), Page 3 (D15–D21), or All Days to view the full horizon stacked vertically.',
          },
          {
            title: 'Click-to-Edit Board Header & Logo',
            detail:
              'Click the Operator Logo box to upload a company logo image, or click the Rig Name, Well Name, POB Capacity, Chopper/FCB schedules, or DSV/MatCo block to update board header details inline.',
          },
          {
            title: '24-Hour Operation Blocks',
            detail:
              'Each day column displays operations plotted across 0:00–23:00 (Blue = Planned/Estimate, Green = Completed, Dark Navy = Weather/Contingency). Long titles in short 1-hour slots automatically scale font size and expand row height across the week so full text stays readable. Click any operation block to jump straight to that row in the DSV Input Sheet.',
          },
          {
            title: 'Click-to-Edit Logistics Bands',
            detail:
              'Click any day cell under EQUIPMENT TO RIG, EQUIPMENT FROM RIG, VESSELS, or CREWCHANGE to add, reorder, or remove entries for that date. Click any Weather rating cell to cycle Good, Marginal-Good, Marginal, Marginal-Bad, and Bad.',
          },
          {
            title: 'Export PDF, Print & Live Share Link',
            detail:
              'Click Export PDF to download an A4 landscape PDF where each 7-day board fits cleanly onto 1 page with zero spillover. Click Print for native browser printing (or use Export PDF if your browser restricts frame printing). Click Share Live Link to publish a real-time view-only URL (?s=...) for stakeholders.',
          },
        ],
        tips: [
          'When Closing POB exceeds Maximum Beds on Rig, the POB number highlights in red on both the board footer and top summary.',
          'Export PDF always renders crisp light-background vector pages regardless of whether Day or Night mode is active on screen.',
        ],
      },
      {
        id: 'dsv',
        chapter: '03',
        title: 'DSV Input Sheet & Excel Clipboard Paste',
        summary:
          'Build sequential drilling & completion programs where durations cascade automatically across midnight boundaries, or paste tables directly from Excel.',
        icon: Table2,
        actionLabel: 'Open DSV Input Sheet',
        onAction: 'dsv',
        workflows: [
          {
            title: 'Sequential Time Cascade',
            detail:
              'Every activity starts immediately when the previous activity finishes. Editing AFE Time (hrs) or Act Time (hrs) automatically recalculates Start Time, Finish Time, and Day across all following rows. Click Recalculate Times anytime to re-sync.',
          },
          {
            title: 'Direct Excel Paste (Ctrl+V / Cmd+V)',
            detail:
              'Copy rows from Excel (with or without column headers) and press Ctrl+V / Cmd+V anywhere on the DSV Input Sheet—or click Import / Paste from Excel. Row 1 is preserved as data automatically when no header row is detected.',
          },
          {
            title: 'Manual Column Mapping & Preview',
            detail:
              'Inside the Excel Import dialog, check the Row 1 sample badges and choose which clipboard column maps to Operation Description, AFE Time (hrs), Act Time (hrs), ILT, NPT, Row Type, or Est/Act. The preview table updates immediately as you change mappings before you click Append or Replace.',
          },
          {
            title: 'Row Controls & Splitting',
            detail:
              'Use Move Up/Down arrows to reorder operations, Insert Below to add a step mid-sequence, Split Row to divide a long operation at a specific hour mark, or toggle Row Kind between Sequential, Phase Header, and Weather / Contingency.',
          },
        ],
        tips: [
          `Free accounts support up to ${FREE_DSV_ACTIVITY_LIMIT} DSV activity rows. Paid subscriptions unlock unlimited rows.`,
          'Use the Act / Est toggle to switch an operation between Planned Estimate (AFE Time) and Actual Duration (Act Time).',
        ],
      },
      {
        id: 'logistics',
        chapter: '04',
        title: 'Logistics, POB & Custom Transportation Types',
        summary:
          'Coordinate vessel schedules, contractor equipment call-outs, crew manifests, and define custom transportation or craft types.',
        icon: Ship,
        actionLabel: 'Open Logistics & Imports',
        onAction: 'logistics',
        workflows: [
          {
            title: 'Define Custom Transportation & Carrier Types',
            detail:
              'Add custom craft or transport types such as AHTS, Chopper, FCB, Supply Boat, Barge, or LCT inside Logistics & Imports → Board Logistics (or Setup → Vessels & Fleet). Once saved, they appear across dropdowns in Logistics, POB Movements, Vessels, and Board Cell Editors.',
          },
          {
            title: 'Board Logistics & Bulk Paste',
            detail:
              'Review daily Weather ratings and Vessel Placements for each day in the window, or use Bulk Import from Excel/Clipboard to paste multi-day vessel & weather schedules in one pass.',
          },
          {
            title: 'Equipment Call-Out & Whereabouts',
            detail:
              'Link equipment catalog items to specific DSV activities, track readiness from Pending Call-Out → Staging at Base → Loaded on Vessel → Received on Rig, and import contractor equipment manifests from Excel.',
          },
          {
            title: 'POB & Marine Movements',
            detail:
              'Log daily crew mobilization/demobilization by discipline and transport mode, import Radio Operator crew sheets from Excel, track vessel sailing legs (ETD/ETA), and view Other/Vessel IN/OUT counts alongside Chopper and FCB.',
          },
        ],
        tips: [
          'In Board Cell Editors, select an existing vessel or custom transport type from the Carrier dropdown or type a custom label directly.',
        ],
      },
      {
        id: 'setup',
        chapter: '05',
        title: 'Master Setup, Backups & Offline Licensing',
        summary:
          'Manage rig configuration, master fleet & equipment catalogs, campaign JSON backups, and paid offline device licensing.',
        icon: Settings,
        actionLabel: 'Open Setup',
        onAction: 'setup',
        workflows: [
          {
            title: 'Master Configuration Tabs (Setup)',
            detail:
              'Click Setup in the top bar to edit Rig & Campaign dates, Master Vessels & Custom Transport Types, Contractors, and the Equipment Catalog. Clicking Save All Configuration saves all tabs together cleanly.',
          },
          {
            title: 'Sample Data, Clear Database & JSON Backups',
            detail:
              'Under Setup → Data & Sync, load demo offshore data to test the board, reset to a clean database, inspect the offline sync queue, or Export / Import full campaign JSON backup files (available on paid plans).',
          },
          {
            title: 'Offline App Installation & Device Limits',
            detail:
              'Paid subscribers can install the offline Progressive Web App (PWA) and register devices up to their plan limit. Click Offline / Subscription in the ribbon to view your Firebase UID, activate a license key, or manage registered devices.',
          },
        ],
        tips: [
          'Always keep a JSON backup export before clearing browser site data on a device.',
        ],
      },
    ],
    []
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredSections = useMemo(() => {
    if (!normalizedQuery) return sections;
    return sections
      .map((sec) => {
        const matchesHeader =
          sec.title.toLowerCase().includes(normalizedQuery) ||
          sec.summary.toLowerCase().includes(normalizedQuery);
        const matchedWorkflows = sec.workflows.filter(
          (w) =>
            w.title.toLowerCase().includes(normalizedQuery) ||
            w.detail.toLowerCase().includes(normalizedQuery)
        );
        const matchedTips = sec.tips.filter((t) =>
          t.toLowerCase().includes(normalizedQuery)
        );
        if (matchesHeader) return sec;
        if (matchedWorkflows.length > 0 || matchedTips.length > 0) {
          return {
            ...sec,
            workflows: matchedWorkflows.length > 0 ? matchedWorkflows : sec.workflows,
            tips: matchedTips.length > 0 ? matchedTips : sec.tips,
          };
        }
        return null;
      })
      .filter((s): s is GuideSection => s !== null);
  }, [sections, normalizedQuery]);

  const triggerSectionAction = (action: GuideSection['onAction']) => {
    if (action === 'setup') {
      onOpenSetup();
    } else if (action === 'subscription') {
      onOpenSubscription();
    } else {
      onNavigateTab(action);
    }
  };

  const scrollToSection = (id: string) => {
    setActiveSectionId(id);
    const el = document.getElementById(`guide-section-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Live Filter Bar */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-5 lg:p-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
              <BookOpen className="w-3.5 h-3.5 text-amber-500" />
              <span>Operations Manual</span>
              <span aria-hidden="true">·</span>
              <span>5 Chapters</span>
              <span aria-hidden="true">·</span>
              <span>Quick Navigation</span>
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              How to Navigate &amp; Use RigLookahead Pro
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Step-by-step reference for building sequential DSV schedules, importing Excel sheets, managing offshore logistics, exporting 1-page-per-week PDFs, and working offline.
            </p>
          </div>

          <div className="w-full lg:w-80 shrink-0">
            <label htmlFor="guide-search-input" className="sr-only">
              Search user guide topics
            </label>
            <div className="relative flex items-center">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
              <input
                id="guide-search-input"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search guide (e.g. Excel, PDF, AHTS, POB)..."
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-9 pr-8 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Quick-Jump Shortcuts Row */}
        <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <button
            type="button"
            onClick={() => onNavigateTab('board')}
            className="flex items-center justify-between gap-2 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-3.5 py-2.5 text-left hover:border-amber-500/60 transition-colors cursor-pointer"
          >
            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">Lookahead Board</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">7-day visual grid &amp; PDF export</div>
            </div>
            <FileDown className="w-4 h-4 text-amber-500 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('dsv')}
            className="flex items-center justify-between gap-2 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-3.5 py-2.5 text-left hover:border-amber-500/60 transition-colors cursor-pointer"
          >
            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">DSV Input Sheet</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Paste Excel &amp; cascade hours</div>
            </div>
            <ClipboardPaste className="w-4 h-4 text-amber-500 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('logistics')}
            className="flex items-center justify-between gap-2 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-3.5 py-2.5 text-left hover:border-amber-500/60 transition-colors cursor-pointer"
          >
            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">Logistics &amp; Imports</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Custom transport, POB &amp; cargo</div>
            </div>
            <Ship className="w-4 h-4 text-amber-500 shrink-0" />
          </button>

          <button
            type="button"
            onClick={onOpenSubscription}
            className="flex items-center justify-between gap-2 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-3.5 py-2.5 text-left hover:border-amber-500/60 transition-colors cursor-pointer"
          >
            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">Offline &amp; Licensing</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Account UID &amp; device slots</div>
            </div>
            <ShieldCheck className="w-4 h-4 text-amber-500 shrink-0" />
          </button>
        </div>
      </section>

      {/* Main Two-Column Guide Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-6 items-start">
        {/* Sticky Chapter Index */}
        <aside className="lg:sticky lg:top-20 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-3">
          <div className="px-2 py-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
            Chapters
          </div>
          <nav className="mt-1 space-y-1">
            {sections.map((sec) => {
              const Icon = sec.icon;
              const isSelected = activeSectionId === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => scrollToSection(sec.id)}
                  className={`w-full flex items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 font-semibold'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    <span className="font-mono tabular-nums mr-1.5 opacity-75">{sec.chapter}.</span>
                    {sec.title}
                  </span>
                </button>
              );
            })}
          </nav>

          <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 px-2 space-y-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <div className="font-semibold text-slate-700 dark:text-slate-200">Quick Shortcuts</div>
            <div className="flex items-center justify-between gap-2">
              <span>Paste Excel rows</span>
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">Ctrl+V</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>Free DSV limit</span>
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">{FREE_DSV_ACTIVITY_LIMIT} rows</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>PDF format</span>
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">A4 7D/pg</span>
            </div>
          </div>
        </aside>

        {/* Guide Chapters */}
        <div className="space-y-5">
          {filteredSections.length === 0 ? (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-8 text-center space-y-3">
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                No guide sections match &ldquo;{searchQuery}&rdquo;
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Try searching for Excel, PDF, Weather, Chopper, AHTS, POB, or Setup.
              </p>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 dark:bg-amber-500 px-4 py-2 text-xs font-semibold text-white dark:text-slate-950 cursor-pointer"
              >
                Reset Search Filter
              </button>
            </div>
          ) : (
            filteredSections.map((sec) => {
              const Icon = sec.icon;
              return (
                <article
                  key={sec.id}
                  id={`guide-section-${sec.id}`}
                  className="scroll-mt-20 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111926] p-5 lg:p-6 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                    <div className="space-y-1 max-w-2xl">
                      <div className="flex items-center gap-2 text-xs font-medium text-amber-600 dark:text-amber-400">
                        <Icon className="w-4 h-4" />
                        <span className="font-mono tabular-nums">Chapter {sec.chapter}</span>
                      </div>
                      <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                        {sec.chapter}. {sec.title}
                      </h2>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {sec.summary}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => triggerSectionAction(sec.onAction)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:border-amber-500 hover:text-amber-600 dark:hover:text-amber-400 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <span>{sec.actionLabel}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Workflows Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
                    {sec.workflows.map((wf, idx) => (
                      <div key={wf.title} className="space-y-1">
                        <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                          <span className="font-mono tabular-nums text-amber-600 dark:text-amber-400 mr-1.5">
                            {sec.chapter}.{idx + 1}
                          </span>
                          {wf.title}
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          {wf.detail}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Operational Notes */}
                  {sec.tips.length > 0 && (
                    <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800/80 space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Key Notes
                      </div>
                      <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
                        {sec.tips.map((tip) => (
                          <li key={tip} className="flex items-start gap-2">
                            <span aria-hidden="true" className="text-amber-500 font-bold">·</span>
                            <span>{tip}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
