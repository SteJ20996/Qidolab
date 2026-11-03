// Games re-render with innerHTML and disable controls once they are used up, which
// drops keyboard focus to <body>. Return it to the same control when it still exists
// and works, otherwise to the control a Tab press would have reached next.
const CONTROLS = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[tabindex]:not([tabindex="-1"])';

export function keepFocus(doc) {
  const win = doc.defaultView;
  // Only keyboard users rely on focus here. After a click or tap, moving focus to an
  // unseen button would let a later Space press activate it instead of scrolling.
  let last = null, signature = '', position = -1, keyboard = true;
  const useKeyboard = () => { keyboard = true; }, usePointer = () => { keyboard = false; };
  const usable = el => el.isConnected && !el.disabled && !el.closest('[hidden],[inert]') && (el.checkVisibility?.() ?? true);
  // An id, or otherwise the data attributes, identify a control across re-renders.
  const identify = el => el.id ? '#' + el.id
    : Object.keys(el.dataset).length ? el.tagName + JSON.stringify(Object.entries(el.dataset).sort()) : '';
  const controls = () => [...doc.querySelectorAll(CONTROLS)];
  function remember(event) {
    const el = event.target;
    if (!el?.matches?.(CONTROLS)) return;
    last = el; signature = identify(el); position = controls().indexOf(el);
  }
  function restore() {
    const active = doc.activeElement;
    if (!keyboard || !last || (active && active !== doc.body && active !== last)) return;
    // A control that still works lost focus on purpose, e.g. a click elsewhere.
    if (usable(last)) return;
    const list = controls(), from = last.isConnected ? list.indexOf(last) : position;
    const distance = el => Math.abs(list.indexOf(el) - from);
    const same = signature ? list.filter(el => el !== last && identify(el) === signature && usable(el)).sort((a, b) => distance(a) - distance(b))[0] : null;
    const next = list.slice(last.isConnected ? from + 1 : from).find(usable) ?? list.slice(0, Math.max(from, 0)).reverse().find(usable);
    (same ?? next)?.focus({preventScroll: true});
  }
  doc.addEventListener('focusin', remember);
  doc.addEventListener('keydown', useKeyboard, true);
  doc.addEventListener('pointerdown', usePointer, true);
  const observer = new win.MutationObserver(restore);
  observer.observe(doc.body, {subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'inert']});
  return () => {
    observer.disconnect();
    doc.removeEventListener('focusin', remember);
    doc.removeEventListener('keydown', useKeyboard, true);
    doc.removeEventListener('pointerdown', usePointer, true);
  };
}
if (typeof document !== 'undefined' && document.body) keepFocus(document);
