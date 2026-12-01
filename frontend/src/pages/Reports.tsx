import React, { useState, useEffect } from 'react';

const API = '/api';

const SPORTS = [
  'soccer', 'tennis', 'basketball', 'american_football', 'baseball',
  'ice_hockey', 'cricket', 'rugby_league', 'rugby_union', 'golf',
  'mma', 'boxing', 'volleyball', 'handball', 'darts', 'esports', 'table_tennis',
];

const STATUSES = ['detected', 'approved', 'placed', 'settled', 'rejected', 'paper', 'unconfirmed', 'cancelled'];

const COLUMN_LABELS: Record<string, string> = {
  signal_id: 'Signal ID',
  bet_id: 'Bet ID',
  event_name: 'Match / Fixture',
  selection: 'Actual Bet Selection',
  sport: 'Sport',
  bet_type: 'Bet Type',
  market_type: 'Market Type',
  is_live: 'Live / Pre-Match',
  final_score: 'Match Score',
  outcome: 'Outcome (Auto)',
  event_start_time: 'Match Played At',
  target_bookmaker: 'Platform (Stoiximan)',
  target_odds: 'Target Odds (Stoiximan)',
  betfair_odds: 'Betfair Odds',
  pinnacle_odds: 'Pinnacle Odds',
  edge: 'Edge %',
  fair_prob: 'Fair Probability',
  confirm_prob: 'Confirmation Probability',
  placed_odds: 'Odds at Placement',
  recommended_stake: 'Recommended Stake',
  requested_stake: 'Stake Requested',
  stake: 'Stake Accepted',
  account_name: 'Client / Player',
  allocated_stake: 'Player Stake Share',
  player_profit: 'Player Net Profit / Loss',
  potential_profit: 'Profit If Won',
  potential_loss: 'Loss If Lost',
  profit: 'Net Profit / Loss',
  actual_edge: 'Actual Edge %',
  clv: 'Closing Line Value',
  dry_run: 'Paper Bet',
  detected_at: 'Bet Identified At',
  placed_at: 'Bet Placed At',
  settled_at: 'Result Settled At',
  status: 'Signal Status',
  max_bet: 'Max Bet Available',
  variables_complete: 'All Variables Available',
};

// Short headers for the on-screen table; the column picker and exports keep the full names.
const SHORT_LABELS: Record<string, string> = {
  event_name: 'Match',
  selection: 'Selection',
  target_odds: 'Odds',
  stake: 'Stake',
  allocated_stake: 'Player Stake',
  edge: 'Edge',
  outcome: 'Result',
  final_score: 'Score',
  profit: 'P/L',
  player_profit: 'Player P/L',
};

// Shown by default. Every other column stays available through the column picker and in exports.
const DEFAULT_COLS = ['event_name', 'selection', 'target_odds', 'stake', 'edge', 'outcome', 'final_score', 'profit'];
const CLIENT_DEFAULT_COLS = ['event_name', 'selection', 'target_odds', 'allocated_stake', 'edge', 'outcome', 'final_score', 'player_profit'];

const ODDS_COLS = new Set(['target_odds', 'placed_odds', 'betfair_odds', 'pinnacle_odds']);
const MONEY_COLS = new Set(['recommended_stake', 'requested_stake', 'stake', 'allocated_stake', 'max_bet']);
const PROFIT_COLS = new Set(['profit', 'player_profit']);
const PERCENT_COLS = new Set(['edge', 'actual_edge', 'clv', 'fair_prob', 'confirm_prob']);
const DATE_COLS = new Set(['event_start_time', 'detected_at', 'placed_at', 'settled_at']);
const NUMERIC_COLS = new Set([...ODDS_COLS, ...MONEY_COLS, ...PROFIT_COLS, ...PERCENT_COLS, 'final_score']);

const PAGE_SIZE = 25;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** '2026-12-01 19:30:00' -> '01 Dec 2026, 19:30' (no timezone shift: shown as the API sent it). */
function formatShortDate(val: unknown): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(val ?? ''));
  if (!m) return val == null || val === '' ? '—' : String(val);
  return `${m[3]} ${MONTHS[Number(m[2]) - 1] ?? m[2]} ${m[1]}, ${m[4]}:${m[5]}`;
}

interface ReportRow {
  [key: string]: string | number | boolean | null | undefined;
}

interface AccountOption {
  id: number;
  name: string;
  bookmaker: string;
  percentage_share: number;
}

function formatEuropeanOdds(odds: unknown): string {
  if (odds == null || odds === '' || isNaN(Number(odds))) return '—';
  return Number(odds).toFixed(2).replace('.', ',');
}

function formatEuropeanCurrency(val: unknown): string {
  if (val == null || val === '' || isNaN(Number(val))) return '—';
  return '€' + Number(val).toFixed(2).replace('.', ',');
}

export const Reports: React.FC = () => {
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sport, setSport] = useState('');
  const [status, setStatus] = useState('');
  const [bookmaker, setBookmaker] = useState('');
  const [includeDryRun, setIncludeDryRun] = useState(true);
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [reportData, setReportData] = useState<ReportRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  // null = the default column set; otherwise the columns the user picked.
  const [customCols, setCustomCols] = useState<string[] | null>(null);
  const [colsOpen, setColsOpen] = useState(false);
  const [page, setPage] = useState(0);

  useEffect(() => {
    fetch(`${API}/accounts`)
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data)) setAccounts(data);
      })
      .catch(() => {});
  }, []);

  const buildParams = () => ({
    date_from: dateFrom || null,
    date_to: dateTo || null,
    sport: sport || null,
    status: status || null,
    bookmaker: bookmaker || null,
    include_dry_run: includeDryRun,
    account_id: selectedAccountId ? parseInt(selectedAccountId, 10) : null,
  });

  const generateReport = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API}/reports/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildParams()),
      });
      if (res.ok) {
        setReportData(await res.json());
        setPage(0);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    generateReport();
  }, [selectedAccountId]);

  const handleAutoSyncScores = async () => {
    setSyncing(true);
    setSyncNotice(null);
    try {
      const res = await fetch(`${API}/bets/settle-all`, { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        setSyncNotice(data.message || `Synced ${data.settled ?? 0} finished matches.`);
        await generateReport();
      }
    } finally {
      setSyncing(false);
    }
  };

  const exportFile = async (format: 'csv' | 'xlsx') => {
    setExporting(true);
    try {
      const params = new URLSearchParams();
      params.set('format', format);
      if (dateFrom) params.set('date_from', dateFrom);
      if (dateTo) params.set('date_to', dateTo);
      if (sport) params.set('sport', sport);
      if (status) params.set('status', status);
      if (bookmaker) params.set('bookmaker', bookmaker);
      if (selectedAccountId) params.set('account_id', selectedAccountId);
      params.set('include_dry_run', String(includeDryRun));

      const res = await fetch(`${API}/reports/export?${params}`);
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const filename = res.headers.get('content-disposition')?.split('filename=')[1]?.replace(/"/g, '')
          ?? `betting_report.${format}`;
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
      }
    } finally {
      setExporting(false);
    }
  };

  const selectedAccountObj = accounts.find((a) => String(a.id) === selectedAccountId);
  const columns = reportData.length > 0 ? Object.keys(reportData[0]) : [];

  const defaultCols = selectedAccountObj ? CLIENT_DEFAULT_COLS : DEFAULT_COLS;
  const activeCols = customCols ?? defaultCols;
  // Default columns keep their designed order; extra picked columns follow in data order.
  const visibleColumns = [
    ...defaultCols.filter((c) => activeCols.includes(c) && columns.includes(c)),
    ...columns.filter((c) => activeCols.includes(c) && !defaultCols.includes(c)),
  ];

  const toggleColumn = (col: string) => {
    setCustomCols(activeCols.includes(col) ? activeCols.filter((c) => c !== col) : [...activeCols, col]);
  };

  const totalPages = Math.max(1, Math.ceil(reportData.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = reportData.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const renderCell = (col: string, row: ReportRow): React.ReactNode => {
    const val = row[col];
    const empty = val == null || val === '' || val === '—';

    if (col === 'event_name') {
      const meta = [
        row.sport ? String(row.sport).replace(/_/g, ' ') : null,
        row.event_start_time ? formatShortDate(row.event_start_time) : null,
      ].filter(Boolean).join(' · ');
      return (
        <>
          <div className="rp-main" title={empty ? undefined : String(val)}>{empty ? '—' : String(val)}</div>
          <div className="rp-sub">
            {meta}
            {row.is_live === 'Live' && <span className="rp-live">Live</span>}
          </div>
        </>
      );
    }

    if (col === 'selection') {
      return (
        <>
          <div className="rp-main">{empty ? '—' : String(val)}</div>
          {row.bet_type ? <div className="rp-sub">{String(row.bet_type)}</div> : null}
        </>
      );
    }

    if (col === 'outcome') {
      const text = empty ? 'no bet' : String(val);
      const kind = text === 'won' || text === 'lost' || text === 'pending' ? text : 'none';
      return <span className={`rp-status rp-status--${kind}`}>{text}</span>;
    }

    if (empty) return <span className="rp-muted">—</span>;

    if (ODDS_COLS.has(col)) return formatEuropeanOdds(val);
    if (MONEY_COLS.has(col)) return isNaN(Number(val)) ? String(val) : formatEuropeanCurrency(val);
    if (DATE_COLS.has(col)) return formatShortDate(val);

    if (PROFIT_COLS.has(col)) {
      const num = Number(val);
      if (isNaN(num)) return String(val);
      return (
        <span className={num >= 0 ? 'positive' : 'negative'}>
          {(num >= 0 ? '+' : '-') + formatEuropeanCurrency(Math.abs(num))}
        </span>
      );
    }

    if (col === 'edge' || col === 'actual_edge') {
      const num = parseFloat(String(val));
      const cls = isNaN(num) ? '' : num > 5 ? 'edge-high' : num > 2 ? 'edge-medium' : 'edge-low';
      return <span className={cls}>{String(val).replace('.', ',')}</span>;
    }

    if (PERCENT_COLS.has(col)) return String(val).replace('.', ',');
    if (col === 'is_live') return String(val);
    if (col === 'target_bookmaker' || col === 'sport' || col === 'status') {
      return <span style={{ textTransform: 'capitalize' }}>{String(val).replace(/_/g, ' ')}</span>;
    }
    if (col === 'dry_run') return val ? 'Yes' : 'No';

    return String(val);
  };

  const bets = reportData.filter((r) => r.bet_id != null);
  const totalBets = bets.length;
  const wonBets = bets.filter((r) => r.outcome === 'won').length;
  const lostBets = bets.filter((r) => r.outcome === 'lost').length;
  const pendingBets = bets.filter((r) => r.outcome === 'pending').length;

  const totalProfit = bets.reduce((acc, r) => {
    const val = selectedAccountObj && r.player_profit != null
      ? Number(r.player_profit)
      : (typeof r.profit === 'number' ? r.profit : 0);
    return acc + (isNaN(val) ? 0 : val);
  }, 0);

  const totalStaked = bets.reduce((acc, r) => {
    const val = selectedAccountObj && r.allocated_stake != null
      ? Number(r.allocated_stake)
      : (typeof r.stake === 'number' ? r.stake : 0);
    return acc + (isNaN(val) ? 0 : val);
  }, 0);

  const winRate = (wonBets + lostBets) > 0 ? ((wonBets / (wonBets + lostBets)) * 100).toFixed(1).replace('.', ',') : '0,0';
  const roi = totalStaked > 0 ? ((totalProfit / totalStaked) * 100).toFixed(1).replace('.', ',') : '0,0';

  return (
    <div className="reports-page">
      <div className="page-header">
        <div>
          <h1 className="page-title text-gradient">Reports &amp; Export</h1>
          <p className="page-subtitle">
            Automatic Won/Lost verification from official match scores, match play times, and CSV/Excel exports
          </p>
        </div>
        <button className="btn btn-secondary btn-sm" onClick={handleAutoSyncScores} disabled={syncing}>
          {syncing ? 'Syncing scores…' : 'Sync Match Results'}
        </button>
      </div>

      {syncNotice && (
        <div className="glass-panel" style={{
          padding: '10px 14px',
          marginBottom: 'var(--space-4)',
          background: 'rgba(212, 169, 56, 0.10)',
          border: '1px solid rgba(212, 169, 56, 0.35)',
          color: '#f5c451',
          fontSize: '0.85rem',
        }}>
          {syncNotice}
        </div>
      )}

      {/* Filter Panel */}
      <div className="glass-panel" style={{ padding: 'var(--space-5)', marginBottom: 'var(--space-5)' }}>
        <div className="section-title">Filter Options</div>

        <div className="report-filters">
          <div className="form-field" style={{ gridColumn: 'span 2' }}>
            <label style={{ color: '#e3b948', fontWeight: 600 }}>
              Client / Player
            </label>
            <select
              value={selectedAccountId}
              onChange={(e) => setSelectedAccountId(e.target.value)}
              style={{
                borderColor: selectedAccountId ? '#d4a938' : undefined,
                background: selectedAccountId ? 'rgba(212, 169, 56, 0.08)' : undefined,
              }}
            >
              <option value="">All Clients (Global Unified View)</option>
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name} — ({acc.bookmaker.toUpperCase()} · {(acc.percentage_share * 100).toFixed(0)}% Stake Share)
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label>From Date</label>
            <input type="datetime-local" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          </div>

          <div className="form-field">
            <label>To Date</label>
            <input type="datetime-local" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </div>

          <div className="form-field">
            <label>Sport</label>
            <select value={sport} onChange={(e) => setSport(e.target.value)}>
              <option value="">All Sports</option>
              {SPORTS.map((s) => (
                <option key={s} value={s}>{s.replace('_', ' ')}</option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label>Signal Status</label>
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All Statuses</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label>Bookmaker</label>
            <select value={bookmaker} onChange={(e) => setBookmaker(e.target.value)}>
              <option value="">All Bookmakers</option>
              <option value="stoiximan">Stoiximan (Default)</option>
              <option value="betano">Betano</option>
              <option value="bet365">Bet365</option>
            </select>
          </div>

          <div className="form-field">
            <label>Include Paper Bets</label>
            <select value={includeDryRun ? 'yes' : 'no'} onChange={(e) => setIncludeDryRun(e.target.value === 'yes')}>
              <option value="yes">Yes (include dry-run)</option>
              <option value="no">No (real bets only)</option>
            </select>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 'var(--space-3)', marginTop: 'var(--space-5)', flexWrap: 'wrap' }}>
          <button className="btn btn-primary" onClick={generateReport} disabled={loading}>
            {loading ? <><span className="spinner" style={{ width: '14px', height: '14px' }} /> Generating…</> : 'Generate Report'}
          </button>

          <button
            className="btn btn-secondary"
            onClick={() => exportFile('csv')}
            disabled={exporting || reportData.length === 0}
            title="Download CSV formatted file"
          >
            {exporting ? <span className="spinner" style={{ width: '14px', height: '14px' }} /> : 'Export CSV'}
          </button>

          <button
            className="btn btn-secondary"
            onClick={() => exportFile('xlsx')}
            disabled={exporting || reportData.length === 0}
            title="Download formatted Excel spreadsheet"
          >
            {exporting ? <span className="spinner" style={{ width: '14px', height: '14px' }} /> : 'Export Excel'}
          </button>
        </div>
      </div>

      {selectedAccountObj && (
        <div
          className="glass-panel"
          style={{
            padding: '12px 18px',
            marginBottom: 'var(--space-5)',
            borderLeft: '4px solid var(--brand-accent)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
          }}
        >
          <div>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Currently viewing report for Client:</span>{' '}
            <strong style={{ color: '#fff', fontSize: '1rem' }}>{selectedAccountObj.name}</strong>{' '}
            <span className="pill" style={{ background: 'rgba(212, 169, 56, 0.16)', color: '#f5c451', border: '1px solid rgba(212, 169, 56, 0.35)', fontSize: '0.75rem' }}>
              Platform: {selectedAccountObj.bookmaker.toUpperCase()}
            </span>{' '}
            <span className="pill" style={{ background: 'rgba(34, 197, 94, 0.16)', color: '#4ade80', border: '1px solid rgba(34, 197, 94, 0.35)', fontSize: '0.75rem' }}>
              Stake Share: {(selectedAccountObj.percentage_share * 100).toFixed(0)}%
            </span>
          </div>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => setSelectedAccountId('')}
            style={{ fontSize: '0.75rem' }}
          >
            Reset to Global View
          </button>
        </div>
      )}

      {/* KPI Metrics Summary Bar */}
      <div className="kpi-grid" style={{ marginBottom: 'var(--space-5)' }}>
        <div className="glass-panel kpi-card">
          <span className="kpi-label">Total Bets</span>
          <span className="kpi-value">{totalBets}</span>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {wonBets} Won · {lostBets} Lost · {pendingBets} Awaiting Official Score
          </span>
        </div>

        <div className="glass-panel kpi-card">
          <span className="kpi-label">Win Rate</span>
          <span className="kpi-value" style={{ color: Number(winRate.replace(',', '.')) >= 50 ? 'var(--status-success)' : 'var(--text-primary)' }}>
            {winRate}%
          </span>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Auto-settled selections</span>
        </div>

        <div className="glass-panel kpi-card">
          <span className="kpi-label">{selectedAccountObj ? 'Player Total Staked' : 'Total Staked'}</span>
          <span className="kpi-value">{formatEuropeanCurrency(totalStaked)}</span>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {selectedAccountObj ? `${selectedAccountObj.name} allocation` : 'All placed bets'}
          </span>
        </div>

        <div className="glass-panel kpi-card">
          <span className="kpi-label">{selectedAccountObj ? 'Player Net P&L' : 'Net Profit / Loss'}</span>
          <span
            className="kpi-value"
            style={{ color: totalProfit >= 0 ? 'var(--status-success)' : 'var(--status-danger)' }}
          >
            {totalProfit >= 0 ? '+' : ''}{formatEuropeanCurrency(totalProfit)}
          </span>
          <span style={{ fontSize: '0.75rem', color: totalProfit >= 0 ? 'var(--status-success)' : 'var(--status-danger)' }}>
            ROI: {Number(roi.replace(',', '.')) >= 0 ? '+' : ''}{roi}%
          </span>
        </div>
      </div>

      {/* Bets Table */}
      {reportData.length === 0 && !loading ? (
        <div className="glass-panel empty-state">
          Set filters and click <strong>Generate Report</strong> to preview results
        </div>
      ) : (
        <div className="glass-panel rp-panel">
          <div className="rp-toolbar">
            <div>
              <div className="rp-title">
                Bets <span className="rp-count">{reportData.length.toLocaleString('en-US')}</span>
              </div>
              <div className="rp-hint">Results update automatically once official scores are final</div>
            </div>

            <div className="rp-cols">
              <button className="btn btn-secondary btn-sm" onClick={() => setColsOpen((o) => !o)}>
                Columns ({visibleColumns.length}/{columns.length})
              </button>
              {colsOpen && (
                <div className="rp-cols-panel">
                  <div className="rp-cols-head">
                    <span>Show columns</span>
                    <span>
                      <button className="rp-link" onClick={() => setCustomCols(null)}>Reset</button>
                      <button className="rp-link" onClick={() => setColsOpen(false)}>Done</button>
                    </span>
                  </div>
                  <div className="rp-cols-list">
                    {columns.map((col) => (
                      <label key={col} className="rp-cols-item">
                        <input
                          type="checkbox"
                          checked={visibleColumns.includes(col)}
                          onChange={() => toggleColumn(col)}
                        />
                        {COLUMN_LABELS[col] ?? col}
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="rp-table-wrap">
            <table className="data-table rp-table">
              <thead>
                <tr>
                  {visibleColumns.map((col) => (
                    <th key={col} className={NUMERIC_COLS.has(col) ? 'rp-num' : undefined}>
                      {SHORT_LABELS[col] ?? COLUMN_LABELS[col] ?? col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pageRows.map((row, i) => (
                  <tr key={`${row.signal_id ?? ''}-${row.bet_id ?? ''}-${i}`}>
                    {visibleColumns.map((col) => (
                      <td key={col} className={NUMERIC_COLS.has(col) ? 'rp-num' : undefined}>
                        {renderCell(col, row)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rp-pager">
            <span>
              {reportData.length === 0
                ? 'No rows'
                : `${(safePage * PAGE_SIZE + 1).toLocaleString('en-US')}–${Math.min((safePage + 1) * PAGE_SIZE, reportData.length).toLocaleString('en-US')} of ${reportData.length.toLocaleString('en-US')}`}
            </span>
            <div className="rp-pager-btns">
              <button className="btn btn-secondary btn-sm" onClick={() => setPage(0)} disabled={safePage === 0}>First</button>
              <button className="btn btn-secondary btn-sm" onClick={() => setPage(safePage - 1)} disabled={safePage === 0}>Previous</button>
              <span className="rp-pager-page">Page {safePage + 1} of {totalPages}</span>
              <button className="btn btn-secondary btn-sm" onClick={() => setPage(safePage + 1)} disabled={safePage >= totalPages - 1}>Next</button>
              <button className="btn btn-secondary btn-sm" onClick={() => setPage(totalPages - 1)} disabled={safePage >= totalPages - 1}>Last</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
