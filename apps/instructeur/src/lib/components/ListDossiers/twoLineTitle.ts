type Title = { name: string; number?: string; bold: boolean };

const ELLIPSIS = " (...)";

/**
 * Writes « name number » into the node, on two lines at most. A longer name is cut in the
 * middle, « Exposition photo de Cadavres d'oisea (...) 003 », so the demande number stays
 * visible. Width changes, such as a resized window, and the web font loading cut it again.
 */
export function twoLineTitle(node: HTMLElement, title: Title) {
  let current = title;
  let width = node.clientWidth;
  const fit = () => {
    const suffix = current.number ? ` ${current.number}` : "";
    const maxHeight = 2 * Number(getComputedStyle(node).lineHeight.replace("px", "")) + 1;
    const fits = (text: string) => {
      node.textContent = text;
      return node.scrollHeight <= maxHeight;
    };
    if (fits(current.name + suffix)) return;
    let [low, high] = [0, current.name.length];
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (fits(current.name.slice(0, middle).trimEnd() + ELLIPSIS + suffix)) low = middle;
      else high = middle - 1;
    }
    fits(current.name.slice(0, low).trimEnd() + ELLIPSIS + suffix);
  };
  const observer = new ResizeObserver(() => {
    if (node.clientWidth === width) return;
    width = node.clientWidth;
    fit();
  });
  observer.observe(node);
  document.fonts.addEventListener("loadingdone", fit);
  fit();
  return {
    update(next: Title) {
      current = next;
      fit();
    },
    destroy() {
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", fit);
    },
  };
}
