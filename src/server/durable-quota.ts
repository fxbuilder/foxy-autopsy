import { constants, closeSync, lstatSync, openSync, realpathSync, accessSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import type { AttemptQuota, QuotaProvider } from '../providers/quota.ts';

const providers = ['coingecko', 'solana_rpc'] as const;
const applicationId = 0x46585951;
type Limits = Record<QuotaProvider, { limit: number; windowMs: number }>;
export type QuotaConfig = { path: string; limits: Limits };

function integer(value: string | undefined, min: number, max: number) {
  const number = value && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(number) || number < min || number > max) throw new Error('Invalid quota configuration');
  return number;
}

export function quotaConfig(env: Record<string, string | undefined> = process.env, root = process.cwd()): QuotaConfig {
  const path = env.FOXY_QUOTA_DB;
  if (!path || !isAbsolute(path)) throw new Error('An absolute quota database path is required');
  const parent = realpathSync(dirname(path));
  const file = resolve(path);
  if (parent !== dirname(file)) throw new Error('Use the resolved quota directory');
  const fromApp = relative(realpathSync(root), file);
  if (!isAbsolute(fromApp) && !fromApp.startsWith('..' + sep)) throw new Error('Quota storage must be outside the application');
  return { path: file, limits: {
    coingecko: { limit: integer(env.FOXY_QUOTA_CG_LIMIT, 0, 1000), windowMs: 1000 * integer(env.FOXY_QUOTA_CG_WINDOW_S, 60, 2_678_400) },
    solana_rpc: { limit: integer(env.FOXY_QUOTA_RPC_LIMIT, 0, 600), windowMs: 1000 * integer(env.FOXY_QUOTA_RPC_WINDOW_S, 60, 2_678_400) },
  } };
}

function connect(path: string) {
  const file = pathToFileURL(path);
  file.searchParams.set('mode', 'rw');
  return new DatabaseSync(file.href, { timeout: 125, allowExtension: false });
}

export function initializeQuota(config: QuotaConfig) {
  closeSync(openSync(config.path, 'wx', 0o600));
  const db = connect(config.path);
  try {
    db.exec(`PRAGMA synchronous=FULL;
      BEGIN IMMEDIATE;
      PRAGMA application_id=${applicationId};
      CREATE TABLE quota (
        provider TEXT PRIMARY KEY CHECK (provider IN ('coingecko','solana_rpc')),
        window_ms INTEGER NOT NULL CHECK (window_ms >= 60000),
        window_start INTEGER NOT NULL CHECK (window_start >= 0 AND window_start % window_ms = 0),
        used INTEGER NOT NULL CHECK (used >= 0)
      ) STRICT;`);
    const insert = db.prepare('INSERT INTO quota VALUES (?, ?, 0, 0)');
    for (const provider of providers) insert.run(provider, config.limits[provider].windowMs);
    db.exec('COMMIT');
  } finally { db.close(); }
}

export function openQuota(config: QuotaConfig): AttemptQuota & { check: () => void; close: () => void } {
  const stat = () => {
    const file = lstatSync(config.path, { bigint: true });
    if (!file.isFile() || file.nlink !== 1n) throw new Error('Quota storage unavailable');
    accessSync(config.path, constants.R_OK | constants.W_OK);
    accessSync(dirname(config.path), constants.R_OK | constants.W_OK);
    return file;
  };
  const original = stat();
  // Runtime never initializes a missing database. Initialization is an explicit operator action.
  const db = connect(config.path);
  try {
    db.exec('PRAGMA synchronous=FULL;');
    if (db.prepare('PRAGMA application_id').get()?.application_id !== applicationId ||
        db.prepare('PRAGMA quick_check(1)').get()?.quick_check !== 'ok') throw new Error('Quota storage unreadable');
    const current = db.prepare('SELECT window_ms, window_start, used FROM quota WHERE provider = ?');
    const read = (provider: QuotaProvider) => {
      const row = current.get(provider);
      if (!row || row.window_ms !== config.limits[provider].windowMs || typeof row.window_start !== 'number' ||
          !Number.isSafeInteger(row.window_start) || typeof row.used !== 'number' || !Number.isSafeInteger(row.used)) {
        throw new Error('Quota storage configuration mismatch');
      }
      return { start: row.window_start, used: row.used };
    };
    const check = () => {
      const file = stat();
      if (file.dev !== original.dev || file.ino !== original.ino) throw new Error('Quota storage replaced');
      for (const provider of providers) read(provider);
    };
    check();
    const update = db.prepare('UPDATE quota SET window_start = ?, used = ? WHERE provider = ?');
    return {
      check,
      close: () => db.close(),
      reserve(provider, now) {
        const { limit, windowMs } = config.limits[provider];
        const start = Math.floor(now / windowMs) * windowMs;
        if (!Number.isSafeInteger(start) || start < 0 || start + windowMs > 253_402_300_799_000) throw new Error('Invalid quota clock');
        check();
        db.exec('BEGIN IMMEDIATE');
        try {
          const row = read(provider);
          if (start < row.start) throw new Error('Quota clock moved backwards');
          const used = start === row.start ? row.used : 0;
          if (used >= limit) {
            db.exec('COMMIT');
            return { allowed: false, retryAt: new Date(start + windowMs).toISOString() };
          }
          if (update.run(start, used + 1, provider).changes !== 1) throw new Error('Quota update failed');
          db.exec('COMMIT');
          return { allowed: true, expiresAt: start + windowMs };
        } catch (error) {
          if (db.isTransaction) db.exec('ROLLBACK');
          throw error;
        }
      },
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
