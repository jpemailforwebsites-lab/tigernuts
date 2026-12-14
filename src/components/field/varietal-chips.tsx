import { useCallback, useLayoutEffect, useState } from "react";
import { activeVarietals } from "@/lib/field/doc";
import type { FieldDoc } from "@/lib/field/types";
import { ScopeChip } from "./scope-chip";
import { tx } from "@/i18n/runtime";


/** Keeps a chip row inside the screen. The selected chip stays in view. `more` is the right-edge fade. */
export function useChipScroller(selected: string) {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const ref = useCallback((el: HTMLDivElement | null) => setNode(el), []);
  const [more, setMore] = useState(false);
  useLayoutEffect(() => {
    if (!node) return;
    const measure = () => {
      const overflow = node.scrollWidth - node.clientWidth > 2;
      const atEnd = node.scrollLeft + node.clientWidth >= node.scrollWidth - 2;
      setMore(overflow && !atEnd);
    };
    measure();
    const raf = requestAnimationFrame(measure);
    node.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    const watch = new ResizeObserver(measure);
    watch.observe(node);
    for (const child of node.children) watch.observe(child);
    const fonts = document.fonts?.ready.then(measure);
    return () => {
      cancelAnimationFrame(raf);
      node.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
      watch.disconnect();
      void fonts;
    };
  }, [node, selected]);
  useLayoutEffect(() => {
    if (!node) return;
    const chip = node.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!chip) return;
    const pin = () => {
      const left = chip.offsetLeft;
      const right = left + chip.offsetWidth;
      const viewRight = node.scrollLeft + node.clientWidth;
      if (left < node.scrollLeft + 4) node.scrollLeft = Math.max(0, left - 12);
      else if (right > viewRight - 4) node.scrollLeft = right - node.clientWidth + 12;
    };
    pin();
    const raf = requestAnimationFrame(pin);
    return () => cancelAnimationFrame(raf);
  }, [node, selected]);
  return { ref, more };
}

/** Whole field, then each varietal in Field order. One row, sideways scroll, no bar. */
export function VarietalChips(props: {
  doc: FieldDoc;
  /** "field", one varietal id, or several varietal ids. */
  selected: string | readonly string[];
  onSelect: (id: string) => void;
  mode: "single" | "multi";
}) {
  const picked = new Set(typeof props.selected === "string" ? [props.selected] : props.selected);
  const key = typeof props.selected === "string" ? props.selected : props.selected.join(" ");
  const { ref, more } = useChipScroller(key);
  const varietals = activeVarietals(props.doc);
  return (
    <div className={more ? "vc-wrap is-more" : "vc-wrap"}>
      <div className="vc-row" role="group" aria-label={props.mode === "multi" ? "Recipients" : "Scope"} ref={ref}>
        <ScopeChip label={tx("Whole field")} pressed={picked.has("field")} onClick={() => props.onSelect("field")} />
        {varietals.map((item) => (
          <ScopeChip
            key={item.id}
            label={item.name}
            color={item.color}
            dot
            pressed={picked.has(item.id)}
            onClick={() => props.onSelect(item.id)}
          />
        ))}
      </div>
    </div>
  );
}
