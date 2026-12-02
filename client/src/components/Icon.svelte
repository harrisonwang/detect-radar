<script lang="ts">
  import { ICONS, type IconName } from '../lib/icons';

  interface Props {
    name: IconName;
    class?: string;
    style?: string;
  }

  let { name, class: className = '', style }: Props = $props();
  let def = $derived(ICONS[name]);
</script>

<svg
  class={className ? `dr-icon ${className}` : 'dr-icon'}
  {style}
  viewBox={def.viewBox}
  fill="currentColor"
  aria-hidden="true"
>
  <path d={def.d} />
</svg>
