// Everything BlockIt says on a page looks the same: a glass bar at the bottom.
// Built from elements, because YouTube refuses HTML written as text.
export function makeBar(id, { title, detail, count, button, onClick, role = 'status' }) {
  const add = (parent, tag, text) => parent.appendChild(Object.assign(document.createElement(tag), { textContent: text }));
  const bar = Object.assign(document.createElement('div'), { id, className: 'blockit-bar' });
  bar.setAttribute('role', role);
  bar.setAttribute('aria-label', title);
  // A countdown takes the place of the logo.
  add(bar, count ? 'b' : 'i', '');
  const words = add(bar, 'p', '');
  add(words, 'strong', title);
  if (detail) add(words, 'span', detail);
  if (button) add(bar, 'button', button).addEventListener('click', onClick);
  // In full screen only the player itself is visible.
  (document.fullscreenElement || document.body)?.append(bar);
  return bar;
}
