// Store HQ · OAuth endpoints for Claude's connector, one function (vercel.json rewrites the well-known paths here).
"use strict";
const H = require("./_lib/http.js");
const O = require("./_lib/oauth.js");

module.exports = async (req, res) => {
  const op = H.query(req).op;
  switch (op) {
    case "prm": return O.prm(req, res);
    case "meta": return O.meta(req, res);
    case "register": return O.register(req, res);
    case "authorize": return O.authorize(req, res);
    case "token": return O.token(req, res);
    default: return H.send(res, 404, { error: "not_found" });
  }
};
