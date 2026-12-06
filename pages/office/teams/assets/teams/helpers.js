// Teams-specific formatting; transport and browser utilities belong to AppUI.
export function esc(value) { return AppUI.utils.text.esc(value); }
export function callOp(op, body) { return AppUI.services.api.operation('office/teams', op, body); }
export function download(name, text, mime) { return AppUI.utils.core.downloadText(text, name, mime || 'text/markdown'); }

export function fmtDate(ts) {
  if (!ts) return "";
  var d = new Date(ts);
  if (isNaN(d)) return String(ts).slice(0, 10);
  var now = new Date(), sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString([], {hour:"2-digit", minute:"2-digit"});
  var days = Math.floor((now - d) / 86400000);
  if (days < 7) return d.toLocaleDateString([], {weekday:"short"});
  // Older than this week → absolute YYYY-MM-DD (local date).
  var y = d.getFullYear(), m = ("0" + (d.getMonth() + 1)).slice(-2), day = ("0" + d.getDate()).slice(-2);
  return y + "-" + m + "-" + day;
}


// A Teams timestamp is UTC (`...Z`): show it in the viewer's LOCAL time as YYYY-MM-DD HH:MM:SS (the raw slice
// showed UTC as if it were local - a 10:30 KST message read as 01:30).
export function localTs(ts) {
  if (!ts) return "";
  var d = new Date(ts);
  if (isNaN(d)) return String(ts).slice(0, 19).replace("T", " ");
  var p = function (n) { return ("0" + n).slice(-2); };
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
}

// Minutes east of UTC of the viewer (KST: 540) - sent to the server so an export uses the same clock as the page.
export function tzOffset() { return -new Date().getTimezoneOffset(); }
