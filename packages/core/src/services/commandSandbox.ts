import { Worker } from 'node:worker_threads';

/*
 * Exécution des scripts de commandes personnalisées.
 *
 * Le code tourne dans un worker (mémoire plafonnée, environnement vide) et, dans ce worker, dans un
 * contexte `vm` vierge : ni `require`, ni `process`, ni réseau, ni fichiers. Le seul moyen d'agir est
 * l'API ci-dessous, dont chaque appel traverse un pont texte (JSON) validé côté hôte : aucun objet de
 * l'hôte n'est jamais exposé au script. Durée (3 s de calcul, 8 s au total), mémoire et nombre
 * d'appels sont plafonnés.
 *
 * Ce n'est PAS une frontière de sécurité absolue (`vm` ne l'est jamais) : c'est pourquoi l'écriture
 * d'un script exige la permission dédiée `command.script`, à réserver aux administrateurs de confiance.
 */

export interface ScriptInput {
  code: string;
  /** Données exposées au script (objet JSON simple). */
  data: unknown;
}

export type ScriptHost = (name: string, args: unknown[]) => Promise<unknown>;

export interface ScriptRunLimits {
  cpuMs: number;
  totalMs: number;
  maxCalls: number;
  maxMemoryMb: number;
}

export const DEFAULT_SCRIPT_LIMITS: ScriptRunLimits = { cpuMs: 3000, totalMs: 8000, maxCalls: 15, maxMemoryMb: 64 };

export class ScriptError extends Error {}

export const SCRIPT_API_NAMES = ['reply', 'send', 'dm', 'addRole', 'removeRole', 'getMember'] as const;

const WORKER_SOURCE = String.raw`
const { parentPort, workerData } = require('node:worker_threads');
const vm = require('node:vm');
const pending = new Map();
let nextId = 1;
parentPort.on('message', (m) => {
  const cb = pending.get(m.id);
  if (!cb) return;
  pending.delete(m.id);
  cb(m.ok, String(m.value));
});
function host(name, argsJson, cb) {
  const id = nextId++;
  pending.set(id, cb);
  parentPort.postMessage({ type: 'call', id, name, args: argsJson });
}
const sandbox = vm.createContext(Object.create(null), { codeGeneration: { strings: false, wasm: false } });
sandbox.__host = host;
sandbox.__data = workerData.data;
const bootstrap = new vm.Script(
  '(function(){"use strict";' +
  'const host = globalThis.__host; const raw = globalThis.__data;' +
  'delete globalThis.__host; delete globalThis.__data;' +
  'const call = (name, args) => new Promise((resolve, reject) => {' +
  '  host(name, JSON.stringify(args), (ok, v) => { if (!ok) reject(new Error(v)); else { try { resolve(v === "" ? undefined : JSON.parse(v)); } catch (e) { reject(new Error("Réponse invalide.")); } } });' +
  '});' +
  'const data = JSON.parse(raw);' +
  'const frozen = (o) => Object.freeze(o);' +
  'globalThis.ctx = frozen({ user: frozen(data.user), options: frozen(data.options), guild: frozen(data.guild), channelId: data.channelId });' +
  'globalThis.reply = (v) => call("reply", [v]);' +
  'globalThis.send = (channelId, text) => call("send", [channelId, text]);' +
  'globalThis.dm = (text) => call("dm", [text]);' +
  'globalThis.addRole = (roleId) => call("addRole", [roleId]);' +
  'globalThis.removeRole = (roleId) => call("removeRole", [roleId]);' +
  'globalThis.getMember = (userId) => call("getMember", [userId]);' +
  '})()'
);
bootstrap.runInContext(sandbox);
(async () => {
  let ok = true;
  let out = '';
  try {
    const script = new vm.Script('(async () => { "use strict";\n' + workerData.code + '\n})()', { filename: 'commande.js' });
    const result = await script.runInContext(sandbox, { timeout: workerData.cpuMs });
    if (typeof result === 'string') out = result;
  } catch (e) {
    ok = false;
    try { out = String((e && e.message) || e); } catch { out = 'Erreur inconnue.'; }
  }
  parentPort.postMessage({ type: 'done', ok, value: out });
})();
`;

/** Exécute un script avec l'API fournie par `host`. Renvoie la valeur de retour si c'est un texte. */
export async function runScript(input: ScriptInput, host: ScriptHost, limits: ScriptRunLimits = DEFAULT_SCRIPT_LIMITS): Promise<string> {
  const worker = new Worker(WORKER_SOURCE, {
    eval: true,
    env: {},
    stdout: true,
    stderr: true,
    workerData: { code: input.code, data: JSON.stringify(input.data), cpuMs: limits.cpuMs },
    resourceLimits: { maxOldGenerationSizeMb: limits.maxMemoryMb, maxYoungGenerationSizeMb: 16, stackSizeMb: 2 },
  });

  return new Promise<string>((resolve, reject) => {
    let settled = false;
    let calls = 0;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      fn();
    };
    const timer = setTimeout(() => finish(() => reject(new ScriptError(`Le script a dépassé ${limits.totalMs / 1000} s.`))), limits.totalMs);

    worker.on('error', (e) => finish(() => reject(new ScriptError(/memory|heap/i.test(String(e)) ? 'Le script a dépassé la mémoire autorisée.' : `Erreur du script : ${e.message}`))));
    worker.on('exit', () => finish(() => reject(new ScriptError('Le script s’est arrêté de façon inattendue.'))));
    worker.on('message', (m: { type: string; id?: number; name?: string; args?: string; ok?: boolean; value?: string }) => {
      if (m.type === 'done') {
        finish(() => (m.ok ? resolve(m.value ?? '') : reject(new ScriptError(m.value || 'Erreur du script.'))));
        return;
      }
      if (m.type !== 'call' || typeof m.id !== 'number') return;
      const reply = (ok: boolean, value: string) => {
        if (!settled) worker.postMessage({ id: m.id, ok, value });
      };
      calls += 1;
      if (calls > limits.maxCalls) return reply(false, `Trop d’appels (maximum ${limits.maxCalls}).`);
      let args: unknown[];
      try {
        const parsed: unknown = JSON.parse(m.args ?? '[]');
        if (!Array.isArray(parsed)) throw new Error('arguments');
        args = parsed;
      } catch {
        return reply(false, 'Arguments invalides.');
      }
      if (!(SCRIPT_API_NAMES as readonly string[]).includes(m.name ?? '')) return reply(false, `Fonction inconnue : ${String(m.name)}.`);
      host(m.name as string, args).then(
        (value) => reply(true, value === undefined ? '' : JSON.stringify(value)),
        (error: unknown) => reply(false, error instanceof Error ? error.message : 'Erreur.'),
      );
    });
  });
}
