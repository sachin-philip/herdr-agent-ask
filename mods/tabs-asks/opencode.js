// OpenCode: its server lists what every session waits on and takes the answers, so nothing is
// read off the screen and no key is pressed. The same file lives in mods/asks/ and
// mods/tabs-asks/ (mods import only their own folder). Keep both copies identical.
import { exec, hc } from "herdr";

// shortcut: agents on this computer only (`machine/t7` is remote), use exec's `on` when one is needed.
export const isOpencode = (app, address) => app === "opencode" && !address.includes("/");

export async function api(method, path, body) {
  const r = await exec("opencode", ["api", method, path, ...(body === undefined ? [] : ["--data", JSON.stringify(body)])]);
  if (r.code !== 0) {
    const text = `${r.stdout} ${r.stderr}`.replace(/\s+/g, " ").trim();
    const e = new Error(/"message":"((?:[^"\\]|\\.)*)"/.exec(text)?.[1] ?? (text.slice(0, 200) || "OpenCode did not answer"));
    e.gone = /NotFoundError|AlreadySettledError/.test(text);
    throw e;
  }
  return r.stdout.trim() ? JSON.parse(r.stdout) : null;
}

// The sessions a terminal reports on. OpenCode reports them only while one works or waits.
export async function sessionsOf(address) {
  const r = await hc(["get", address, "--json"]);
  if (r.code !== 0) return [];
  return Object.keys(JSON.parse(r.stdout).records ?? {}).filter((id) => id.startsWith("ses_"));
}

// Everything the sessions and their sub-agents wait on, as [{ form | permission, session }].
export async function pendingOf(roots) {
  const infos = new Map();
  const info = async (id) => {
    if (!infos.has(id)) infos.set(id, (await api("GET", `/api/session/${id}`)).data);
    return infos.get(id);
  };
  const within = async (id) => {
    for (let at = id; at; at = (await info(at)).parentID) if (roots.includes(at)) return true;
    return false;
  };
  const dirs = new Set();
  for (const id of roots) dirs.add((await info(id)).location.directory);
  const found = [];
  for (const dir of dirs) {
    const query = `?location[directory]=${encodeURIComponent(dir)}`;
    const [forms, permissions] = await Promise.all([api("GET", `/api/form${query}`), api("GET", `/api/permission/request${query}`)]);
    for (const form of forms.data) if (await within(form.sessionID)) found.push({ form, session: await info(form.sessionID) });
    for (const permission of permissions.data) if (await within(permission.sessionID)) found.push({ permission, session: await info(permission.sessionID) });
  }
  return found;
}

// The card fields for one pending form or permission.
export function describe({ form, permission, session }) {
  const by = session.parentID ? `Sub-agent: ${session.title}` : "";
  if (permission) {
    const what = (permission.resources ?? []).join("\n");
    return {
      kind: "APPROVAL", question: permission.message || `Allow ${permission.action}: ${what}`, recommended: null, questions: [], context: by,
      request: { type: "permission", id: permission.id, session: permission.sessionID },
      options: [
        { n: 1, label: "Allow once", detail: "", decision: "once" },
        ...(permission.save?.length ? [{ n: 2, label: "Always allow", detail: permission.save.join(" · "), decision: "always" }] : []),
        { n: permission.save?.length ? 3 : 2, label: "Reject", detail: "", decision: "reject" },
      ],
    };
  }
  const request = { type: "form", id: form.id, session: form.sessionID };
  // Other field types, and fields that depend on an earlier answer, come from MCP servers.
  if (!form.fields.every((f) => (f.type === "string" || f.type === "multiselect") && !f.when?.length))
    return { kind: "UNCLEAR", question: form.title, options: [], recommended: null, questions: [], context: by, request };
  const questions = form.fields.map((f) => {
    const options = (f.options ?? []).map((o, i) => ({ n: i + 1, label: o.label, detail: o.description ?? "", value: o.value }));
    const recommended = options.findIndex((o) => /\(recommended\)/i.test(o.label));
    return { key: f.key, text: f.description || f.title || form.title, options, recommended: recommended < 0 ? null : recommended, multi: f.type === "multiselect", custom: f.custom === true || !options.length };
  });
  const [q] = questions;
  if (questions.length === 1 && !q.multi)
    return { kind: q.options.length ? "DECISION" : "QUESTION", question: q.text, options: q.options, recommended: q.recommended, questions: [], field: q.key, custom: q.custom, context: by, request };
  return {
    kind: "QUESTION", question: questions.length === 1 ? q.text : `${questions.length} questions: ${form.fields.map((f) => f.title || f.description).join(" · ")}`,
    options: [], recommended: null, questions, context: by, request,
  };
}

// A question in prose is answered with a message to its session.
export const reply = ({ type, session, id }, body) => api("POST", type === "prompt" ? `/api/session/${session}/prompt` : `/api/session/${session}/${type}/${id}/reply`, body);

// What the agent wrote since the person's last prompt or answer, as [{ id, text }], and whether that
// point was reached. A sub-agent's result in between starts a new turn but answers nothing.
export async function wroteSince(session) {
  const texts = [];
  for (const m of (await api("GET", `/api/session/${session}/message?limit=50&order=desc`)).data) {
    // An answered question dialog settles what the agent wrote before it.
    if (m.type === "user" || m.content?.some?.((c) => c.type === "tool" && c.name === "question")) return { texts, reached: true };
    const text = m.type === "assistant" ? (m.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("\n\n").trim() : "";
    if (text) texts.unshift({ id: m.id, text });
  }
  return { texts, reached: false };
}

// The classifier on OpenCode's own model access; `model` is "provider/model".
export async function generate(prompt, model) {
  const at = (model ?? "").indexOf("/");
  const ref = at > 0 ? { model: { providerID: model.slice(0, at), id: model.slice(at + 1) } } : {};
  const { text } = (await api("POST", "/api/experimental/generate/text", { prompt, ...ref })).data;
  return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
}
