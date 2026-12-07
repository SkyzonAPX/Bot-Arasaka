import vm from 'node:vm';
import { ValidationError } from '../errors';

const MAX_PATTERN = 100;
const MAX_INPUT = 2000;
const EXEC_TIMEOUT_MS = 50;

/** Heuristique statique : quantificateurs imbriqués ou alternances répétées, sources classiques de backtracking catastrophique. */
function looksCatastrophic(pattern: string): boolean {
  return /\([^)]*[+*][^)]*\)[+*{]/.test(pattern) || /\((?:[^)|]*\|)+[^)]*\)[+*]/.test(pattern) || /\\\d/.test(pattern);
}

/** Exécute une regex avec un délai strict (le moteur est interrompu au-delà) ; renvoie `null` si le délai est dépassé. */
export function safeRegexTest(regex: RegExp, input: string): boolean | null {
  try {
    return vm.runInNewContext('re.test(s)', { re: new RegExp(regex.source, regex.flags.replace(/[gy]/g, '')), s: input.slice(0, MAX_INPUT) }, { timeout: EXEC_TIMEOUT_MS }) as boolean;
  } catch {
    return null;
  }
}

/** Valide une expression régulière fournie par un utilisateur : syntaxe, taille, motifs dangereux, essai chronométré. */
const cache = new Map<string, RegExp>();

export function compileUserRegex(pattern: string): RegExp {
  const hit = cache.get(pattern);
  if (hit) return hit;
  if (pattern.length > MAX_PATTERN) throw new ValidationError(`Expression trop longue (${MAX_PATTERN} caractères maximum).`);
  let regex: RegExp;
  try {
    regex = new RegExp(pattern, 'iu');
  } catch {
    throw new ValidationError(`Expression régulière invalide : ${pattern}`);
  }
  if (looksCatastrophic(pattern)) throw new ValidationError(`Expression refusée (risque de blocage) : ${pattern}`);
  const probes = ['a'.repeat(40) + '!', ' '.repeat(40) + 'x', 'ab'.repeat(30) + '!'];
  for (const probe of probes) {
    if (safeRegexTest(regex, probe) === null) throw new ValidationError(`Expression refusée (trop lente) : ${pattern}`);
  }
  cache.set(pattern, regex);
  return regex;
}
