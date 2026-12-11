<script>
  let { variant = "primary", size = undefined, type = "button", class: extra = "", children, ...rest } = $props();
</script>

<button {...rest} {type} class={["md-button", `md-button--${variant}`, size === "sm" && "md-button--sm", extra]}>
  {@render children?.()}
</button>
