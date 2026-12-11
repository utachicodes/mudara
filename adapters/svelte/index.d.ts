import type { Component } from "svelte";

type Props = Record<string, unknown>;

export declare const Stack: Component<{ gap?: string; align?: "stretch" | "start" | "center" | "end"; inline?: boolean; class?: string } & Props>;
export declare const Text: Component<{ as?: string; size?: "xs" | "sm" | "base" | "lg" | "xl"; tone?: "default" | "muted" | "danger" | "success"; weight?: "regular" | "medium" | "semibold" | "bold" } & Props>;
export declare const Heading: Component<{ level?: 1 | 2 | 3 | 4; size?: "xs" | "sm" | "base" | "lg" | "xl" } & Props>;
export declare const Button: Component<{ variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "sm" | "md"; type?: "button" | "submit" | "reset" } & Props>;
export declare const Card: Component<Props>;
export declare const Badge: Component<{ tone?: "neutral" | "success" | "warning" | "danger" } & Props>;
export declare const Field: Component<{ label: string; htmlFor?: string; hint?: string; error?: string | null; required?: boolean }>;
export declare const TextInput: Component<{ value?: string; type?: string; invalid?: boolean; id?: string } & Props, {}, "value">;
export declare const Textarea: Component<{ value?: string; rows?: number; invalid?: boolean; id?: string } & Props, {}, "value">;
export declare const Select: Component<{ value?: string; options?: Array<string | { value: string; label: string; disabled?: boolean }>; placeholder?: string; required?: boolean; invalid?: boolean; id?: string } & Props, {}, "value">;
export declare const Checkbox: Component<{ checked?: boolean; label?: string; invalid?: boolean } & Props, {}, "checked">;
export declare const EmptyState: Component<{ title: string; description?: string }>;
