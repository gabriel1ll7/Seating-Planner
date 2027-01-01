import "dotenv/config"; // Must stay first so every module sees the environment
import app from "./app.js";

const HOST = process.env.HOST || "0.0.0.0";
const PORT = Number(process.env.PORT) || 8080;

app.listen(PORT, HOST, (error?: Error) => {
  if (error) throw error;
  console.log(`Server is running on http://${HOST}:${PORT}`);
});
