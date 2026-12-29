<script lang="ts">
  import type { Attachment } from "svelte/attachments";
  import { truncateTitle } from "./titleTruncation.ts";

  type Props = { name: string; number: string; bold: boolean };

  let { name, number, bold }: Props = $props();

  const MAX_LINES = 2;

  /**
   * CSS can neither clamp with « (...) » nor keep text right after the cut, so the text is measured.
   * The attachment owns the text of its node.
   */
  function fitTitle(name: string, number: string): Attachment<HTMLElement> {
    return (node) => {
      let frame = 0;
      let fittedWidth: number;

      const fit = () => {
        fittedWidth = node.getBoundingClientRect().width;
        const maxHeight = Number(getComputedStyle(node).lineHeight.replace("px", "")) * MAX_LINES;
        node.textContent = truncateTitle(name, number, (text) => {
          node.textContent = text;
          // Half a pixel absorbs the rounding of fractional line heights when zoomed.
          return node.getBoundingClientRect().height <= maxHeight + 0.5;
        });
      };
      fit();

      // Changing the height inside the callback would raise a ResizeObserver loop error.
      const observer = new ResizeObserver(() => {
        if (node.getBoundingClientRect().width === fittedWidth) return;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(fit);
      });
      observer.observe(node);
      document.fonts.addEventListener("loadingdone", fit);

      return () => {
        cancelAnimationFrame(frame);
        observer.disconnect();
        document.fonts.removeEventListener("loadingdone", fit);
      };
    };
  }
</script>

<!-- Bold text is wider without resizing the node: a new weight needs a new measure. -->
{#key bold}
  <span class="block [overflow-wrap:anywhere]" {@attach fitTitle(name, number)}></span>
{/key}
