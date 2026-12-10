// Cliente de autenticação para o backend BFF (Railway).
import { API_BASE_URL } from "./config.js";

async function request(path, opts) {
  opts = opts || {};
  const init = {
    method: opts.method || "GET",
    headers: {},
    credentials: "include", // envia cookie __Host-session
  };
  if (opts.formData) {
    init.body = opts.formData;
  } else if (opts.body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(opts.body);
  }
  const res = await fetch(API_BASE_URL + path, init);
  let data = null;
  try { data = await res.json(); } catch (e) { /* resposta sem corpo */ }
  if (!res.ok) {
    const err = new Error((data && data.error && data.error.message) || "Erro HTTP " + res.status);
    err.status = res.status;
    err.code = (data && data.error && data.error.code) || "request_failed";
    throw err;
  }
  return data;
}

export async function login(email, password) {
  return request("/api/auth/login", {
    method: "POST",
    body: { email, password },
  });
}

export async function logout() {
  try {
    await request("/api/auth/logout", { method: "POST" });
  } catch (e) { /* ignora erro de rede no logout */ }
  return { ok: true };
}

export async function me() {
  return request("/api/auth/me");
}

export async function mfaVerify(code) {
  return request("/api/auth/mfa/verify", { method: "POST", body: { code } });
}

export async function mfaEnable() {
  return request("/api/auth/mfa/enable", { method: "POST" });
}

export async function mfaDisable() {
  return request("/api/auth/mfa/disable", { method: "POST" });
}

export async function createCompany(data) {
  return request("/api/companies", { method: "POST", body: data });
}

export async function listCompanies() {
  return request("/api/companies");
}


export async function register(email, password, name) {
  return request("/api/auth/register", {
    method: "POST",
    body: { email, password, name },
  });
}

export async function resetPassword(email) {
  return request("/api/auth/reset-password", {
    method: "POST",
    body: { email },
  });
}
export const auth = {
  login,
  logout,
  me,
  mfaVerify,
  mfaEnable,
  mfaDisable,
  createCompany,
  register,
  resetPassword,
  listCompanies,
};
