// Prints a one-time owner recovery code and the hash to commit in
// src/lib/ticketing/owner-recovery.ts. Give the code to the owner privately;
// only the hash goes into the repository.
import { randomBytes, randomInt, scryptSync } from "node:crypto";
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const groups = Array.from({ length: 5 }, () =>
  Array.from({ length: 5 }, () => alphabet[randomInt(alphabet.length)]).join(""),
);
const code = groups.join("-");
const salt = randomBytes(16).toString("base64url");
const hash = `scrypt$${salt}$${scryptSync(code, salt, 64).toString("base64url")}`;
const hours = Number(process.argv[2] || 24);
const expires = new Date(Date.now() + hours * 3600000).toISOString();
console.log(`Code (give privately): ${code}`);
console.log(`\nexport const ownerRecovery: { hash: string; expires: string } | null = {\n  hash: "${hash}",\n  expires: "${expires}",\n};`);
