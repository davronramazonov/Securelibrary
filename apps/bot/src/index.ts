import { Bot, InlineKeyboard } from "grammy";
import dotenv from "dotenv";
import path from "node:path";

dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });

const token = process.env.BOT_TOKEN;
const webAppUrl = process.env.WEB_APP_URL;
if (!token || !webAppUrl) throw new Error("BOT_TOKEN and WEB_APP_URL are required");

const bot = new Bot(token);
bot.command("start", async ctx => {
  const keyboard = new InlineKeyboard().webApp("Open Secure Library", webAppUrl);
  await ctx.reply(
    "Secure Library\n\nKirish faqat admin tomonidan alohida ruxsat berilgan Telegram akkauntlariga ochiladi.",
    { reply_markup: keyboard },
  );
});
bot.catch(error => console.error("Telegram bot error:", error));
await bot.start();
