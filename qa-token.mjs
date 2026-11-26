import { createHmac } from "crypto";

const SECRET =
  "RsImD5dr258JKFluFhbHwjpig_5lxkbmUscbIpOi6OS73EWMbDhboAb193Im4ZJv";
const now = Math.floor(Date.now() / 1000);
const payload = { sub: "viann205", iat: now, exp: now + 3600 };
const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
const sig = createHmac("sha256", SECRET).update(body).digest("base64url");
console.log(`${body}.${sig}`);
