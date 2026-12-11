import type { ComponentType, ReactNode } from "react";

type Common = { className?: string; children?: ReactNode };
export type TextSize = "xs" | "sm" | "base" | "lg" | "xl";

export declare const Stack: ComponentType<Common & { gap?: string; align?: "stretch" | "start" | "center" | "end"; inline?: boolean } & Record<string, unknown>>;
export declare const Text: ComponentType<Common & { as?: string; size?: TextSize; tone?: "default" | "muted" | "danger" | "success"; weight?: "regular" | "medium" | "semibold" | "bold" } & Record<string, unknown>>;
export declare const Heading: ComponentType<Common & { level?: 1 | 2 | 3 | 4; size?: TextSize } & Record<string, unknown>>;
export declare const Button: ComponentType<Common & { variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "sm" | "md"; type?: "button" | "submit" | "reset" } & Record<string, unknown>>;
export declare const Card: ComponentType<Common & Record<string, unknown>>;
export declare const Badge: ComponentType<Common & { tone?: "neutral" | "success" | "warning" | "danger" } & Record<string, unknown>>;
export declare const Field: ComponentType<Common & { label: ReactNode; htmlFor?: string; hint?: ReactNode; error?: string | null; required?: boolean }>;
export declare const TextInput: ComponentType<{ id?: string; invalid?: boolean; className?: string } & Record<string, unknown>>;
export declare const Textarea: ComponentType<{ id?: string; rows?: number; invalid?: boolean; className?: string } & Record<string, unknown>>;
export declare const Select: ComponentType<Common & { id?: string; options?: Array<string | { value: string; label: string; disabled?: boolean }>; placeholder?: string; required?: boolean; invalid?: boolean } & Record<string, unknown>>;
export declare const Checkbox: ComponentType<Common & { label?: ReactNode; invalid?: boolean } & Record<string, unknown>>;
export declare const EmptyState: ComponentType<Common & { title: ReactNode; description?: ReactNode }>;
