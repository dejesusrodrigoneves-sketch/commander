import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SECRET_PATTERN = /SUPABASE_SERVICE_ROLE_KEY|SUPABASE_ANON_KEY|DATABASE_URL|postgres(ql)?:\/\/|eyJ[A-Za-z0-9_-]{10,}/;

export function scanDist(dir) {
  const bad = [];
  if (!fs.existsSync(dir)) return bad;
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) { stack.push(full); continue; }
      const content = fs.readFileSync(full, "utf8");
      if (SECRET_PATTERN.test(content)) bad.push(path.relative(dir, full));
    }
  }
  return bad;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const dist = path.join(process.cwd(), "dist");
  const bad = scanDist(dist);
  if (bad.length) {
    console.error("FAIL: possiveis segredos no build: " + bad.join(", "));
    process.exit(1);
  }
  console.log("OK: dist sem segredos");
}
