import "@m3e/web/loading-indicator";
import "@m3e/web/shape";
import "@m3e/web/button-group";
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
