// Turns any thrown error into a sentence a customer can act on. Messages we write ourselves
// pass through; anything technical (network, database, code) becomes a calm, generic line.
const technical = /fetch|network|typeerror|undefined|null|json|syntax|violates|constraint|pgrst|postgres|relation|column|function|rpc|jwt|token|status code|internal|exception|timeout|abort|cors|\{|\}|_/i;

export function friendly(e: unknown, fallback = 'Something went wrong on our side. Please try again.') {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return "You're offline. Check your connection and try again.";
  const msg = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  if (!msg) return fallback;
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(msg)) return "We couldn't reach Knock. Check your connection and try again.";
  if (/timeout|timed out/i.test(msg)) return 'That took too long. Please try again.';
  if (msg.length > 160 || technical.test(msg)) return fallback;
  return msg;
}
