import type { AuditOptions, CustomRule } from "../dist/audit.js";

export type { AuditOptions, CustomRule };

/** Team settings for the audit. Every field is optional. */
export type MudaraConfig = AuditOptions;

export declare class ConfigError extends Error {
  problems: string[];
  source: string;
}

/** Identity helper that gives an editor types and autocomplete for a config. */
export declare function defineConfig<T extends MudaraConfig>(config: T): T;

/** Check a config and return the options the audit takes. Throws ConfigError listing every problem. */
export declare function validateConfig(input: unknown, options?: { source?: string }): AuditOptions;
