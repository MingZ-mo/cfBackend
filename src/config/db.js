import mysql from "mysql2/promise";
import "./env.js";

export const pool = mysql.createPool({
  host: process.env.DB_HOST || "localhost",
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASS || "",
  database: process.env.DB_NAME || "ecommerce_coffee",
  waitForConnections: true,
  connectionLimit: 100,
  connectTimeout: 10000,
  queueLimit: 0,
});

// Kiểm tra kết nối MySQL mà không giữ connection thừa
pool
  .query("SELECT 1")
  .then(() => {
    console.log("Kết nối MySQL thành công!");
  })
  .catch((err) => {
    console.error("Lỗi kết nối MySQL:", err);
  });
