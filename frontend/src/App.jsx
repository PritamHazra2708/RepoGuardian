import { useCallback, useEffect, useMemo, useState } from 'react'

const API_BASE = (import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000').replace(/\/$/, '')
const DEFAULT_REPO = 'https://github.com/PritamHazra2708/The-Biriyani-Canteen'
const RECENT_ANALYSIS_IDS_KEY = 'repoguardian.recentAnalysisIds'
const MAX_RECENT_ANALYSES = 12

const NAV = [
  { id: 'overview', label: 'Overview', icon: 'overview' },
  { id: 'findings', label: 'Findings', icon: 'findings' },
  { id: 'dependencies', label: 'Dependencies', icon: 'dependencies' },
  { id: 'tree', label: 'Repository tree', icon: 'tree' },
  { id: 'investigate', label: 'Bug investigator', icon: 'bug' },
  { id: 'issues', label: 'Issue drafts', icon: 'draft' },
]

const AGENT_COLORS = {
  architecture: 'violet', code_review: 'blue', security: 'red', testing: 'amber',
  documentation: 'mint', dependencies: 'pink',
}

async function api(path, options = {}) {
  let response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
    })
  } catch {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'this frontend origin'
    throw new Error(`The API at ${API_BASE} could not be reached from ${origin}. Check that the backend is running and CORS allows this frontend origin.`)
  }
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    const detail = typeof body.detail === 'string' ? body.detail : `Request failed (${response.status})`
    throw new Error(detail)
  }
  return body
}

function readRecentAnalysisIds() {
  try {
    const stored = localStorage.getItem(RECENT_ANALYSIS_IDS_KEY)
    if (stored === null) return null
    const ids = JSON.parse(stored)
    return Array.isArray(ids)
      ? [...new Set(ids.filter(id => typeof id === 'string'))].slice(0, MAX_RECENT_ANALYSES)
      : null
  } catch {
    return null
  }
}

function writeRecentAnalysisIds(ids) {
  try {
    localStorage.setItem(RECENT_ANALYSIS_IDS_KEY, JSON.stringify(ids.slice(0, MAX_RECENT_ANALYSES)))
  } catch { /* Keep the dashboard usable if browser storage is unavailable. */ }
}

function visibleRecentAnalyses(serverReports) {
  const savedIds = readRecentAnalysisIds()
  const reportsById = new Map(serverReports.map(report => [report.analysis_id, report]))
  const visible = savedIds === null
    ? serverReports
    : savedIds.map(id => reportsById.get(id)).filter(Boolean)
  writeRecentAnalysisIds(visible.map(report => report.analysis_id))
  return visible
}

function Icon({ name, size = 18 }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }
  const shapes = {
    overview: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></>,
    findings: <><path d="M12 3.8 21 20H3L12 3.8Z"/><path d="M12 9v4.5M12 17h.01"/></>,
    dependencies: <><circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="12" cy="18" r="2.5"/><path d="m8 7.3 2.7 8M16 7.3l-2.7 8M8.5 6h7"/></>,
    tree: <><rect x="3.5" y="4" width="7" height="5" rx="1.2"/><rect x="13.5" y="15" width="7" height="5" rx="1.2"/><path d="M7 9v4a2 2 0 0 0 2 2h7M16.5 12v3"/></>,
    bug: <><path d="M8 9h8v7a4 4 0 0 1-8 0V9ZM9 5l1.5 2M15 5l-1.5 2M5 12h3M16 12h3M5 17h3M16 17h3"/><path d="M10 3.5c.5 1 1.2 1.5 2 1.5s1.5-.5 2-1.5"/></>,
    draft: <><path d="M13 3.5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10Z"/><path d="M13 3.5V10h7M8 14h8M8 17.5h6"/></>,
    arrow: <><path d="M5 12h14M13 6l6 6-6 6"/></>,
    external: <><path d="M13 5h6v6M19 5l-9 9"/><path d="M18 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></>,
    chevron: <path d="m9 18 6-6-6-6"/>,
    down: <path d="m7 10 5 5 5-5"/>,
    search: <><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/></>,
    download: <><path d="M12 3v12M7 10l5 5 5-5M4 20h16"/></>,
    copy: <><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></>,
    refresh: <><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.5 9a7 7 0 0 1 11.8-2L20 12M4 12l2.7 5a7 7 0 0 0 11.8-2"/></>,
    spark: <><path d="m12 3 1.6 5.4L19 10l-5.4 1.6L12 17l-1.6-5.4L5 10l5.4-1.6L12 3Z"/><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z"/></>,
    shield: <><path d="M12 3 20 6v5c0 5-3.4 8.2-8 10-4.6-1.8-8-5-8-10V6l8-3Z"/><path d="m9 12 2 2 4-4"/></>,
  }
  return <svg {...common}>{shapes[name] || shapes.spark}</svg>
}

function Badge({ children, tone = 'neutral', dot = false }) {
  return <span className={`badge badge-${tone}`}>{dot && <i />}{children}</span>
}

function BrandMark() {
  return <div className="brand-mark"><Icon name="shield" size={21} /><span className="brand-spark">✦</span></div>
}

function SectionTitle({ eyebrow, title, description, action }) {
  return <div className="section-title"><div><div className="eyebrow">{eyebrow}</div><h2>{title}</h2>{description && <p>{description}</p>}</div>{action}</div>
}

function EmptyState({ icon, title, children }) {
  return <div className="empty-state"><div className="empty-icon"><Icon name={icon} size={22} /></div><h3>{title}</h3><p>{children}</p></div>
}

function getTreeItems(entries = []) {
  const root = { name: '.', path: '', type: 'tree', children: new Map() }
  for (const entry of entries) {
    if (!entry?.path) continue
    const parts = entry.path.split('/').filter(Boolean)
    let current = root
    parts.forEach((part, index) => {
      if (!current.children.has(part)) current.children.set(part, { name: part, path: parts.slice(0, index + 1).join('/'), type: index === parts.length - 1 ? entry.type : 'tree', children: new Map(), size: index === parts.length - 1 ? entry.size : undefined })
      current = current.children.get(part)
      if (index === parts.length - 1 && entry.type === 'tree') current.type = 'tree'
    })
  }
  const sort = node => [...node.children.values()].sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'tree' ? -1 : 1)).map(child => ({ ...child, children: sort(child) }))
  return sort(root)
}

function TreeNode({ node, depth = 0 }) {
  const [open, setOpen] = useState(depth < 1)
  const folder = node.type === 'tree'
  return <div>
    <button className="tree-row" style={{ paddingLeft: `${16 + depth * 20}px` }} onClick={() => folder && setOpen(value => !value)}>
      <span className={`tree-chevron ${open ? 'is-open' : ''}`}>{folder ? <Icon name="chevron" size={13} /> : null}</span>
      <span className={`file-icon ${folder ? 'folder-icon' : 'document-icon'}`}>{folder ? '▰' : '·'}</span>
      <span className="tree-name">{node.name}</span>
      {!folder && node.size > 0 && <span className="tree-size">{formatBytes(node.size)}</span>}
    </button>
    {folder && open && node.children.map(child => <TreeNode key={child.path} node={child} depth={depth + 1} />)}
  </div>
}

function formatBytes(value) {
  if (!Number.isFinite(value) || value < 0) return ''
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / 1024 / 1024).toFixed(1)} MB`
}

function formatDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

function getRiskTone(value) {
  return ({ critical: 'red', high: 'red', medium: 'amber', low: 'mint', informational: 'blue', info: 'blue' })[String(value || '').toLowerCase()] || 'neutral'
}

function Sidebar({ page, onNavigate, backendOnline, services, report }) {
  return <aside className="sidebar">
    <div className="brand"><BrandMark /><div><strong>RepoGuardian</strong><span>ENGINEERING INTELLIGENCE</span></div></div>
    <div className="workspace-switch"><div className="workspace-avatar">RG</div><div className="workspace-meta"><strong>Personal workspace</strong><span>Free workspace</span></div><Icon name="down" size={15} /></div>
    <div className="nav-caption">WORKSPACE</div>
    <nav className="side-nav" aria-label="Main navigation">{NAV.map(item => <button key={item.id} className={`nav-link ${page === item.id ? 'active' : ''}`} onClick={() => onNavigate(item.id)}><Icon name={item.icon} size={17} /><span>{item.label}</span>{item.id === 'findings' && report?.findings?.length > 0 && <small>{report.findings.length}</small>}</button>)}</nav>
    <div className="sidebar-bottom">
      <div className="agent-health"><div className="health-title"><span>AGENT TEAM</span><Badge tone={backendOnline ? 'mint' : 'red'} dot>{backendOnline ? 'Online' : 'Offline'}</Badge></div><div className="agent-health-line"><span className="health-pulse" />{services?.gemini === 'configured' ? 'Gemini key configured' : 'Heuristic engine ready'}</div><div className="agent-health-line"><span className="health-pulse muted" />{services?.report_storage === 'mongodb' ? 'MongoDB configured' : 'Local report storage'}</div></div>
      <div className="profile"><div className="profile-avatar">P</div><div><strong>Developer</strong><span>Local environment</span></div><span className="profile-more">···</span></div>
    </div>
  </aside>
}

function App() {
  const [page, setPage] = useState('overview')
  const [repoUrl, setRepoUrl] = useState(() => localStorage.getItem('repoguardian.repoUrl') || DEFAULT_REPO)
  const [report, setReport] = useState(null)
  const [history, setHistory] = useState([])
  const [services, setServices] = useState(null)
  const [backendOnline, setBackendOnline] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [lastAction, setLastAction] = useState('')
  const [query, setQuery] = useState('')
  const [severityFilter, setSeverityFilter] = useState('all')
  const [bugDescription, setBugDescription] = useState('')
  const [investigation, setInvestigation] = useState(null)
  const [issueType, setIssueType] = useState('engineering task')
  const [issueTitle, setIssueTitle] = useState('')
  const [issueDescription, setIssueDescription] = useState('')
  const [issueFinding, setIssueFinding] = useState(null)
  const [issueDraft, setIssueDraft] = useState(null)
  const [copied, setCopied] = useState(false)

  const refreshHistory = useCallback(async () => {
    try {
      const data = await api('/api/analyses?limit=12')
      const recent = visibleRecentAnalyses(data.analyses || [])
      setHistory(recent)
      return recent
    } catch {
      return []
    }
  }, [])

  useEffect(() => {
    let mounted = true
    Promise.allSettled([api('/health'), refreshHistory()]).then(async ([healthResult, historyResult]) => {
      if (!mounted) return
      if (healthResult.status === 'fulfilled') {
        setBackendOnline(true)
        setServices(healthResult.value.services)
      }
      if (historyResult.status === 'fulfilled') {
        const saved = historyResult.value
        if (saved.length) {
          try {
            const latest = await api(`/api/analyses/${encodeURIComponent(saved[0].analysis_id)}`)
            if (mounted) setReport(latest)
          } catch { /* History remains available even if an older report cannot load. */ }
        }
      }
    })
    return () => { mounted = false }
  }, [refreshHistory])

  useEffect(() => { localStorage.setItem('repoguardian.repoUrl', repoUrl) }, [repoUrl])

  const findings = report?.findings || []
  const filteredFindings = useMemo(() => findings.filter(item => {
    const matchesSeverity = severityFilter === 'all' || item.severity === severityFilter
    const text = `${item.title} ${item.file_path || ''} ${item.agent || ''} ${item.evidence || ''}`.toLowerCase()
    return matchesSeverity && text.includes(query.toLowerCase())
  }), [findings, severityFilter, query])
  const dependencyScan = report?.coverage?.dependency_scan
  const vulnerablePackages = dependencyScan?.vulnerable_packages || []
  const severityCounts = useMemo(() => findings.reduce((acc, finding) => { acc[finding.severity] = (acc[finding.severity] || 0) + 1; return acc }, {}), [findings])

  async function runAnalysis(event) {
    event?.preventDefault()
    setError('')
    setBusy('analysis')
    setLastAction('analysis')
    try {
      const data = await api('/api/analyses', { method: 'POST', body: JSON.stringify({ repository_url: repoUrl.trim() }) })
      setReport(data)
      setBackendOnline(true)
      if (data.storage) setServices(current => ({ ...(current || {}), report_storage: data.storage }))
      const nextHistory = [data, ...history.filter(item => item.analysis_id !== data.analysis_id)].slice(0, MAX_RECENT_ANALYSES)
      setHistory(nextHistory)
      writeRecentAnalysisIds(nextHistory.map(item => item.analysis_id))
      setPage('overview')
    } catch (reason) {
      setError(reason.message)
    } finally { setBusy('') }
  }

  async function loadReport(item) {
    if (!item?.analysis_id) return
    setBusy('history')
    setError('')
    try {
      const data = await api(`/api/analyses/${encodeURIComponent(item.analysis_id)}`)
      setReport(data)
      setRepoUrl(data.repository?.url || repoUrl)
      setPage('overview')
    } catch (reason) { setError(reason.message) } finally { setBusy('') }
  }

  function removeRecent(analysisId) {
    const nextHistory = history.filter(item => item.analysis_id !== analysisId)
    setHistory(nextHistory)
    writeRecentAnalysisIds(nextHistory.map(item => item.analysis_id))
  }

  async function runInvestigation(event) {
    event.preventDefault()
    setError('')
    setBusy('investigation')
    setLastAction('investigation')
    try {
      setInvestigation(await api('/api/investigations', { method: 'POST', body: JSON.stringify({ repository_url: repoUrl.trim(), bug_description: bugDescription.trim() }) }))
    } catch (reason) { setError(reason.message) } finally { setBusy('') }
  }

  async function createIssueDraft(event) {
    event.preventDefault()
    setError('')
    setBusy('issue')
    setLastAction('issue')
    try {
      setIssueDraft(await api('/api/issues/drafts', { method: 'POST', body: JSON.stringify({ repository_url: repoUrl.trim(), issue_type: issueType, title: issueTitle.trim() || null, description: issueDescription.trim(), finding: issueFinding }) }))
    } catch (reason) { setError(reason.message) } finally { setBusy('') }
  }

  function draftFromFinding(finding) {
    setIssueFinding(finding)
    setIssueType(finding.severity === 'high' || finding.severity === 'critical' ? 'security' : 'engineering task')
    setIssueTitle(finding.title)
    setIssueDescription(`${finding.title}\n\n${finding.evidence || ''}\n\nSuggested next step: ${finding.recommendation || 'Review this finding and define an appropriate fix.'}`.trim())
    setIssueDraft(null)
    setPage('issues')
  }

  async function exportReport() {
    if (!report) return
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `repoguardian-${report.repository?.name || 'report'}-${report.analysis_id.slice(0, 8)}.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  async function copyIssueDraft() {
    if (!issueDraft) return
    try {
      await navigator.clipboard.writeText(`## ${issueDraft.title}\n\n${issueDraft.body}`)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch { setError('Clipboard access was blocked by the browser. Select and copy the issue text instead.') }
  }

  const activeTitle = NAV.find(item => item.id === page)?.label || 'Overview'
  const repoName = report?.repository?.full_name || repoUrl.replace('https://github.com/', '').replace(/\/$/, '')

  return <div className="app-shell">
    <Sidebar page={page} onNavigate={setPage} backendOnline={backendOnline} services={services} report={report} />
    <main className="main-panel">
      <header className="topbar"><div className="breadcrumbs"><span>Workspace</span><Icon name="chevron" size={13} /><strong>{activeTitle}</strong></div><div className="topbar-actions"><span className="topbar-repo"><span className="repo-dot" />{repoName}</span><button className="icon-button" title="Refresh analysis" onClick={() => report ? runAnalysis() : refreshHistory()}><Icon name="refresh" size={17} /></button><div className="top-avatar">P</div></div></header>
      <div className="page-content">
        <section className="welcome-row"><div><div className="eyebrow"><span className="eyebrow-line" />REPOSITORY INTELLIGENCE</div><h1>{page === 'overview' ? <>See the risks<br /><span>before they ship.</span></> : activeTitle}</h1><p className="welcome-copy">{page === 'overview' ? 'Your AI engineering team is ready to investigate a repository.' : page === 'findings' ? 'A prioritized view of code quality, security, testing, and documentation signals.' : page === 'dependencies' ? 'Known advisory matches for exact dependency versions found in repository manifests.' : page === 'tree' ? 'Explore the default branch structure captured for this analysis.' : page === 'investigate' ? 'Trace a reported bug to likely files, causes, and a proposed fix.' : 'Turn an engineering concern or finding into a reviewable GitHub issue draft.'}</p></div><div className="welcome-meta"><Badge tone={backendOnline ? 'mint' : 'red'} dot>{backendOnline ? 'API connected' : 'API offline'}</Badge>{report && <span className="meta-updated">Last scan · {formatDate(report.created_at)}</span>}</div></section>

        <form className="scan-card" onSubmit={runAnalysis}>
          <div className="scan-card-head"><div className="scan-icon"><Icon name="spark" size={19} /></div><div><strong>Start a repository review</strong><span>Six specialist agents. One clear engineering report.</span></div><div className="scan-engine"><span className="engine-dot" />{services?.gemini === 'configured' ? 'Gemini configured' : 'AI analysis ready'}</div></div>
          <div className="scan-form-row"><div className="repo-input-wrap"><span className="github-mark">⌘</span><input aria-label="GitHub repository URL" type="url" required minLength="12" value={repoUrl} onChange={event => setRepoUrl(event.target.value)} placeholder="https://github.com/owner/repository" /></div><button type="submit" className="primary-button" disabled={Boolean(busy)}>{busy === 'analysis' ? <><span className="spinner" />Analyzing…</> : <>Analyze repository <Icon name="arrow" size={17} /></>}</button></div>
          <div className="scan-foot"><span><Icon name="shield" size={13} />Read-only analysis</span><span>Architecture · Code · Security · Testing · Docs · Dependencies</span><span>~1–3 minutes</span></div>
        </form>

        {error && <div className="error-banner" role="alert"><span className="error-sign">!</span><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss error">×</button></div>}

        {report && <section className="report-toolbar"><div className="report-repo"><div className="repo-avatar">{(report.repository?.name || 'R').slice(0, 1).toUpperCase()}</div><div><div className="report-repo-name">{report.repository?.full_name || repoName}<a href={report.repository?.url || repoUrl} target="_blank" rel="noreferrer" aria-label="Open repository"><Icon name="external" size={14} /></a></div><div className="report-repo-sub">{report.revision?.branch || 'default branch'} <span>·</span> {report.revision?.sha?.slice(0, 8) || 'revision unavailable'} <span>·</span> Scanned {formatDate(report.created_at)}</div></div></div><div className="report-actions"><Badge tone={report.analysis_mode === 'gemini' ? 'violet' : report.analysis_mode === 'hybrid' ? 'blue' : 'amber'}>{report.analysis_mode === 'gemini' ? 'Gemini analysis' : report.analysis_mode === 'hybrid' ? 'Hybrid analysis' : 'Heuristic mode'}</Badge><button className="secondary-button compact" onClick={exportReport}><Icon name="download" size={15} />Export JSON</button></div></section>}

        {report && <div className="content-tabs" role="tablist" aria-label="Report sections">{['overview', 'findings', 'dependencies', 'tree'].map(id => <button key={id} role="tab" aria-selected={page === id} className={page === id ? 'selected' : ''} onClick={() => setPage(id)}>{id === 'tree' ? 'Repository tree' : id[0].toUpperCase() + id.slice(1)}{id === 'findings' && <span className="tab-count">{findings.length}</span>}</button>)}</div>}

        {!report && page === 'overview' && <GettingStarted loading={busy === 'analysis'} backendOnline={backendOnline} />}

        {page === 'overview' && report && <Overview report={report} findings={findings} severityCounts={severityCounts} vulnerablePackages={vulnerablePackages} history={history} busy={busy} onNavigate={setPage} onLoadReport={loadReport} onRemoveRecent={removeRecent} onDraft={draftFromFinding} />}
        {page === 'findings' && <FindingsPage findings={filteredFindings} total={findings.length} query={query} setQuery={setQuery} severityFilter={severityFilter} setSeverityFilter={setSeverityFilter} onDraft={draftFromFinding} report={report} />}
        {page === 'dependencies' && <DependenciesPage scan={dependencyScan} report={report} packages={vulnerablePackages} />}
        {page === 'tree' && <TreePage report={report} />}
        {page === 'investigate' && <InvestigatorPage repoUrl={repoUrl} description={bugDescription} setDescription={setBugDescription} onSubmit={runInvestigation} investigation={investigation} busy={busy === 'investigation'} onDraft={draftFromFinding} />}
        {page === 'issues' && <IssuesPage issueType={issueType} setIssueType={setIssueType} title={issueTitle} setTitle={setIssueTitle} description={issueDescription} setDescription={setIssueDescription} issueFinding={issueFinding} onSubmit={createIssueDraft} draft={issueDraft} busy={busy === 'issue'} onCopy={copyIssueDraft} copied={copied} />}

        {history.length > 0 && <section className="history-section"><div className="history-heading"><div><div className="eyebrow">YOUR WORKSPACE</div><h3>Recent analyses</h3></div><span>{history.length} saved</span></div><div className="history-list">{history.slice(0, 4).map(item => <div className="history-item-row" key={item.analysis_id}><button className={`history-item ${report?.analysis_id === item.analysis_id ? 'current' : ''}`} onClick={() => loadReport(item)} disabled={busy === 'history'}><span className="history-repo-icon">{(item.repository?.name || 'R').slice(0, 1).toUpperCase()}</span><span className="history-name"><strong>{item.repository?.full_name || item.repository?.name || 'Repository'}</strong><small>{formatDate(item.created_at)} · {item.coverage?.file_count || 0} files</small></span><Badge tone={getRiskTone(item.overall_risk)}>{item.overall_risk || 'pending'}</Badge><Icon name="chevron" size={15} /></button><button className="recent-remove-button" onClick={() => removeRecent(item.analysis_id)} aria-label={`Remove ${item.repository?.full_name || item.repository?.name || 'repository'} from recents`} title="Remove from recents"><span aria-hidden="true">×</span></button></div>)}</div></section>}

        <footer className="page-footer"><span>RepoGuardian <span className="footer-dot">·</span> AI-assisted engineering review</span><span>Findings are signals for human review</span></footer>
      </div>
    </main>
  </div>
}

function GettingStarted({ loading, backendOnline }) {
  const cards = [
    { number: '01', icon: 'overview', title: 'Map the architecture', text: 'Understand the stack, entry points, and how the repository is organized.' },
    { number: '02', icon: 'shield', title: 'Find risks early', text: 'Review code patterns, security signals, test gaps, and package advisories.' },
    { number: '03', icon: 'draft', title: 'Plan what comes next', text: 'Investigate a bug or turn a finding into a GitHub issue draft.' },
  ]
  return <div className="getting-started"><div className="getting-label"><span className="orbit-mark"><Icon name="spark" size={17} /></span><span>One repository. Six focused agents.</span><span className="label-rule" /></div><div className="intro-cards">{cards.map(card => <div className="intro-card" key={card.number}><div className="intro-card-top"><Icon name={card.icon} size={18} /><span>{card.number}</span></div><strong>{card.title}</strong><p>{card.text}</p></div>)}</div><div className="getting-note"><div><span className={`note-dot ${backendOnline ? '' : 'offline'}`} />{backendOnline ? 'Connected to your local API' : 'Start the backend API to begin your first review'}</div><span>{loading ? 'Your agents are reviewing…' : 'Public GitHub repositories supported'}</span></div></div>
}

function Overview({ report, findings, severityCounts, vulnerablePackages, history, busy, onNavigate, onLoadReport, onRemoveRecent, onDraft }) {
  const coverage = report.coverage || {}
  const agents = report.agents || []
  return <>
    <section className="summary-grid">
      <div className="summary-card risk-card"><div className="summary-card-label">OVERALL RISK <span className="info-dot">i</span></div><div className="risk-main"><div className={`risk-symbol risk-${getRiskTone(report.overall_risk)}`}><Icon name="shield" size={20} /></div><strong>{(report.overall_risk || 'unknown').replace(/^./, char => char.toUpperCase())}</strong><Badge tone={getRiskTone(report.overall_risk)} dot>AI assessed</Badge></div><p>{findings.length} review signals across {agents.length} specialist agents</p></div>
      <div className="summary-card"><div className="summary-card-label">REPOSITORY SIZE</div><div className="metric-number">{coverage.file_count ?? '—'}<span>files</span></div><p>{coverage.directory_count ?? 0} directories captured</p><div className="mini-bars"><i style={{ height: '38%' }} /><i style={{ height: '57%' }} /><i style={{ height: '46%' }} /><i style={{ height: '72%' }} /><i style={{ height: '62%' }} /><i style={{ height: '88%' }} /><i style={{ height: '67%' }} /><i style={{ height: '100%' }} /><i style={{ height: '75%' }} /><i style={{ height: '92%' }} /><i style={{ height: '70%' }} /></div></div>
      <div className="summary-card"><div className="summary-card-label">CODE REVIEWED</div><div className="metric-number">{coverage.files_reviewed_for_content ?? 0}<span>files</span></div><p>Source files inspected for content</p><div className="coverage-track"><span style={{ width: `${coverage.file_count ? Math.min(100, (coverage.files_reviewed_for_content / coverage.file_count) * 100) : 0}%` }} /></div><div className="coverage-caption">Content review coverage</div></div>
      <div className="summary-card"><div className="summary-card-label">DEPENDENCY ALERTS</div><div className="metric-number">{vulnerablePackages.length}<span>packages</span></div><p>{report.coverage?.dependency_scan?.package_count ?? 0} exact versions checked</p><div className="dep-pill"><span className="dep-pill-dot" />{report.coverage?.dependency_scan?.vulnerability_check || 'not scanned'}</div></div>
    </section>

    <section className="overview-grid"><div className="panel priority-panel"><div className="panel-heading"><div><div className="eyebrow">LEAD ENGINEER BRIEFING</div><h3>Executive summary</h3></div><Badge tone={report.analysis_mode === 'gemini' ? 'violet' : 'amber'}>{report.analysis_mode}</Badge></div><p className="executive-copy">{report.executive_summary || 'Analysis completed. Review the findings below for details.'}</p><div className="priority-divider" /><div className="priority-title"><span className="priority-bullet">↗</span> Recommended next steps</div><ol className="priority-list">{(report.top_priorities || []).length ? report.top_priorities.slice(0, 4).map((priority, index) => <li key={index}><span>{String(index + 1).padStart(2, '0')}</span>{priority}</li>) : <li><span>01</span>Review the findings and validate their evidence in context.</li>}</ol></div>
      <div className="panel severity-panel"><div className="panel-heading"><div><div className="eyebrow">FINDING BREAKDOWN</div><h3>Signals to review</h3></div><button className="text-button" onClick={() => onNavigate('findings')}>View all <Icon name="arrow" size={14} /></button></div><div className="severity-list">{[['critical', 'Critical', 'red'], ['high', 'High', 'red'], ['medium', 'Medium', 'amber'], ['low', 'Low', 'mint'], ['info', 'Informational', 'blue']].map(([key, label, tone]) => <button key={key} className="severity-row" onClick={() => { onNavigate('findings'); }}><span className={`severity-dot ${tone}`} /><span>{label}</span><div className="severity-track"><i className={tone} style={{ width: `${findings.length ? Math.max(4, ((severityCounts[key] || 0) / findings.length) * 100) : 0}%` }} /></div><strong>{severityCounts[key] || 0}</strong></button>)}</div><div className="severity-foot">Severity is an agent assessment. Confirm against your runtime and threat model.</div></div></section>

    <section className="panel agents-panel"><div className="panel-heading"><div><div className="eyebrow">SPECIALIST REVIEW</div><h3>Your engineering team</h3></div><span className="agent-complete"><span className="health-pulse" />{agents.filter(agent => agent.status === 'completed').length} / 6 completed</span></div><div className="agent-grid">{agents.map(agent => <div className="agent-card" key={agent.id}><div className={`agent-mark agent-${AGENT_COLORS[agent.id] || 'violet'}`}><Icon name={agent.id === 'security' ? 'shield' : agent.id === 'dependencies' ? 'dependencies' : agent.id === 'testing' ? 'bug' : agent.id === 'documentation' ? 'draft' : agent.id === 'architecture' ? 'tree' : 'findings'} size={17} /></div><div className="agent-card-copy"><div className="agent-card-name">{agent.name}<span className="agent-check">✓</span></div><p>{agent.summary || 'Agent completed its review.'}</p><span className="agent-engine">{agent.findings?.length || 0} signals <span>·</span> {agent.engine || 'heuristic'}</span></div></div>)}</div></section>

    <section className="overview-grid lower-grid"><div className="panel findings-panel"><div className="panel-heading"><div><div className="eyebrow">PRIORITIZED SIGNALS</div><h3>Needs your attention</h3></div><button className="text-button" onClick={() => onNavigate('findings')}>All findings <Icon name="arrow" size={14} /></button></div>{findings.length ? <div className="compact-findings">{findings.slice(0, 4).map(finding => <FindingRow key={finding.id} finding={finding} onDraft={onDraft} compact />)}</div> : <div className="all-clear"><span>✓</span><div><strong>No findings returned</strong><p>Review agent summaries for coverage notes.</p></div></div>}</div>
      <div className="panel history-panel"><div className="panel-heading"><div><div className="eyebrow">PICK UP WHERE YOU LEFT OFF</div><h3>Recent runs</h3></div><button className="text-button" onClick={() => history[0] && onLoadReport(history[0])} disabled={busy === 'history'}>Refresh <Icon name="refresh" size={14} /></button></div>{history.length ? <div className="mini-history">{history.slice(0, 3).map(item => <div className="mini-history-row" key={item.analysis_id}><button className="mini-history-open" onClick={() => onLoadReport(item)} disabled={busy === 'history'}><span className="mini-history-icon">{(item.repository?.name || 'R')[0].toUpperCase()}</span><span><strong>{item.repository?.full_name || item.repository?.name}</strong><small>{formatDate(item.created_at)}</small></span><Badge tone={getRiskTone(item.overall_risk)}>{item.overall_risk}</Badge></button><button className="recent-remove-button mini-history-remove" onClick={() => onRemoveRecent(item.analysis_id)} aria-label={`Remove ${item.repository?.full_name || item.repository?.name || 'repository'} from recents`} title="Remove from recents"><span aria-hidden="true">×</span></button></div>)}</div> : <p className="muted-copy">Your saved analyses will appear here.</p>}</div></section>
  </>
}

function FindingRow({ finding, onDraft, compact = false }) {
  const tone = getRiskTone(finding.severity)
  return <article className={`finding-row ${compact ? 'compact' : ''}`}><div className={`finding-severity ${tone}`}><span /></div><div className="finding-content"><div className="finding-title-line"><strong>{finding.title}</strong><Badge tone={tone}>{finding.severity}</Badge></div><div className="finding-meta"><span className="finding-agent">{finding.agent?.replaceAll('_', ' ') || finding.category}</span>{finding.file_path && <><span>·</span><code>{finding.file_path}{finding.line ? `:${finding.line}` : ''}</code></>}</div>{!compact && finding.evidence && <p className="finding-evidence">{finding.evidence}</p>}{!compact && finding.recommendation && <div className="finding-recommendation"><span>Recommendation</span>{finding.recommendation}</div>}</div><button className="finding-draft" onClick={() => onDraft(finding)} title="Draft a GitHub issue"><Icon name="draft" size={16} /><span>Draft issue</span></button></article>
}

function FindingsPage({ findings, total, query, setQuery, severityFilter, setSeverityFilter, onDraft, report }) {
  return <section className="page-section"><SectionTitle eyebrow="AGENT OUTPUT" title="Findings" description={report ? `${total} signals identified across ${report.agents?.length || 0} agents. Validate evidence before acting.` : 'Run a repository analysis to populate prioritized findings.'} action={report && <Badge tone="blue">{total} total</Badge>} />{!report ? <EmptyState icon="findings" title="No analysis loaded">Start a review to see code, security, and testing signals.</EmptyState> : <><div className="filter-bar"><div className="search-field"><Icon name="search" size={16} /><input placeholder="Search findings or files…" value={query} onChange={event => setQuery(event.target.value)} /></div><div className="filter-chips">{['all', 'critical', 'high', 'medium', 'low', 'info'].map(level => <button key={level} className={severityFilter === level ? 'active' : ''} onClick={() => setSeverityFilter(level)}>{level === 'all' ? 'All severities' : level}</button>)}</div></div><div className="finding-list">{findings.length ? findings.map(finding => <FindingRow key={finding.id} finding={finding} onDraft={onDraft} />) : <EmptyState icon="search" title="No matching findings">Try another search or severity filter.</EmptyState>}</div></>}</section>
}

function DependenciesPage({ scan, report, packages }) {
  return <section className="page-section"><SectionTitle eyebrow="PACKAGE RISK" title="Dependency analysis" description="Exact versions from supported manifests are checked against OSV.dev advisories." action={scan && <Badge tone={scan.status === 'available' ? 'mint' : 'amber'} dot>{scan.vulnerability_check || scan.status}</Badge>} />{!report ? <EmptyState icon="dependencies" title="No dependency scan loaded">Run a repository analysis to inspect supported package manifests.</EmptyState> : <><div className="dep-summary-grid"><div className="dep-stat"><span>Packages checked</span><strong>{scan?.package_count ?? 0}</strong></div><div className="dep-stat"><span>Packages with matches</span><strong className={packages.length ? 'text-red' : ''}>{packages.length}</strong></div><div className="dep-stat"><span>Manifests detected</span><strong>{scan?.manifest_files?.length ?? 0}</strong></div><div className="dep-stat"><span>Lookup source</span><strong className="dep-source">{scan?.source || 'OSV.dev'}</strong></div></div><div className="panel dependency-panel"><div className="panel-heading"><div><div className="eyebrow">ADVISORY MATCHES</div><h3>Packages to review</h3></div><span className="table-count">{packages.length} packages</span></div>{packages.length ? <div className="table-scroll"><table><thead><tr><th>PACKAGE</th><th>VERSION</th><th>ECOSYSTEM</th><th>RISK</th><th>ADVISORY</th></tr></thead><tbody>{packages.map((pkg, index) => { const vulnerability = pkg.vulnerabilities?.[0] || pkg; return <tr key={`${pkg.name}-${pkg.version}-${index}`}><td><strong className="package-name">{pkg.name}</strong><small>{pkg.scope || pkg.relationship || ''}</small></td><td><code>{pkg.version || '—'}</code></td><td>{pkg.ecosystem || '—'}</td><td><Badge tone={getRiskTone(pkg.severity || vulnerability.severity)}>{pkg.severity || vulnerability.severity || 'Review'}</Badge></td><td><span className="advisory-name">{vulnerability.summary || vulnerability.id || pkg.id || 'Known advisory match'}</span>{vulnerability.url && <a className="advisory-link" href={vulnerability.url} target="_blank" rel="noreferrer"><Icon name="external" size={13} /></a>}</td></tr>})}</tbody></table></div> : <EmptyState icon="shield" title={scan?.vulnerability_check === 'unavailable' ? 'Advisory lookup unavailable' : 'No advisory matches returned'}>{scan?.notes?.join(' ') || 'No vulnerable package versions were returned by the advisory scan. This is not a guarantee that every dependency is risk free.'}</EmptyState>}</div>{scan?.notes?.length > 0 && <div className="notice-box"><span>ⓘ</span><div><strong>Coverage notes</strong><p>{scan.notes.join(' ')}</p></div></div>}<div className="source-note">Package advisory matches need review against the package’s use, platform, and deployment context. <a href="https://osv.dev" target="_blank" rel="noreferrer">About OSV.dev <Icon name="external" size={12} /></a></div></>}</section>
}

function TreePage({ report }) {
  const tree = useMemo(() => getTreeItems(report?.structure), [report?.structure])
  return <section className="page-section"><SectionTitle eyebrow="PROJECT MAP" title="Repository tree" description="File and folder paths from the analyzed default branch revision." action={report && <Badge tone="neutral">{report.coverage?.file_count || 0} files · {report.coverage?.directory_count || 0} folders</Badge>} />{!report ? <EmptyState icon="tree" title="No repository tree loaded">Run a repository analysis to see the file and folder structure.</EmptyState> : <div className="panel tree-panel"><div className="tree-header"><span><span className="tree-root-icon">⌂</span>{report.repository?.name || 'repository'}</span><span>{report.revision?.branch || 'default branch'}</span></div>{tree.length ? <div className="tree-content">{tree.map(node => <TreeNode key={node.path} node={node} />)}</div> : <EmptyState icon="tree" title="Tree is unavailable">Run a fresh scan to capture the repository structure in this report.</EmptyState>}</div>}</section>
}

function InvestigatorPage({ repoUrl, description, setDescription, onSubmit, investigation, busy, onDraft }) {
  return <section className="page-section"><SectionTitle eyebrow="BUG TRIAGE" title="Investigate a bug" description="Describe the behavior. RepoGuardian will search relevant files and map likely causes." /><div className="investigator-grid"><form className="panel investigator-form" onSubmit={onSubmit}><div className="form-field"><label>Repository</label><div className="readonly-repo"><span>⌘</span><strong>{repoUrl.replace('https://github.com/', '')}</strong><Badge tone="mint">read-only</Badge></div></div><div className="form-field"><label htmlFor="bug-description">What is going wrong?</label><textarea id="bug-description" required minLength="10" maxLength="5000" rows="7" placeholder="Example: Orders remain in pending after the admin marks them ready. The customer view does not update…" value={description} onChange={event => setDescription(event.target.value)} /><small>Include what you expected, what happened, and any error message.</small></div><button className="primary-button" type="submit" disabled={busy || description.trim().length < 10}>{busy ? <><span className="spinner" />Tracing code paths…</> : <>Investigate bug <Icon name="arrow" size={17} /></>}</button><div className="form-assurance"><Icon name="shield" size={14} />The proposed fix is a draft and is never applied.</div></form><div className="investigator-aside"><div className="aside-orbit"><div className="orbit-ring ring-one" /><div className="orbit-ring ring-two" /><span><Icon name="bug" size={24} /></span><i className="orbit-dot dot-one" /><i className="orbit-dot dot-two" /><i className="orbit-dot dot-three" /></div><h3>Follow the evidence</h3><p>The investigator ranks files by matching terms, then asks the configured analysis engine to trace plausible causes and validation steps.</p><div className="aside-points"><span><i />Relevant file paths</span><span><i />Cause hypotheses</span><span><i />Reviewable fix proposal</span></div></div></div>{investigation && <InvestigationResult result={investigation} onDraft={onDraft} />}</section>
}

function InvestigationResult({ result, onDraft }) {
  const proposal = result.proposed_fix || {}
  const seed = { title: `Investigate: ${(result.bug_description || 'reported bug').slice(0, 120)}`, severity: 'medium', evidence: result.summary, recommendation: proposal.description || 'Validate the proposed cause and add a regression test.' }
  return <div className="panel investigation-result"><div className="panel-heading"><div><div className="eyebrow">INVESTIGATION RESULT</div><h3>Likely cause map</h3></div><Badge tone={result.analysis_mode === 'gemini' ? 'violet' : 'amber'}>{result.analysis_mode}</Badge></div><p className="investigation-summary">{result.summary}</p><div className="investigation-columns"><div><h4>Relevant files</h4>{result.relevant_files?.length ? <div className="relevant-files">{result.relevant_files.map(file => <div key={file.path}><code>{file.path}</code><span>{file.reason || file.relevance ? `${file.reason || ''}${file.relevance ? ` · ${Math.round(file.relevance * 100)}% match` : ''}` : 'Review this file in the reported flow.'}</span></div>)}</div> : <p className="muted-copy">No matching file excerpts found. Refine the bug description with specific names or behavior.</p>}</div><div><h4>Cause hypotheses</h4>{result.hypotheses?.length ? <div className="hypothesis-list">{result.hypotheses.map((hypothesis, index) => <article key={index}><Badge tone={hypothesis.likelihood === 'high' ? 'amber' : 'neutral'}>{hypothesis.likelihood || 'unknown'} likelihood</Badge><strong>{hypothesis.title}</strong><p>{hypothesis.evidence}</p>{hypothesis.validation_steps?.length > 0 && <ul>{hypothesis.validation_steps.slice(0, 4).map((step, stepIndex) => <li key={stepIndex}>{step}</li>)}</ul>}</article>)}</div> : <p className="muted-copy">No hypothesis returned.</p>}</div></div>{proposal.description && <div className="proposal-box"><div><Icon name="spark" size={15} /><strong>Proposed fix · approval required</strong></div><p>{proposal.description}</p>{proposal.diff && <pre>{proposal.diff}</pre>}</div>}<div className="result-footer"><span>Analysis is a lead for human review. No code changes were made.</span><button className="secondary-button compact" onClick={() => onDraft(seed)}><Icon name="draft" size={15} />Draft issue from investigation</button></div></div>
}

function IssuesPage({ issueType, setIssueType, title, setTitle, description, setDescription, issueFinding, onSubmit, draft, busy, onCopy, copied }) {
  return <section className="page-section"><SectionTitle eyebrow="GITHUB WORKFLOW" title="Issue drafts" description="Create a prefilled draft for review. RepoGuardian never publishes an issue to GitHub." /><div className="issue-layout"><form className="panel issue-form" onSubmit={onSubmit}><div className="form-field"><label htmlFor="issue-type">Issue type</label><select id="issue-type" value={issueType} onChange={event => setIssueType(event.target.value)}><option value="engineering task">Engineering task</option><option value="bug">Bug report</option><option value="security">Security concern</option><option value="improvement">Improvement</option></select></div><div className="form-field"><label htmlFor="issue-title">Title <span>optional</span></label><input id="issue-title" maxLength="200" placeholder="Give this issue a concise title" value={title} onChange={event => setTitle(event.target.value)} /></div><div className="form-field"><label htmlFor="issue-description">Context and expected outcome</label><textarea id="issue-description" required minLength="10" maxLength="5000" rows="9" placeholder="Describe the problem, expected behavior, and what would count as done…" value={description} onChange={event => setDescription(event.target.value)} /><small>{issueFinding ? `Based on finding: ${issueFinding.title}` : 'Add enough context for an engineer to pick this up.'}</small></div><button className="primary-button" type="submit" disabled={busy || description.trim().length < 10}>{busy ? <><span className="spinner" />Writing draft…</> : <>Generate issue draft <Icon name="arrow" size={17} /></>}</button><div className="form-assurance"><Icon name="shield" size={14} />Nothing is posted until you review it on GitHub.</div></form><div className="issue-side-note"><div className="note-icon"><Icon name="draft" size={18} /></div><div className="eyebrow">REVIEW FIRST</div><h3>Keep the human in the loop.</h3><p>Check every statement, edit the title and acceptance criteria, then open the draft in GitHub when it is ready.</p><div className="issue-steps"><span><b>01</b>Generate a draft</span><span><b>02</b>Review the language</span><span><b>03</b>Open the GitHub form</span></div></div></div>{draft && <div className="panel draft-preview"><div className="panel-heading"><div><div className="eyebrow">DRAFT PREVIEW · {draft.analysis_mode}</div><h3>{draft.title}</h3></div><Badge tone="mint" dot>Not published</Badge></div><div className="draft-body">{draft.body}</div><div className="draft-actions"><button className="secondary-button" onClick={onCopy}><Icon name="copy" size={15} />{copied ? 'Copied' : 'Copy Markdown'}</button><a className="primary-button link-button" href={draft.create_issue_url} target="_blank" rel="noreferrer">Review on GitHub <Icon name="external" size={15} /></a></div></div>}</section>
}

export default App
