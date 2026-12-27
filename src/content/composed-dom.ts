/**
 * Queries the light DOM plus every reachable open shadow root.
 *
 * Closed shadow roots intentionally remain outside this boundary: the browser
 * does not expose them through `Element.shadowRoot`, so claiming support would
 * be both misleading and brittle.
 */
export function queryComposedAll<T extends Element>(root: ParentNode, selector: string): T[] {
  const matches: T[] = [];
  const visited = new Set<ParentNode>();

  const visit = (current: ParentNode): void => {
    if (visited.has(current)) return;
    visited.add(current);
    matches.push(...Array.from(current.querySelectorAll<T>(selector)));
    for (const shadow of directShadowRoots(current)) visit(shadow);
  };

  visit(root);
  return matches;
}

export function elementByIdInRoot(element: Element, id: string): Element | null {
  const root = element.getRootNode();
  if (root instanceof element.ownerDocument.defaultView!.ShadowRoot) return root.getElementById(id);
  return element.ownerDocument.getElementById(id);
}

// The caller registers and observes each discovered root before descending into it.
export function* directShadowRoots(root: ParentNode): Generator<ShadowRoot> {
  const doc = root.nodeType === 9 ? root as Document : root.ownerDocument;
  if (!doc || typeof doc.createTreeWalker !== "function") {
    // A named form control can shadow ownerDocument.
    for (const node of root.querySelectorAll("*")) {
      if (node.shadowRoot?.nodeType === 11) yield node.shadowRoot;
    }
    return;
  }
  const own = root.nodeType === 1 && (root as Element).shadowRoot;
  if (own && own.nodeType === 11) yield own;
  // Avoid allocating a static NodeList and a JS array for every SPA subtree.
  // A TreeWalker stays in this tree, so nested roots are still visited once.
  if (!root.firstElementChild) return;
  const walker = doc.createTreeWalker(root, 1 /* NodeFilter.SHOW_ELEMENT */);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const shadow = (node as Element).shadowRoot;
    if (shadow && shadow.nodeType === 11) yield shadow;
  }
}
