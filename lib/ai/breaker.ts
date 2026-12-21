// Disjoncteur par fournisseur (consigne §6) : après N échecs en M minutes, le fournisseur est écarté pendant T minutes.
// État en mémoire du processus : une tâche GitHub Actions ou une fonction Vercel ne le partage pas avec les suivantes,
// il protège donc surtout les traitements qui enchaînent plusieurs appels (tri par paquets, brèves par zone).
import type { Provider } from "./types";

export interface BreakerOptions {
  /** N : échecs qui ouvrent le disjoncteur. */
  failures: number;
  /** M : fenêtre dans laquelle on compte les échecs. */
  windowMs: number;
  /** T : durée pendant laquelle le fournisseur est écarté. */
  cooldownMs: number;
  now?: () => number;
}

export class CircuitBreaker {
  private readonly failuresAt = new Map<Provider, number[]>();
  private readonly openUntil = new Map<Provider, number>();
  private readonly now: () => number;

  constructor(private readonly options: BreakerOptions) {
    this.now = options.now ?? Date.now;
  }

  /** Vrai tant que le fournisseur est écarté. */
  isOpen(provider: Provider): boolean {
    const until = this.openUntil.get(provider);
    if (until === undefined) return false;
    if (this.now() >= until) {
      this.openUntil.delete(provider);
      this.failuresAt.delete(provider);
      return false;
    }
    return true;
  }

  recordFailure(provider: Provider): void {
    const now = this.now();
    const recent = (this.failuresAt.get(provider) ?? []).filter((at) => now - at < this.options.windowMs);
    recent.push(now);
    this.failuresAt.set(provider, recent);
    if (recent.length >= this.options.failures) this.openUntil.set(provider, now + this.options.cooldownMs);
  }

  recordSuccess(provider: Provider): void {
    this.failuresAt.delete(provider);
  }
}

function minutes(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return value !== undefined && value.trim() !== "" && Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** N, M et T configurables : AI_BREAKER_FAILURES (5), AI_BREAKER_WINDOW_MIN (10), AI_BREAKER_COOLDOWN_MIN (15). */
export function breakerOptionsFromEnv(env: Record<string, string | undefined> = process.env): BreakerOptions {
  return {
    failures: Math.max(1, Math.round(minutes(env.AI_BREAKER_FAILURES, 5))),
    windowMs: minutes(env.AI_BREAKER_WINDOW_MIN, 10) * 60_000,
    cooldownMs: minutes(env.AI_BREAKER_COOLDOWN_MIN, 15) * 60_000,
  };
}

let shared: CircuitBreaker | null = null;
/** Disjoncteur du processus. */
export function sharedBreaker(): CircuitBreaker {
  shared ??= new CircuitBreaker(breakerOptionsFromEnv());
  return shared;
}
export function resetSharedBreaker(): void {
  shared = null;
}
