<script>
  let { as = "p", size = "base", tone = undefined, weight = undefined, class: extra = "", children, ...rest } = $props();
</script>

<svelte:element
  this={as}
  {...rest}
  class={["md-text", `md-text--${size}`, tone && tone !== "default" && `md-text--${tone}`, weight && `md-text--${weight}`, extra]}
>
  {@render children?.()}
</svelte:element>
