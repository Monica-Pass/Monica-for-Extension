import "@m3e/web/loading-indicator";
import "@m3e/web/shape";
import "@m3e/web/button-group";
import "@m3e/web/chips";
import { css, type LitElement } from "lit";

// Ensure @m3e/web Shadow DOM animations strictly honor prefers-reduced-motion,
// and keep button groups wrappable at 320px / 200% text scaling.
const LoadingIndicator = customElements.get("m3e-loading-indicator") as typeof LitElement | undefined;
if (LoadingIndicator && Array.isArray(LoadingIndicator.elementStyles)) {
  LoadingIndicator.elementStyles = [
    ...LoadingIndicator.elementStyles,
    css`
      @media (prefers-reduced-motion: reduce) {
        .container.animate .active-indicator-wrapper,
        .container.animate .active-indicator {
          animation: none !important;
          transition: none !important;
          will-change: auto;
        }
        .active-indicator {
          clip-path: var(--_polygon-9-sided-cookie);
        }
      }
    `
  ];
}

const Shape = customElements.get("m3e-shape") as typeof LitElement | undefined;
if (Shape && Array.isArray(Shape.elementStyles)) {
  Shape.elementStyles = [
    ...Shape.elementStyles,
    css`
      @media (prefers-reduced-motion: reduce) {
        .wrapper {
          transition: none !important;
          will-change: auto;
        }
      }
    `
  ];
}

const ButtonGroup = customElements.get("m3e-button-group") as typeof LitElement | undefined;
if (ButtonGroup && Array.isArray(ButtonGroup.elementStyles)) {
  ButtonGroup.elementStyles = [
    ...ButtonGroup.elementStyles,
    css`
      :host { max-inline-size: 100%; }
      .base { flex-wrap: wrap; row-gap: 6px; }
      @media (prefers-reduced-motion: reduce) {
        ::slotted(*) { transition: none !important; }
      }
    `
  ];
}

const FilterChip = customElements.get("m3e-filter-chip") as typeof LitElement | undefined;
if (FilterChip && Array.isArray(FilterChip.elementStyles)) {
  FilterChip.elementStyles = [
    ...FilterChip.elementStyles,
    css`
      :host {
        max-inline-size: 100%;
      }
      .base {
        height: auto;
        min-height: var(--m3e-chip-container-height, 38px);
        padding-block: 6px;
        border-radius: var(--m3e-chip-container-shape, 999px);
        transition:
          background-color var(--md-sys-motion-spring-fast-effects),
          color var(--md-sys-motion-spring-fast-effects),
          border-radius var(--md-sys-motion-spring-fast-spatial);
      }
      :host([selected]) .base {
        border-radius: var(--m3e-chip-selected-container-shape, 12px);
      }
      .touch {
        inset: 0;
        width: 100%;
        height: 100%;
      }
      .wrapper {
        min-width: 0;
      }
      /* Keep the reserved checkmark column fixed throughout selection. The
         upstream margin transition otherwise briefly changes the chip width. */
      :host(:not(:is(:state(--with-icon), :--with-icon))) .wrapper {
        padding-inline-start: var(--m3e-chip-with-icon-padding-start, 0.5rem);
      }
      :host(:not(:is(:state(--with-icon), :--with-icon))) .icon {
        margin-inline-start: 0;
        transition: none;
      }
      .icon {
        width: var(--m3e-chip-icon-size, 18px);
        height: var(--m3e-chip-icon-size, 18px);
        flex: 0 0 var(--m3e-chip-icon-size, 18px);
      }
      .check {
        width: var(--m3e-chip-icon-size, 18px);
        height: var(--m3e-chip-icon-size, 18px);
      }
      .label {
        white-space: normal;
        overflow: visible;
        overflow-wrap: anywhere;
      }
      @media (prefers-reduced-motion: reduce) {
        .base,
        .icon {
          transition: none !important;
        }
      }
    `
  ];
}
