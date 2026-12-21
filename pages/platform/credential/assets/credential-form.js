// Provider discovery and credential form editing; vault state stays in the page.
(function (global) {
  "use strict";
  function create(deps) {
    var api = deps.api, apiH = deps.apiH, refresh = deps.refresh;
// --- friendly "known service" picker -------------------------------------
// Loads auth_http.products (each token plugin's label + FIELDS) so a user can
// pick e.g. "Confluence" and get the right type/product pre-filled + the FIELDS'
// placeholders/help, instead of guessing product/type strings. The type a
// product expects is inferred. PREFERRED source is each auth_http plugin's
// declared AUTH_TYPE (surfaced as products[].auth_type) so the page needs zero
// per-product knowledge (#22); this map is only a FALLBACK for a plugin that
// hasn't declared one yet.
var PROVIDERS = {};   // name -> {label, fields, type, product}
var _PROVIDER_TYPE = { gitlab: "private-token", gerrit: "basic",
                       confluence: "bearer", appforge: "bearer" };

async function loadProviders(root) {
  var r = await apiH("products", { kind: "token" });
  var prods = (r.data && r.data.products) || [];
  var sel = root.querySelector("#f-provider");
  if (!sel) return;
  // keep the leading "custom" option; append discovered products
  prods.forEach(function (p) {
    if (!p.name || p.name === "?") return;
    PROVIDERS[p.name] = { label: p.label || p.name, fields: p.fields || [],
                          type: p.auth_type || _PROVIDER_TYPE[p.name] || "bearer", product: p.name };
    var o = document.createElement("option");
    o.value = p.name; o.textContent = p.label || p.name;
    sel.appendChild(o);
  });
}

function applyProvider(root, name) {
  var hint = root.querySelector("#provider-hint");
  var prev = root.__auto || {};
  if (!name || !PROVIDERS[name]) {
    // back to custom: undo only what the previous provider filled in (a value the user typed stays)
    if (prev.product && root.querySelector("#f-product").value === prev.product) root.querySelector("#f-product").value = "";
    if (prev.name && root.querySelector("#f-name").value === prev.name) root.querySelector("#f-name").value = "";
    root.__auto = {};
    if (hint) hint.textContent = "";
    syncFields(root);
    return;
  }
  var p = PROVIDERS[name];
  // pre-fill the mechanical fields the user shouldn't have to know
  root.querySelector("#f-type").value = p.type;
  root.querySelector("#f-product").value = p.product;
  var nameIn = root.querySelector("#f-name");
  if (!nameIn.value || nameIn.value === prev.name) nameIn.value = name;      // replace a name the last provider set
  root.__auto = { name: nameIn.value === name ? name : "", product: p.product };
  syncFields(root);
  var help = (p.fields || []).map(function (f) { return f.help; }).filter(Boolean);
  if (hint) hint.textContent = help.join("  ·  ") || (p.label + " credential");
}

// --- the form follows the service + auth type -----------------------------
// What each auth TYPE needs (a provider's declared FIELDS refine it): which inputs show, their labels, which are
// required. e.g. Gerrit is basic -> "Username" (required) + "HTTP password"; GitLab is private-token -> no user.
var _TYPE_FORM = {
  "bearer":        { user: null, token: "Bearer token" },
  "private-token": { user: null, token: "Private token" },
  "basic":         { user: { label: "User", required: true, placeholder: "basic auth user" }, token: "Password" },
  "botpassword":   { user: { label: "Bot user", required: true, placeholder: "User@botname" }, token: "Bot password" },
  "cookie":        { user: null, token: "Cookie header", tokenPlaceholder: "name=value; name2=value2" }
};
var _DEFAULT_LABELS = { url: "URL", user: "User", token: "Token" };
var _DEFAULT_PH = { url: "https://gitlab.example.com", user: "(basic auth user; botpassword: User@botname)",
                    token: "(leave blank to keep existing)" };

function _row(root, key) {
  return { input: root.querySelector("#f-" + key), label: root.querySelector('label[for="f-' + key + '"]') };
}

function _set(row, label, placeholder, required, shown) {
  if (!row.input) return;
  if (row.label) {
    row.label.textContent = label + (required ? " *" : "");
    row.label.style.display = shown ? "" : "none";
  }
  row.input.style.display = shown ? "" : "none";
  row.input.placeholder = placeholder || "";
  row.input.required = !!(required && shown);
  row.input.setAttribute("aria-required", required && shown ? "true" : "false");
}

function syncFields(root) {
  var type = root.querySelector("#f-type").value || "bearer";
  var sel = root.querySelector("#f-provider");
  var p = sel && PROVIDERS[sel.value];
  var form = _TYPE_FORM[type] || _TYPE_FORM.bearer;
  var decl = {};
  ((p && p.fields) || []).forEach(function (f) { decl[f.key] = f; });
  var editing = !!root.__editing;
  // URL: a provider says whether it is required
  var u = decl.url || {};
  _set(_row(root, "url"), u.label || _DEFAULT_LABELS.url, u.placeholder || _DEFAULT_PH.url, !!u.required, true);
  // User: shown when the type or the provider needs one (or an edited credential already has one)
  var userRow = _row(root, "user");
  var du = decl.user, tu = form.user;
  var showUser = !!(du || tu || (userRow.input && userRow.input.value));
  _set(userRow, (du && du.label) || (tu && tu.label) || _DEFAULT_LABELS.user,
       (du && du.placeholder) || (tu && tu.placeholder) || _DEFAULT_PH.user,
       !!((du && du.required) || (tu && tu.required)), showUser);
  // Token: labelled for what it is; required for a NEW credential only (an edit may keep the stored one)
  var dt = decl.token || {};
  _set(_row(root, "token"), dt.label || form.token || _DEFAULT_LABELS.token,
       editing ? "(leave blank to keep existing)" : (dt.placeholder || form.tokenPlaceholder || ""),
       !editing, true);
}

function missingRequired(root) {
  return ["url", "user", "token"].filter(function (k) {
    var r = _row(root, k);
    return r.input && r.input.required && r.input.style.display !== "none" && !r.input.value.trim();
  }).map(function (k) { var r = _row(root, k); return (r.label ? r.label.textContent : k).replace(/ \*$/, ""); });
}

function readForm(root) {
  var g = function (id) { return root.querySelector("#f-" + id).value.trim(); };
  return { name: g("name"), url: g("url"), token: g("token"),
           type: root.querySelector("#f-type").value, user: g("user"),
           product: g("product"), expires_at: g("expires_at") };
}

function fillForm(root, c) {
  root.querySelector("#f-name").value = c.name || "";
  root.querySelector("#f-url").value = c.url || "";
  root.querySelector("#f-token").value = "";  // never pre-fill the secret
  root.querySelector("#f-type").value = c.type || "bearer";
  root.querySelector("#f-user").value = c.user || "";
  root.querySelector("#f-product").value = c.product || "";
  root.querySelector("#f-expires_at").value = c.expires_at || "";
  // sync the provider picker to the product (or back to custom) + clear the hint
  var sel = root.querySelector("#f-provider");
  if (sel) sel.value = (c.product && PROVIDERS[c.product]) ? c.product : "";
  var hint = root.querySelector("#provider-hint");
  if (hint) hint.textContent = "";
  root.__auto = {};
  root.__editing = !!c.name && deps.getCredentials().some(function (x) { return x.name === c.name; });
  syncFields(root);
}

function editCred(root, name) {
  var c = deps.getCredentials().filter(function (x) { return x.name === name; })[0];
  if (c) { fillForm(root, c); root.querySelector("#f-token").focus(); }
}

async function saveCred(app, root) {
  var f = readForm(root);
  if (!f.name) { app.setStatus("Name is required."); return; }
  // Keep existing token if the field is blank on an edit.
  var existing = deps.getCredentials().filter(function (x) { return x.name === f.name; })[0];
  if (!f.token && existing) {
    if (["url","type","user","product"].some(function(k){return (f[k]||"") !== (existing[k]||"");})) {
      app.setStatus("Enter a token again before changing the destination or authentication metadata of an existing credential."); return;
    }
    delete f.token;
  }
  if (!f.token && !existing) { app.setStatus("Token is required for a new credential."); return; }
  root.__editing = !!existing;
  syncFields(root);
  var missing = missingRequired(root).filter(function (k) { return !(existing && /token|password/i.test(k)); });
  if (missing.length) { app.setStatus("Required for this service: " + missing.join(", ") + "."); return; }
  var userRow = _row(root, "user");
  if (userRow.input && userRow.input.style.display === "none") f.user = "";   // a type without a user (bearer / token) sends none
  var message=document.createElement("p");message.textContent="Save credential "+f.name+" for "+(f.url || "(no URL)")+"?";
  if (!await AppUIDialog.confirmAsync(message)) return;
  f.confirm=true;
  app.setStatus("Saving " + f.name + " …");
  var r = await api("set", f);
  var d = r.data || {};
  if (d.category === "url_change") {
    // the name is stored for another host: replacing it must be a choice, never a side effect
    var q = document.createElement("p");
    q.textContent = f.name + " is stored for " + d.old_host + ". Replace it with " + d.new_host + "? (Cancel and pick another name to keep both.)";
    if (!await AppUIDialog.confirmAsync(q)) { app.setStatus("Not saved: " + f.name + " still points to " + d.old_host + "."); return; }
    f.replace_url = true;
    r = await api("set", f);
  }
  if (!r.ok || (r.data && r.data.error)) {
    app.setStatus("Error: " + ((r.data && r.data.error) || r.status)); return;
  }
  root.querySelector("#f-token").value = "";
  await refresh(app, root);
}

    return { loadProviders: loadProviders, applyProvider: applyProvider, syncFields: syncFields,
      fillForm: fillForm, editCred: editCred, saveCred: saveCred,
      hasProvider: function (name) { return !!PROVIDERS[name]; } };
  }
  global.CredentialForm = { create: create };
})(window);
