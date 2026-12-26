// Store HQ · the short name a person sees for a record, instead of its code (SP-096) or a marketplace listing's title.
// A supplier is saved under the listing's own title ("CJ – Anxiety Jacket Vest … (1422045026183155712)"), which is
// also its key for imports; `short_name` is what people read. Without one, the listing title is cleaned up.
"use strict";
const M = require("./model.js");

const cut = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? `${s.slice(0, n).replace(/\s+\S*$/, "")}…` : s; };

// "CJ – Pet Ice Pad (1369963203186003968)" → "Pet Ice Pad". The marketplace itself is shown apart (platform).
function cleanSupplier(name) {
  const s = String(name || "")
    .replace(/^\s*(CJ|AliExpress|Alibaba)\s*[–—:-]\s*/i, "")
    .replace(/\(?\b[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}\b\)?/gi, "")
    .replace(/\(\s*(?:מודעה\s*)?\d{9,}\s*\)|\b\d{9,}\b/g, "")
    .replace(/\bCJ[A-Z]{2,}\d+\b/g, "")
    .replace(/\(\s*\)/g, "").replace(/\s{2,}/g, " ")
    .replace(/^[\s–—:-]+|[\s–—:-]+$/g, "");
  return s || String(name || "");
}
function shortName(type, r) {
  if (type === "supplier") return r.short_name || cut(cleanSupplier(r.name), 60);
  if (type === "product") return r.short_name || cut(String(r.name || r.id).split(":")[0], 60);
  if (type === "run") return "";
  return cut(M.titleOf(type, r), 160);
}
// { names: { id: short name }, alias: { a listing's full title: short name } } for the whole store. The page keeps it
// and writes names wherever a text or a link holds a code.
async function all() {
  const names = {}, alias = {};
  await Promise.all(Object.keys(M.TYPES).filter((t) => t !== "run").map(async (t) => {
    for (const r of await M.list(t)) {
      names[r.id] = shortName(t, r);
      if (t === "supplier" && r.name && names[r.id] !== r.name) alias[r.name] = names[r.id];
    }
  }));
  return { names, alias };
}
module.exports = { all, shortName, cleanSupplier };
