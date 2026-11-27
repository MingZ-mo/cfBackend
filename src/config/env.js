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
