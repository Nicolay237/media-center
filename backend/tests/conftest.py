import os

# Keep every test process isolated from any real Telegram bot credentials.
os.environ["MC_TELEGRAM_BOT_TOKEN"] = ""
os.environ["MC_TELEGRAM_BOT_USERNAME"] = ""
os.environ["MC_TELEGRAM_ADMIN_CHAT_ID"] = ""
