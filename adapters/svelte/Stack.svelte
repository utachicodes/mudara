<script>
  let { gap = "3", align = "stretch", inline = false, class: extra = "", children, ...rest } = $props();
  const value = $derived(/^\d+$/.test(gap) ? `var(--md-space-${gap})` : gap);
</script>

<div {...rest} class={["md-stack", inline && "md-stack--inline", extra]} data-align={align} style:--md-stack-gap={value}>
  {@render children?.()}
</div>
