import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const cwdEnvPath = path.resolve(process.cwd(), ".env");
const rootEnvPath = path.resolve(__dirname, "../../.env");
const envPath = fs.existsSync(cwdEnvPath) ? cwdEnvPath : rootEnvPath;

dotenv.config({ path: envPath });

const jwtSecret = process.env.JWT_SECRET?.trim();
if (!jwtSecret) {
  throw new Error("Thiếu biến môi trường JWT_SECRET trong file .env");
}
if (jwtSecret.length < 32) {
  console.warn(
    "[Security] JWT_SECRET hiện ngắn hơn 32 ký tự — nên tăng độ dài để đảm bảo an toàn khi triển khai.",
  );
}

const jwtRefreshSecret = process.env.JWT_REFRESH_SECRET?.trim();
if (jwtRefreshSecret && jwtRefreshSecret.length < 32) {
  console.warn(
    "[Security] JWT_REFRESH_SECRET hiện ngắn hơn 32 ký tự — nên tăng độ dài để đảm bảo an toàn khi triển khai.",
  );
}
