import { Icon } from "./Icon";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { DiffViewer } from "./DiffViewer";
import { BranchSwitcher } from "./BranchSwitcher";
import { CreatePullRequest } from "./CreatePullRequest";
import { CommitHistory } from "./CommitHistory";

interface GitFileStatus {
  path: string;
  status: string;
}

interface GitRepoStatus {
  branch: string;
  ahead: number;
  behind: number;
  files: GitFileStatus[];
}

const STATUS_LABEL: Record<string, string> = {
  added: "A",
  modified: "M",
  deleted: "D",
  renamed: "R",
  conflicted: "!",
  unknown: "?",
};

export function GitStatusPanel({ path }: { path: string }) {
  const [status, setStatus] = useState<GitRepoStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [diffFile, setDiffFile] = useState<string | null>(null);
  const [showCreatePr, setShowCreatePr] = useState(false);
  const [branchRefreshKey, setBranchRefreshKey] = useState(0);
  const [discardTarget, setDiscardTarget] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showHistory, setShowHistory] = useState(false);
  const knownPathsRef = useRef<Set<string>>(new Set());

  const refresh = () => {
    invoke<GitRepoStatus>("git_status", { path })
      .then((result) => {
        setStatus(result);
        setError(null);
        setSelected((prev) => {
          const next = new Set<string>();
          for (const f of result.files) {
            const isNew = !knownPathsRef.current.has(f.path);
            if (isNew || prev.has(f.path)) next.add(f.path);
          }
          knownPathsRef.current = new Set(result.files.map((f) => f.path));
          return next;
        });
      })
      .catch((err) => setError(String(err)));
  };

  useEffect(() => {
    refresh();
    const interval = setInterval(refresh, 4000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  const runAction = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setActionError(null);
    try {
      await action();
      refresh();
      setBranchRefreshKey((k) => k + 1);
    } catch (err) {
      setActionError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const confirmDiscard = () => {
    if (!discardTarget) return;
    const file = discardTarget;
    setDiscardTarget(null);
    runAction(() => invoke("git_discard_file", { path, file }));
  };

  const handleCommit = () => {
    if (!message.trim() || selected.size === 0) return;
    runAction(async () => {
      await invoke("git_commit", { path, message, files: Array.from(selected) });
      setMessage("");
    });
  };

  const toggleSelected = (file: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(file)) next.delete(file);
      else next.add(file);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelected((prev) =>
      status && prev.size === status.files.length
        ? new Set()
        : new Set(status?.files.map((f) => f.path)),
    );
  };

  if (error) {
    return <div className="git-panel git-panel-empty">Not a git repository</div>;
  }

  if (!status) {
    return <div className="git-panel git-panel-empty">Loading…</div>;
  }

  return (
    <div className="git-panel">
      <div className="git-panel-header">
        <span className="git-branch"><Icon name="branch" size={14} /> {status.branch}</span>
        {(status.ahead > 0 || status.behind > 0) && (
          <span className="git-sync">
            {status.ahead > 0 && <span className="git-sync-count"><Icon name="up" size={12} />{status.ahead}</span>}
            {status.behind > 0 && <span className="git-sync-count"><Icon name="down" size={12} />{status.behind}</span>}
          </span>
        )}
      </div>
      <BranchSwitcher path={path} refreshKey={branchRefreshKey} />
      {status.files.length > 0 && (
        <label className="git-select-all">
          <input
            type="checkbox"
            checked={selected.size === status.files.length}
            onChange={toggleSelectAll}
          />
          {selected.size} / {status.files.length} staged for commit
        </label>
      )}
      <ul className="git-file-list">
        {status.files.length === 0 && (
          <li className="git-file-empty">Working tree clean</li>
        )}
        {status.files.map((file) => (
          <li
            key={file.path}
            className={`git-file git-file-${file.status}`}
            onClick={() => setDiffFile(file.path)}
          >
            <input
              type="checkbox"
              checked={selected.has(file.path)}
              onChange={() => toggleSelected(file.path)}
              onClick={(e) => e.stopPropagation()}
            />
            <span className="git-file-badge">{STATUS_LABEL[file.status] ?? "?"}</span>
            <span className="git-file-path">{file.path}</span>
            <button
              className="git-file-discard-btn"
              title="Discard changes"
              aria-label={`Discard changes to ${file.path}`}
              onClick={(e) => {
                e.stopPropagation();
                setDiscardTarget(file.path);
              }}
            >
              ⟲
            </button>
          </li>
        ))}
      </ul>
      {diffFile && (
        <DiffViewer path={path} file={diffFile} onClose={() => setDiffFile(null)} />
      )}
      {discardTarget && (
        <div className="diff-overlay" onClick={() => setDiscardTarget(null)}>
          <div className="trust-dialog" onClick={(e) => e.stopPropagation()}>
            <p>
              Discard all changes to <strong>{discardTarget}</strong>?
            </p>
            <p className="trust-warning">This cannot be undone.</p>
            <div className="agent-add-actions">
              <button onClick={confirmDiscard}>Discard</button>
              <button onClick={() => setDiscardTarget(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
      <div className="git-actions">
        <textarea
          className="git-commit-input"
          placeholder="Commit message"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          disabled={busy}
          rows={2}
        />
        <div className="git-action-row">
          <button
            disabled={busy || !message.trim() || selected.size === 0}
            onClick={handleCommit}
          >
            Commit ({selected.size})
          </button>
          <button disabled={busy} onClick={() => runAction(() => invoke("git_pull", { path }))}>
            Pull
          </button>
          <button disabled={busy} onClick={() => runAction(() => invoke("git_push", { path }))}>
            Push
          </button>
        </div>
        <button className="git-create-pr-btn" onClick={() => setShowCreatePr(true)}>
          Create Pull Request
        </button>
        {actionError && <div className="git-action-error">{actionError}</div>}
      </div>
      {showCreatePr && (
        <CreatePullRequest
          path={path}
          branch={status.branch}
          onClose={() => setShowCreatePr(false)}
        />
      )}
      <div className="commit-history-section">
        <button className="sidebar-manage-btn" onClick={() => setShowHistory((v) => !v)}>
          {showHistory ? "Hide history" : "Show history"}
        </button>
        {showHistory && <CommitHistory path={path} refreshKey={branchRefreshKey} />}
      </div>
    </div>
  );
}
