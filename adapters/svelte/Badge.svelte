<script>
  let { tone = undefined, class: extra = "", children, ...rest } = $props();
</script>

<span {...rest} class={["md-badge", tone && `md-badge--${tone}`, extra]}>
  {@render children?.()}
</span>
