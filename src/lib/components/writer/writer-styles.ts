/**
 * Shared class strings for the writer chrome.
 *
 * `raisedFloat` is the raised surface that floats over text: menus, tooltips,
 * popovers and the footnote popover. It is the translucent paper with the blur,
 * a `rule` border, the surface radius and the floating shadow.
 */
export const raisedFloat =
	'rounded-surface border border-rule bg-paper-translucent backdrop-blur-translucent shadow-floating';

/**
 * `focusRing` is the one focus ring: a 2px `ring` outline 1px outside the box, on
 * `:focus-visible` only. It adds no fill, border or text colour. Fields ring on any
 * focus and keep their own `focus:` ring.
 */
export const focusRing =
	'focus-visible:outline-(length:--ring-width) focus-visible:outline-offset-(--ring-offset) focus-visible:outline-ring';
