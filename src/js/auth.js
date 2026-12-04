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
  console.log("[auth] requisição:", opts.method || "GET", API_BASE_URL + path);
  const res = await fetch(API_BASE_URL + path, init);
  console.log("[auth] resposta:", res.status, "-", res.statusText, "para:", API_BASE_URL + path);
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
  console.log("[auth] login chamado:", email);
  return request("/api/auth/login", {
    method: "POST",
    body: { email, password },
  });
}

export async function logout() {
  console.log("[auth] logout chamado");
  try {
    await request("/api/auth/logout", { method: "POST" });
  } catch (e) { /* ignora erro de rede no logout */ }
  return { ok: true };
}

export async function me() {
  console.log("[auth] me chamado");
  return request("/api/auth/me");
}

export async function mfaVerify(code) {
  console.log("[auth] mfaVerify chamado");
  return request("/api/auth/mfa/verify", { method: "POST", body: { code } });
}

export async function mfaEnable() {
  console.log("[auth] mfaEnable chamado");
  return request("/api/auth/mfa/enable", { method: "POST" });
}

export async function mfaDisable() {
  console.log("[auth] mfaDisable chamado");
  return request("/api/auth/mfa/disable", { method: "POST" });
}

export async function createCompany(name) {
  console.log("[auth] createCompany chamado:", name);
  return request("/api/companies", { method: "POST", body: { name } });
}

export async function listCompanies() {
  console.log("[auth] listCompanies chamado");
  return request("/api/companies");
}


export async function register(email, password, name) {
  console.log("[auth] register chamado:", email);
  return request("/api/auth/register", {
    method: "POST",
    body: { email, password, name },
  });
}

export async function resetPassword(email) {
  console.log("[auth] resetPassword chamado:", email);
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
