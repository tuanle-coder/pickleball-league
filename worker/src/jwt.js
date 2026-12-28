const enc = new TextEncoder();
export const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64uStr = (s) => b64u(enc.encode(s));
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const RS256 = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };

export async function signRS256(payload, pem) {
  const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----|\s/g, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, RS256, false, ["sign"]);
  const head = b64uStr(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." + b64uStr(JSON.stringify(payload));
  return head + "." + b64u(await crypto.subtle.sign(RS256.name, key, enc.encode(head)));
}

export async function verifyRS256(token, jwks) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("id_token sai định dạng");
  const parse = (s) => JSON.parse(new TextDecoder().decode(unb64u(s)));
  const head = parse(parts[0]);
  if (head.alg !== "RS256") throw new Error("Thuật toán ký không được hỗ trợ");
  const jwk = (jwks.keys || []).find((k) => k.kty === "RSA" && k.kid === head.kid);
  if (!jwk) throw new Error("Không tìm thấy khoá ký");
  const key = await crypto.subtle.importKey("jwk", { kty: "RSA", n: jwk.n, e: jwk.e }, RS256, false, ["verify"]);
  const ok = await crypto.subtle.verify(RS256.name, key, unb64u(parts[2]), enc.encode(parts[0] + "." + parts[1]));
  if (!ok) throw new Error("Chữ ký không hợp lệ");
  return parse(parts[1]);
}

export async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
}

// So sánh không lộ thời gian; thiếu khoá bí mật thì luôn từ chối
export async function sameSecret(given, expected) {
  if (!expected || !given) return false;
  const [a, b] = await Promise.all([hmac("cmp", given), hmac("cmp", expected)]);
  let d = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
