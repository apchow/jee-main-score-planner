'use client';

import { useEffect, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';

interface ValidationError {
  row: number;
  column?: string;
  code?: string;
  message: string;
}

interface ValidationResponse {
  valid: boolean;
  errors?: ValidationError[];
  rowCount?: number;
  totalRows?: number;
  preview?: Array<Record<string, unknown>>;
  error?: string;
}

type BusyAction = 'login' | 'logout' | 'validate' | 'publish' | null;
type StatusKind = 'info' | 'success' | 'error';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}

export default function AdminManager() {
  const [authenticated, setAuthenticated] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(true);
  const [password, setPassword] = useState('');
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [version, setVersion] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState<BusyAction>(null);
  const [statusKind, setStatusKind] = useState<StatusKind>('info');
  const [statusMessage, setStatusMessage] = useState('');
  const [validated, setValidated] = useState<boolean | null>(null);
  const [validationErrors, setValidationErrors] = useState<ValidationError[]>([]);
  const [preview, setPreview] = useState<Array<Record<string, unknown>>>([]);
  const [rowCount, setRowCount] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/login', { cache: 'no-store' })
      .then(async (response) => {
        const data = (await response.json()) as { authenticated?: boolean };
        if (active) setAuthenticated(response.ok && data.authenticated === true);
      })
      .catch(() => {
        if (active) {
          setStatusKind('error');
          setStatusMessage('Unable to check the admin session.');
        }
      })
      .finally(() => {
        if (active) setCheckingStatus(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function showStatus(kind: StatusKind, message: string) {
    setStatusKind(kind);
    setStatusMessage(message);
  }

  function resetValidation() {
    setValidated(null);
    setValidationErrors([]);
    setPreview([]);
    setRowCount(null);
  }

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy('login');
    try {
      const response = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = (await response.json()) as { error?: string; authenticated?: boolean };
      if (!response.ok) throw new Error(data.error || 'Login failed.');
      setAuthenticated(data.authenticated === true);
      setPassword('');
      showStatus('success', 'Signed in to dataset administration.');
    } catch (error) {
      showStatus('error', errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function logout() {
    setBusy('logout');
    try {
      const response = await fetch('/api/admin/logout', { method: 'POST' });
      if (!response.ok) throw new Error('Logout failed.');
      setAuthenticated(false);
      setPassword('');
      resetValidation();
      showStatus('info', 'Signed out.');
    } catch (error) {
      showStatus('error', errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setCsv(text);
      setFileName(file.name);
      resetValidation();
      showStatus('info', `Loaded ${file.name}. Review it before publishing.`);
    } catch (error) {
      showStatus('error', errorMessage(error));
    }
  }

  function updateCsv(value: string) {
    setCsv(value);
    setFileName('');
    resetValidation();
  }

  async function validateUpload() {
    if (!csv.trim()) {
      showStatus('error', 'Choose a CSV file or paste CSV text first.');
      return;
    }
    setBusy('validate');
    try {
      const response = await fetch('/api/admin/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csv }),
      });
      const data = (await response.json()) as ValidationResponse;
      if (response.status === 401) {
        setAuthenticated(false);
        throw new Error('Your admin session expired. Sign in again.');
      }
      if (!response.ok) throw new Error(data.error || 'Validation failed.');
      const valid = data.valid === true;
      setValidated(valid);
      setValidationErrors(data.errors ?? []);
      setPreview(data.preview ?? []);
      setRowCount(data.rowCount ?? 0);
      showStatus(
        valid ? 'success' : 'error',
        valid
          ? `CSV is valid: ${data.rowCount ?? 0} observations ready to publish.`
          : `CSV has ${data.errors?.length ?? 0} validation error(s); nothing was published.`,
      );
    } catch (error) {
      showStatus('error', errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function publish() {
    if (!csv.trim()) {
      showStatus('error', 'Choose a CSV file or paste CSV text first.');
      return;
    }
    if (!version.trim()) {
      showStatus('error', 'Enter a unique dataset version before publishing.');
      return;
    }
    if (validated !== true) {
      showStatus('error', 'Validate this CSV successfully before publishing.');
      return;
    }
    setBusy('publish');
    try {
      const response = await fetch('/api/admin/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csv, version: version.trim(), label: label.trim() || undefined, isDemo: false }),
      });
      const data = (await response.json()) as ValidationResponse & { version?: string };
      if (response.status === 401) {
        setAuthenticated(false);
        throw new Error('Your admin session expired. Sign in again.');
      }
      if (!response.ok) {
        if (data.errors) {
          setValidated(false);
          setValidationErrors(data.errors);
        }
        throw new Error(data.error || 'Publishing failed.');
      }
      showStatus('success', `Published ${data.version ?? version.trim()} successfully.`);
      setCsv('');
      setFileName('');
      setVersion('');
      setLabel('');
      resetValidation();
    } catch (error) {
      showStatus('error', errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  if (checkingStatus) {
    return <p className="text-sm text-slate-600">Checking admin session…</p>;
  }

  if (!authenticated) {
    return (
      <form onSubmit={login} className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Admin sign in</h2>
          <p className="mt-1 text-sm text-slate-600">Use the password configured by ADMIN_PASSWORD.</p>
        </div>
        <label className="block text-sm font-medium text-slate-700">
          Password
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            required
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none"
          />
        </label>
        <button
          type="submit"
          disabled={busy === 'login' || !password}
          className="rounded-lg bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy === 'login' ? 'Signing in…' : 'Sign in'}
        </button>
        {statusMessage && <p role="alert" className="text-sm text-red-600">{statusMessage}</p>}
      </form>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <p className="font-medium text-slate-900">Authenticated</p>
          <p className="text-sm text-slate-600">Publishing requires a valid CSV and a unique version.</p>
        </div>
        <button
          type="button"
          onClick={logout}
          disabled={busy !== null}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          {busy === 'logout' ? 'Signing out…' : 'Sign out'}
        </button>
      </div>

      {statusMessage && (
        <p
          role={statusKind === 'error' ? 'alert' : 'status'}
          className={`rounded-lg px-4 py-3 text-sm ${statusKind === 'error' ? 'bg-red-50 text-red-700' : statusKind === 'success' ? 'bg-green-50 text-green-700' : 'bg-blue-50 text-blue-700'}`}
        >
          {statusMessage}
        </p>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Observations CSV</h2>
            <p className="mt-1 text-sm text-slate-600">Replace the template examples with your observation rows.</p>
          </div>
          <a
            href="/csv-template.csv"
            download="jee-observations-template.csv"
            className="text-sm font-medium text-blue-700 underline hover:text-blue-900"
          >
            Download CSV template
          </a>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700">
            Dataset version
            <input
              value={version}
              onChange={(event) => setVersion(event.target.value)}
              placeholder="2026-january-official"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none"
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Display label <span className="font-normal text-slate-500">(optional)</span>
            <input
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder="January 2026 final key"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none"
            />
          </label>
        </div>

        <div className="mt-5">
          <label className="block text-sm font-medium text-slate-700">
            Upload CSV file
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={chooseFile}
              className="mt-1 block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:font-medium file:text-slate-700 hover:file:bg-slate-200"
            />
          </label>
          {fileName && <p className="mt-2 text-sm text-slate-600">Loaded file: {fileName}</p>}
          <label className="mt-4 block text-sm font-medium text-slate-700">
            Or paste CSV text
            <textarea
              value={csv}
              onChange={(event) => updateCsv(event.target.value)}
              rows={10}
              placeholder="year,session,exam_date,shift,score_type,raw_marks,percentile,source,source_quality,scoring_scheme_id,observation_kind"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
            />
          </label>
        </div>

        <div className="mt-5 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={validateUpload}
            disabled={busy !== null || !csv.trim()}
            className="rounded-lg border border-blue-600 px-4 py-2 font-medium text-blue-700 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy === 'validate' ? 'Validating…' : 'Validate CSV'}
          </button>
          <button
            type="button"
            onClick={publish}
            disabled={busy !== null || !csv.trim() || !version.trim() || validated !== true}
            className="rounded-lg bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy === 'publish' ? 'Publishing…' : 'Publish dataset'}
          </button>
        </div>
      </section>

      {validated !== null && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">Validation preview</h2>
          <p className="mt-1 text-sm text-slate-600">
            {rowCount ?? 0} valid observation row(s) in this preview. Publishing revalidates the complete CSV.
          </p>
          {validationErrors.length > 0 && (
            <ul className="mt-4 max-h-80 space-y-2 overflow-auto rounded-lg bg-red-50 p-4 text-sm text-red-800" role="alert">
              {validationErrors.map((error, index) => (
                <li key={`${error.row}-${error.column ?? 'row'}-${index}`}>
                  <strong>Row {error.row}{error.column ? `, ${error.column}` : ''}:</strong> {error.message}
                </li>
              ))}
            </ul>
          )}
          {preview.length > 0 && (
            <details className="mt-4">
              <summary className="cursor-pointer text-sm font-medium text-slate-700">Show normalized preview rows</summary>
              <pre className="mt-2 max-h-80 overflow-auto rounded-lg bg-slate-950 p-4 text-xs text-slate-100">{JSON.stringify(preview, null, 2)}</pre>
            </details>
          )}
        </section>
      )}
    </div>
  );
}
