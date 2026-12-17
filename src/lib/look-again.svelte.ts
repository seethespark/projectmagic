import { refreshAll } from '$app/navigation';

/** Reloads the page's data every few seconds while `waiting` gives something, for work that
 * finishes in the background (BUG11). `waiting` must read the loaded data, so each load asks it
 * again. It gives up after three minutes: work that takes longer has probably stopped. */
export function lookAgain(waiting: () => unknown, everyMs = 4000, limitMs = 180_000) {
	let since = 0;
	$effect(() => {
		if (!waiting()) {
			since = 0;
			return;
		}
		since ||= Date.now();
		if (Date.now() - since > limitMs) return;
		const t = setTimeout(() => void refreshAll(), everyMs);
		return () => clearTimeout(t);
	});
}
