import type { DefineComponent } from "vue";

export declare const Stack: DefineComponent<{ gap?: string; align?: "stretch" | "start" | "center" | "end"; inline?: boolean }>;
export declare const Text: DefineComponent<{ as?: string; size?: "xs" | "sm" | "base" | "lg" | "xl"; tone?: "default" | "muted" | "danger" | "success"; weight?: "regular" | "medium" | "semibold" | "bold" }>;
export declare const Heading: DefineComponent<{ level?: 1 | 2 | 3 | 4; size?: "xs" | "sm" | "base" | "lg" | "xl" }>;
export declare const Button: DefineComponent<{ variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "sm" | "md"; type?: "button" | "submit" | "reset" }>;
export declare const Card: DefineComponent<{}>;
export declare const Badge: DefineComponent<{ tone?: "neutral" | "success" | "warning" | "danger" }>;
export declare const Field: DefineComponent<{ label: string; htmlFor?: string; hint?: string; error?: string; required?: boolean }>;
export declare const TextInput: DefineComponent<{ modelValue?: string | number; type?: string; invalid?: boolean }>;
export declare const Textarea: DefineComponent<{ modelValue?: string; rows?: number; invalid?: boolean }>;
export declare const Select: DefineComponent<{ modelValue?: string | number; options?: Array<string | { value: string; label: string; disabled?: boolean }>; placeholder?: string; required?: boolean; invalid?: boolean }>;
export declare const Checkbox: DefineComponent<{ modelValue?: boolean; label?: string; invalid?: boolean }>;
export declare const EmptyState: DefineComponent<{ title: string; description?: string }>;
