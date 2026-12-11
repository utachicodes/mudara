<script>
  let { level = 2, size = undefined, class: extra = "", children, ...rest } = $props();
  const resolved = $derived(size ?? (level === 1 ? "xl" : level === 2 ? "lg" : "base"));
</script>

<svelte:element this={`h${level}`} {...rest} class={["md-heading", `md-text--${resolved}`, extra]}>
  {@render children?.()}
</svelte:element>
