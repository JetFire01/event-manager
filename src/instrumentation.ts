export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { backfillEventCodes } = await import("@/lib/event-access");
    await backfillEventCodes().catch((err) =>
      console.error("[events] не удалось выдать номера ивентам:", err)
    );

    const { startTelegramBot } = await import("@/lib/telegram-bot");
    startTelegramBot();

    const { startBackups } = await import("@/lib/backup");
    startBackups();

    const { startLifecycle } = await import("@/lib/lifecycle-jobs");
    startLifecycle();
  }
}
